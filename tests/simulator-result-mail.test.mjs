import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as mailCore from '../lib/simulator-result-mail.ts';
import * as uploadPolicy from '../lib/private-upload-policy.ts';
import { newResultMail,buildResultMessage,processResultMail,mailStatus,resultWorkKey,RESULT_MAIL_COLLECTION,classifyResultMailError } from '../lib/simulator-result-mail.ts';

const start=Date.parse('2026-12-26T12:00:00Z'), key=resultWorkKey('cycle','cloud');
const teacher1='teacher1@example.test',teacher2='teacher2@example.test',owner='owner@example.test';
function fixture(overrides={}){
    const rows=new Map(),sent=[];let time=start,chain=Promise.resolve(),failFinish=false;
    const id='fixture';
    rows.set(id,newResultMail({submissionId:'emt-fixture',module:'EMT',cycleId:'cycle',mode:'cloud',ownerUid:'uid',ownerEmail:owner,position:'F1',name:'Fixture',hospital:'AMC',selfOnly:false,submittedAt:new Date(start).toISOString(),outcome:'passed',reportUrl:'https://amcgi-bulletin.web.app/emt-report?report=fixture',...overrides},start));
    const snap=id=>({data:()=>structuredClone(rows.get(id))});
    const db={collection:name=>{assert.equal(name,RESULT_MAIL_COLLECTION);return{doc:id=>({id,get:async()=>snap(id)})}},runTransaction:fn=>{
        const op=chain.then(()=>fn({get:async ref=>snap(ref.id),update:(ref,fields)=>{
            if(failFinish&&fields.recipients?.some(r=>r.state==='sent')){failFinish=false;throw Error('Commit interrupted');}
            rows.set(ref.id,{...rows.get(ref.id),...structuredClone(fields)});
        }}));chain=op.catch(()=>{});return op;
    }};
    const f={rows,sent,db,id,row:()=>rows.get(id),clock:()=>time,advance:ms=>{time+=ms},failFinish:()=>{failFinish=true},
        send:async message=>{sent.push(message)},resolve:async()=>[teacher1,teacher2]};
    f.run=(resolve=f.resolve,send=f.send,workKey=key)=>processResultMail(db,id,workKey,resolve,send,f.clock);
    return f;
}

test('two concurrent server deliveries and subsequent reconciliation send one result to each recipient only, with a stable message ID',async()=>{
    const f=fixture();
    await Promise.all([f.run(),f.run(),f.run()]);await f.run();
    assert.deepEqual(f.sent.map(m=>m.to).sort(),[teacher1,teacher2].sort());
    assert.equal(new Set(f.sent.map(m=>m.messageId)).size,2);assert.equal(mailStatus(f.row()).state,'sent');
    assert.equal(f.row().workKey,null);assert.match(f.sent[0].text,/평가서 다운로드 링크/);
});

test('administrator result always stays self-only even after role removal, and local result never sends',async()=>{
    for(const module of ['EMT','EMT-L','MT','SHT','LHT']){
        const f=fixture({module,selfOnly:true,outcome:module.startsWith('EMT')?'failed':'submitted'});
        await f.run(async()=>{throw Error('directory unavailable')});
        assert.deepEqual(f.sent.map(m=>m.to),[owner]);assert.equal(mailStatus(f.row()).state,'sent');
        assert.match(f.sent[0].text,module.startsWith('EMT')?/불합격/:/제출 완료/);
    }
    const local=fixture({mode:'local'});await local.run();assert.equal(local.sent.length,0);assert.equal(mailStatus(local.row()).state,'local');
    const older=fixture({cycleId:'old'});await older.run();assert.equal(older.sent.length,0);
});

test('definite SMTP connection failure retries later without duplicate accepted messages and retains deterministic identity',async()=>{
    const f=fixture({selfOnly:true});let attempts=0,ids=[];
    const smtp=async(m)=>{ids.push(m.messageId);if(attempts++===0)throw Object.assign(Error('DNS'),{code:'ENOTFOUND'});f.sent.push(m)};
    await f.run(f.resolve,smtp);assert.equal(mailStatus(f.row()).state,'queued');assert.equal(f.sent.length,0);
    await f.run(f.resolve,smtp);assert.equal(attempts,1);
    f.advance(61_000);await f.run(f.resolve,smtp);assert.equal(f.sent.length,1);assert.equal(ids[0],ids[1]);
    assert.equal(mailStatus(f.row()).state,'sent');await f.run(f.resolve,smtp);assert.equal(attempts,2);
});

test('an ambiguous SMTP outcome is kept for administrator review; other recipients are not lost or sent twice',async()=>{
    const f=fixture();let accepted=[];
    const smtp=async m=>{accepted.push(m.to);if(m.to===teacher1)throw Object.assign(Error('connection lost after DATA'),{code:'ESOCKET',command:'DATA'});f.sent.push(m)};
    await f.run(f.resolve,smtp);f.advance(600_000);await f.run(f.resolve,smtp);
    assert.deepEqual(accepted,[teacher1,teacher2]);assert.equal(f.sent.length,1);
    assert.equal(mailStatus(f.row()).state,'needs_review');assert.equal(mailStatus(f.row()).reviewCount,1);assert.equal(f.row().workKey,null);
});

test('manual retry is limited to the selected recipient and does not send to previously accepted or newly added recipients',async()=>{
    const f=fixture();await f.run(f.resolve,async message=>{if(message.to===teacher1)throw Error('unknown');f.sent.push(message);});
    const original=f.row();const reviewed=mailCore.reviewResultRecipient(original,teacher1,'retry','admin','confirmed no mail',f.clock());
    assert.ok(reviewed);f.rows.set(f.id,{...original,...reviewed});
    await f.run(async()=>[teacher1,teacher2,'new@example.test']);
    assert.deepEqual(f.sent.map(message=>message.to),[teacher2,teacher1]);assert.equal(f.row().recipients.find(r=>r.email===teacher1).reviewHistory.length,1);
    assert.equal(mailCore.reviewResultRecipient(f.row(),teacher1,'retry','admin','repeat',f.clock()),null);
});

test('if SMTP accepts but the durable status write fails, expiry marks the sending claim uncertain without another send',async()=>{
    const f=fixture({selfOnly:true});f.failFinish();
    await assert.rejects(f.run(),/Commit interrupted/);assert.equal(f.sent.length,1);
    assert.equal(f.row().recipients[0].state,'sending');await f.run();assert.equal(f.sent.length,1);
    f.advance(301_000);await f.run();assert.equal(mailStatus(f.row()).state,'needs_review');assert.equal(f.row().recipients[0].state,'uncertain');
    await f.run();assert.equal(f.sent.length,1);
});

test('mail waits for authorized recipients after directory error or empty roster and prevents a revoked recipient from receiving',async()=>{
    const f=fixture();await f.run(async()=>{throw Error('directory unavailable')});assert.equal(f.sent.length,0);
    assert.equal(f.row().reason,'recipient_lookup_retry');f.advance(61_000);
    await f.run(async()=>[]);assert.equal(f.row().reason,'no_authorized_recipient');assert.equal(f.sent.length,0);
    f.advance(16*60_000);await f.run(async()=>[teacher1,teacher2],f.send,key);assert.equal(f.sent.length,2);
    const revoked=fixture();let attempted=0;
    await revoked.run(async()=>[teacher1,teacher2],async m=>{attempted++;if(m.to===teacher1)throw Object.assign(Error('DNS'),{code:'ENOTFOUND'});revoked.sent.push(m)});
    revoked.advance(61_000);await revoked.run(async()=>[teacher2],revoked.send);
    assert.deepEqual(revoked.sent.map(m=>m.to),[teacher2]);assert.equal(revoked.row().recipients.find(r=>r.email===teacher1).state,'skipped');
    assert.equal(attempted,2);
});

test('server message content accepts no untrusted links, normalizes header, and classifies explicit SMTP rejection independently',async()=>{
    const f=fixture({name:'Person\r\nBCC: evil@example.test',reportUrl:'https://attacker.example/emt-report'});
    const message=buildResultMessage(f.row(),teacher1);
    assert.doesNotMatch(message.subject,/[\r\n]/);assert.doesNotMatch(message.text,/https:\/\/attacker/);
    assert.equal(classifyResultMailError({responseCode:451}),'retry');assert.equal(classifyResultMailError({responseCode:550}),'failed');assert.equal(classifyResultMailError({code:'ETIMEDOUT',command:'DATA'}),'uncertain');
});

test('the actual authenticated reconciliation service runs the server mailbox without browser requests and never opens SMTP in local or paused-cycle mode',async()=>{
    const f=fixture({selfOnly:true,module:'EMT-L'});f.row().nextAt=Date.now()-100;
    let mode='local',phase='active',connects=0,closes=0,finalizes=0,leaseCount=0,mailOptions=[];
    const db={...f.db,collection(name){
        if(name===uploadPolicy.UPLOAD_COLLECTION)return{where:()=>({get:async()=>({docs:finalizes?[]:[{id:'durable-upload',get:()=>0}]})})};
        return {...f.db.collection(name),where:()=>({get:async()=>({docs:[...f.rows].filter(([,row])=>row.workKey===key).map(([id,row])=>({id,get:k=>row[k]}))})})};
    }};
    const source=fs.readFileSync(new URL('../lib/simulator-result-delivery.ts',import.meta.url),'utf8');
    const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const imports={'nodemailer':{default:{createTransport:options=>{connects++;assert.notEqual(options.pool,true);return{sendMail:async message=>{mailOptions.push(message);return{accepted:[message.to],rejected:[]}},close:()=>{closes++}}}}},
      '@/lib/email-content':{asPlainTextHtml:text=>text},'@/lib/instructor-utils':{findSimulatorResultRecipients:async()=>{throw Error('must not query educators for admin')}},
      '@/lib/emt-cloud-tasks':{getEmtQueueMode:()=>mode},'@/lib/training-cycle':{readTrainingCycle:async()=>({cycleId:'cycle',phase}),withCycleWriteLease:async(_db,fn)=>{leaseCount++;return fn()},TrainingCyclePaused:class extends Error{}},
      '@/lib/private-upload-policy':uploadPolicy,'@/lib/simulator-submission':{noteSimulatorCompletionFailure:async()=>{},finalizeSimulatorSubmission:async(_db,_bucket,id)=>{assert.equal(id,'durable-upload');finalizes++;}},'@/lib/simulator-result-mail':mailCore};
    const exports={};vm.runInNewContext(compiled,{exports,require:id=>{assert.ok(Object.hasOwn(imports,id),id);return imports[id]},process:{env:{GMAIL_USER:'mailer@example.test',GMAIL_APP_PASSWORD:'mock-only'}},Date,console:{warn(){}}});
    await exports.reconcileSimulatorResultMail(db,{});assert.equal(connects,0);assert.equal(finalizes,0);
    mode='cloud';phase='backing_up';await exports.reconcileSimulatorResultMail(db,{});assert.equal(connects,0);assert.equal(finalizes,0);
    phase='active';await exports.reconcileSimulatorResultMail(db,{});assert.equal(connects,1);assert.equal(closes,1);assert.equal(finalizes,1);assert.equal(leaseCount,2);
    assert.equal(mailOptions.length,1);assert.equal(mailOptions[0].to,owner);assert.match(mailOptions[0].messageId,/aio-result-/);assert.equal(mailStatus(f.row()).state,'sent');
    await exports.reconcileSimulatorResultMail(db,{});assert.equal(mailOptions.length,1);assert.equal(connects,1);
});
