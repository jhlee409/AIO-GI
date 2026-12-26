import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as crypto from 'node:crypto';
import * as queue from '../lib/emt-queue-policy.ts';
import * as mail from '../lib/simulator-result-mail.ts';
import * as cycle from '../lib/training-cycle.ts';

const EDUCATION='admin_jobs/automatic_education/deliveries';
const actor={uid:'administrator',email:'admin@example.test'};
const now=Date.parse('2026-12-26T12:00:00Z');
const exports={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../lib/operations-incidents.ts',import.meta.url),'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
    exports,Date,URL,require:name=>({
        'node:crypto':crypto,'./emt-queue-policy':queue,'./simulator-result-mail':mail,
        './training-cycle':{...cycle,readTrainingCycle:async db=>(await db.doc(cycle.CYCLE_STATE_PATH).get()).data(),withCycleWriteLease:async(_db,fn)=>fn()},
        './auth-server':{readAdministratorDirectory:async()=>[actor],administratorRole:(admins,email)=>admins.some(admin=>admin.email===email)?'admin':null},
        './automatic-education-delivery':{AUTOMATIC_DELIVERY_COLLECTION:EDUCATION},
    })[name],
});

function fixture(){
    const rows=new Map([[cycle.CYCLE_STATE_PATH,{phase:'active',cycleId:'current'}]]);
    const snap=path=>({id:path.split('/').at(-1),exists:rows.has(path),data:()=>structuredClone(rows.get(path))});
    const doc=path=>({path,get:async()=>snap(path)});
    const collection=path=>({doc:id=>doc(`${path}/${id}`),where:(field,_op,value)=>({get:async()=>({docs:[...rows.keys()].filter(key=>key.startsWith(path+'/')&&rows.get(key)[field]===value).map(snap)})})});
    let serial=Promise.resolve();
    const db={doc,collection,runTransaction:fn=>{const next=serial.then(()=>fn({get:ref=>ref.get(),update:(ref,fields)=>rows.set(ref.path,{...rows.get(ref.path),...structuredClone(fields)})}));serial=next.catch(()=>{});return next;}};
    const job={...queue.newEmtQueueFields('current','cloud',now-600_000),status:'pending',name:'Fixture',hospital:'AMC',version:'EMT-L',updatedAt:new Date(now-600_000).toISOString(),queueDispatchPending:false};
    rows.set('emtJobs/emt-job',job);
    const result=mail.newResultMail({cycleId:'current',mode:'cloud',submissionId:'emt-job',module:'EMT-L',ownerUid:'owner',ownerEmail:'owner@example.test',position:'F2',name:'Fixture',hospital:'AMC',selfOnly:true,submittedAt:new Date(now-600_000).toISOString(),outcome:'passed'},now-600_000);
    rows.set(`${mail.RESULT_MAIL_COLLECTION}/result`,{...result,status:'attention',workKey:null,recipients:[{email:'owner@example.test',state:'uncertain',attempts:1,nextAt:now,reason:'acceptance_unknown'}]});
    for(const id of ['first','second'])rows.set(`${EDUCATION}/${id}`,{cycleId:'current',status:'uncertain',attemptId:'group',recipient:'learner@example.test',subject:'EMT',scope:'AMC',plannedDate:'2026-12-20',attemptedAt:now-600_000,failureKind:'failed'});
    rows.set(`${EDUCATION}/legacy`,{cycleId:'current',status:'uncertain',scope:'AMC',plannedDate:'2026-12-20',attemptedAt:now-600_000});
    const list=()=>exports.listOperationsIncidents(db,now);
    const act=(row,action,user=actor)=>exports.resolveOperationsIncident(db,{kind:row.kind,id:row.id,recipient:row.recipient,version:row.version,cycleId:'current',action,note:'synthetic confirmation'},user,()=>now);
    return {db,rows,list,act,job};
}

test('analysis delayed job can be requeued once without resetting its grading budget; live, expired, other-cycle and terminal jobs cannot restart',async()=>{
    const f=fixture();const row=(await f.list()).items.find(item=>item.kind==='analysis');
    assert.equal(row.state,'분석 지연');assert.deepEqual(Array.from(row.actions),['retry']);
    const [first,second]=await Promise.all([f.act(row,'retry'),f.act(row,'retry')]);assert.equal(first,true);assert.equal(second,false);
    const changed=f.rows.get('emtJobs/emt-job');assert.equal(changed.queueDispatchPending,true);assert.equal(changed.queueDispatchRevision,1);assert.equal(changed.queueDeadlineAt,f.job.queueDeadlineAt);assert.equal(changed.queueAttempts,f.job.queueAttempts);
    for(const override of [{queueLeaseUntil:now+10000},{queueDeadlineAt:now-1},{queueAttempts:3},{queueDispatchRevision:3}]){
        const item=exports.analysisIncident('emt-job',{...f.job,...override},'current',now);assert.equal(item.actions.length,0);
    }
    assert.equal(exports.analysisIncident('emt-job',{...f.job,queueCycleId:'old'},'current',now),null);
    const terminal=exports.analysisIncident('emt-job',{...f.job,status:'failed',error:'timeout'},'current',now);assert.deepEqual(Array.from(terminal.actions),['acknowledge']);
});

test('mail follow-up is scoped to the exact recipient/attempt, requires administrator, and preserves sent or completed learning records',async()=>{
    const f=fixture();const list=await f.list();
    const result=list.items.find(item=>item.kind==='result-mail'),education=list.items.find(item=>item.id==='attempt:group'),legacy=list.items.find(item=>item.id==='legacy:legacy');
    assert.equal(education.state,'발송 실패');assert.equal(legacy.actions.length,1);assert.equal(legacy.actions[0],'exclude');
    assert.equal(await f.act(result,'retry',{uid:'other',email:'other@example.test'}),false);
    assert.equal(await f.act(legacy,'retry'),false);
    assert.equal(await f.act(education,'retry'),true);assert.equal(await f.act(education,'retry'),false);
    for(const id of ['first','second']){const row=f.rows.get(`${EDUCATION}/${id}`);assert.equal(row.status,'retry_ready');assert.ok(row.retryRevision);assert.equal(row.reviewHistory.length,1);}
    assert.equal(f.rows.get(`${EDUCATION}/first`).retryRevision,f.rows.get(`${EDUCATION}/second`).retryRevision);
    assert.equal(await f.act(result,'received'),true);
    const record=f.rows.get(`${mail.RESULT_MAIL_COLLECTION}/result`);assert.equal(record.outcome,'passed');assert.equal(record.recipients[0].state,'sent');assert.equal(record.workKey,null);assert.equal(record.recipients[0].reviewHistory[0].action,'received');
    assert.equal(await f.act(result,'retry'),false);
    assert.equal((await f.list()).history.length,2);
    f.rows.set(cycle.CYCLE_STATE_PATH,{phase:'pausing',cycleId:'current'});assert.equal(await f.act(legacy,'exclude'),false);
});

test('stale sending claims are surfaced without automatically re-sending or offering actions for a live claim',()=>{
    const live={id:'one',data:{cycleId:'current',status:'sending',attemptedAt:now-1000,attemptId:'group',recipient:'user@example.test'}};
    assert.equal(exports.educationMailIncident([live],'current',now),null);
    const stale={...live,data:{...live.data,attemptedAt:now-16*60_000}};
    assert.equal(exports.educationMailIncident([stale],'current',now).state,'수신 여부 불확실');
    assert.equal(exports.educationMailIncident([stale,live],'current',now),null);
    assert.equal(exports.validDecision({kind:'analysis',id:'../other',version:'0'.repeat(64),cycleId:'current',action:'retry',note:'reason'}),false);
});
