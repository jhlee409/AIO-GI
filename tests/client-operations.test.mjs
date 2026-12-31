import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {NextRequest,NextResponse} from 'next/server.js';
import * as policy from '../lib/client-incident-policy.ts';
import {createClientOperationsReporter,CLIENT_INCIDENT_QUEUE_KEY} from '../lib/client-operations-reporter.ts';
import {saveClientIncident,readClientIncidents,CLIENT_INCIDENT_COLLECTION,CLIENT_INCIDENT_LIMITS} from '../lib/operations-client-incidents.ts';
const now=Date.parse('2026-12-31T08:00:00Z');
const owner={uid:'fixture-f1',email:'fixture@example.test',name:'가상 교육생',hospital:'가상 센터',position:'F1'};
const report=(id='fixture-report-00000001')=>({id,kind:'upload',source:'upload',module:'EMT-L',stage:'transfer',route:'/courses/[category]',code:'network',count:1});
function database(){
    const rows=new Map();let chain=Promise.resolve();
    const snapshot=path=>({id:path.split('/').at(-1),exists:rows.has(path),data:()=>structuredClone(rows.get(path))});
    const query=(path,filter,max=Infinity)=>({orderBy:()=>query(path,filter,max),limit:n=>query(path,filter,n),get:async()=>({docs:[...rows.keys()].filter(key=>key.startsWith(path+'/')&&rows.get(key)[filter[0]]>=filter[2]).sort((a,b)=>rows.get(b).lastSeenAt-rows.get(a).lastSeenAt).slice(0,max).map(snapshot)})});
    const db={collection:path=>({doc:id=>({path:path+'/'+id,get:async()=>snapshot(path+'/'+id)}),where:(...filter)=>query(path,filter)}),runTransaction:fn=>{
        const next=chain.then(()=>fn({get:ref=>ref.get(),set:(ref,value)=>rows.set(ref.path,structuredClone(value))}));chain=next.catch(()=>{});return next;
    }};return {db,rows};
}
function reporterFixture(options={}){
    const data=new Map(),sent=[];let id=0,time=now,status=202,online=false;
    const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
    const create=(overrides={})=>createClientOperationsReporter({owner:owner.uid,storage,now:()=>time,id:()=>`fixture-report-${String(++id).padStart(12,'0')}`,route:()=>'/courses/basic?patient=private',online:()=>online,send:async value=>{sent.push(structuredClone(value));if(status===0)throw Error('offline');return status;},...options,...overrides});
    return {data,sent,create,setStatus:value=>status=value,setOnline:value=>online=value,setTime:value=>time=value};
}

test('diagnostics allow only technical fields; patient data, URLs, credentials and forged identity are removed',()=>{
    const raw={...report(),message:'patient secret Bearer token',stack:'medical content',email:'forged@example.test',fileName:'patient.bmp',url:'https://storage.googleapis.com/private?Signature=secret',owner:{uid:'forged'}};
    const normalized=policy.normalizeClientIncident(raw);assert.deepEqual(normalized,report());
    assert.equal(policy.clientIncidentRoute('/courses/basic'),' /courses/[category]'.trim());
    assert.equal(policy.clientIncidentRoute('/private-patient-name'),'/other');
    const asset=policy.clientIncidentAsset('https://app.test/_next/static/chunks/ab-12.js?token=secret','https://app.test');assert.equal(asset,'/_next/static/chunks/ab-12.js');
    assert.equal(policy.clientIncidentAsset('https://other.test/_next/static/chunks/ab.js','https://app.test'),undefined);
    assert.equal(policy.clientIncidentAsset('https://app.test/private/patient.bmp','https://app.test'),undefined);
    assert.equal(policy.normalizeClientIncident({...report(),asset:'/patient.bmp'}),null);
    assert.equal(policy.normalizeClientIncident({...report(),status:200}),null);
    assert.equal(policy.normalizeClientIncident({...report(),route:'/private-patient-name'}),null);
    assert.equal(policy.normalizeClientIncident({...report(),count:101}),null);
    assert.equal(policy.normalizeClientIncident({...report(),stage:'page'}),null);
    assert.equal(policy.clientFailureCode(new TypeError('Failed to fetch secret patient')),'network');
    assert.equal(policy.clientFailureCode(Object.defineProperty({},'name',{get(){throw Error('invalid')}})),'unexpected');
});

test('offline queue stores sanitized data, retries same event on reconnection and suppresses repeated accepted errors',async()=>{
    const f=reporterFixture(),r=f.create();
    try{
        r.report(new TypeError('Failed to fetch patient data and signed URL'),{kind:'upload',module:'EMT-L',stage:'transfer'});
        r.report(new TypeError('Failed to fetch different patient'),{kind:'upload',module:'EMT-L',stage:'transfer'});
        assert.equal(r.pendingCount(),1);assert.equal(f.sent.length,0);
        const stored=f.data.get(CLIENT_INCIDENT_QUEUE_KEY);assert.ok(!stored.includes('patient'));assert.ok(!stored.includes('signed URL'));assert.equal(JSON.parse(stored)[0].report.count,2);
        f.setOnline(true);f.setStatus(503);await r.flush();assert.equal(r.pendingCount(),1);
        f.setStatus(202);await r.flush();assert.equal(r.pendingCount(),0);assert.equal(f.sent[0].id,f.sent[1].id);
        r.report(new TypeError('Failed to fetch'),{kind:'upload',module:'EMT-L',stage:'transfer'});assert.equal(r.pendingCount(),0);
    }finally{r.dispose();}
});

test('queue is bounded, expires after 24 hours and never sends a previous account report as the current account',async()=>{
    const f=reporterFixture();let r=f.create();
    for(let i=0;i<25;i++){f.setTime(now+i*60001);r.report(Error('failure'),{source:'runtime',line:i});}
    assert.equal(r.pendingCount(),20);r.dispose();
    const other=f.create({owner:'different-user'});f.setOnline(true);await other.flush();assert.equal(f.sent.length,0);other.dispose();
    f.setTime(now+26*3600000);r=f.create();assert.equal(r.pendingCount(),0);r.dispose();
});

test('read-only inspection, user cancellation, broken storage and reporting failures never throw or change learning work',async()=>{
    const f=reporterFixture();let readOnly=true;
    const r=f.create({readOnly:()=>readOnly});r.report(Error('no write'));await r.flush();assert.equal(f.data.size,0);assert.equal(f.sent.length,0);
    readOnly=false;r.report(Object.assign(Error('cancel'),{name:'AbortError'}));assert.equal(r.pendingCount(),0);r.dispose();
    const bad=f.create({storage:{getItem(){throw Error('blocked')},setItem(){throw Error('full')}},send:async()=>{throw Error('reporting failure')}});
    bad.report(Error('original error'));f.setOnline(true);await bad.flush();assert.equal(bad.pendingCount(),1);bad.dispose();
});

test('server records authenticated identity only, deduplicates retries transactionally and writes no learning collections',async()=>{
    const f=database(),original={yes:'existing grade',completed:4};f.rows.set('video_watch_times/fixture',original);
    const results=await Promise.all([saveClientIncident(f.db,report(),owner,now),saveClientIncident(f.db,report(),owner,now)]);
    assert.equal(results.filter(value=>value==='accepted').length,1);assert.equal(results.filter(value=>value==='duplicate').length,1);
    const saved=[...f.rows.entries()].find(([key])=>key.startsWith(CLIENT_INCIDENT_COLLECTION+'/'))[1];assert.deepEqual(saved.owner,owner);
    assert.deepEqual(f.rows.get('video_watch_times/fixture'),original);
    assert.ok([...f.rows.keys()].filter(key=>key!=='video_watch_times/fixture').every(key=>key.startsWith(CLIENT_INCIDENT_COLLECTION+'/')||key.startsWith(CLIENT_INCIDENT_LIMITS+'/')));
    await saveClientIncident(f.db,report(),{...owner,uid:'different-user'},now);assert.equal([...f.rows.keys()].filter(key=>key.startsWith(CLIENT_INCIDENT_COLLECTION+'/')).length,2);
});

test('server enforces minute and daily limits without creating extra incidents',async()=>{
    const f=database();
    for(let i=0;i<120;i++)assert.equal(await saveClientIncident(f.db,report('rate-event-'+String(i).padStart(8,'0')),owner,now+Math.floor(i/12)*60000),'accepted');
    assert.equal(await saveClientIncident(f.db,report('rate-overflow-0000001'),owner,now+9*60000),'limited');
    assert.equal(await saveClientIncident(f.db,report('rate-overflow-0000002'),owner,now+11*60000),'limited');
    assert.equal(await saveClientIncident(f.db,report('rate-newday-00000001'),owner,now+86400000),'accepted');
    const minute=database();for(let i=0;i<12;i++)await saveClientIncident(minute.db,report('minute-event-'+String(i).padStart(8,'0')),owner,now);
    assert.equal(await saveClientIncident(minute.db,report('minute-overflow-000001'),owner,now),'limited');
    assert.equal([...minute.rows.keys()].filter(key=>key.startsWith(CLIENT_INCIDENT_COLLECTION+'/')).length,12);
});

test('admin diagnostics query is bounded to 30 days and reports truncation instead of loading unlimited history',async()=>{
    const f=database();
    for(let i=0;i<205;i++)f.rows.set(CLIENT_INCIDENT_COLLECTION+'/'+i,{lastSeenAt:now-i});
    f.rows.set(CLIENT_INCIDENT_COLLECTION+'/old',{lastSeenAt:now-31*86400000});
    const view=await readClientIncidents(f.db,now);assert.equal(view.rows.length,200);assert.equal(view.limited,true);assert.ok(!view.rows.some(row=>row.id==='old'));
});

function endpointFixture(){
    let authorized=true,mode='accepted',calls=[];
    const exports={};
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../app/api/operations/client-incidents/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Uint8Array,TextDecoder,require:name=>({
        'next/server':{NextRequest,NextResponse},'@/lib/api-auth':{requireUser:async()=>authorized?{uid:owner.uid,email:owner.email,profile:owner}:NextResponse.json({},{status:401})},
        '@/lib/firebase-admin':{getAdminDb:()=>({})},'@/lib/client-incident-policy':policy,
        '@/lib/operations-client-incidents':{saveClientIncident:async(...args)=>{calls.push(args);if(mode==='throw')throw Error('do not expose secret');return mode;}},
    })[name]});
    return {post:exports.POST,calls,setAuthorized:value=>authorized=value,setMode:value=>mode=value};
}
const request=(payload,options={})=>new NextRequest('http://localhost/api/operations/client-incidents'+(options.query??''),{method:'POST',headers:{'Content-Type':'application/json',...options.headers},body:options.body??JSON.stringify(payload),...(options.duplex?{duplex:'half'}:{})});
test('endpoint requires live user authorization, validates bounded JSON and ignores forged profile/raw error fields',async()=>{
    const f=endpointFixture();f.setAuthorized(false);assert.equal((await f.post(request(report()))).status,401);assert.equal(f.calls.length,0);
    f.setAuthorized(true);assert.equal((await f.post(request(report(),{query:'?readOnly=1'}))).status,403);assert.equal(f.calls.length,0);
    assert.equal((await f.post(request({...report(),message:'patient secret',uid:'other',email:'forged@example.test'}))).status,202);
    assert.deepEqual(JSON.parse(JSON.stringify(f.calls[0][1])),report());assert.deepEqual(JSON.parse(JSON.stringify(f.calls[0][2])),owner);
    assert.equal((await f.post(request(report(),{headers:{'Content-Type':'text/plain'}}))).status,415);
    assert.equal((await f.post(request(null))).status,400);
    assert.equal((await f.post(request(report(),{headers:{'Content-Length':'5000'}}))).status,413);
    const stream=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('x'.repeat(5000)));controller.close();}});
    assert.equal((await f.post(request(null,{body:stream,duplex:true}))).status,413);
    f.setMode('limited');assert.equal((await f.post(request(report()))).status,429);
    f.setMode('throw');const failure=await f.post(request(report()));assert.equal(failure.status,503);assert.ok(!(await failure.text()).includes('secret'));
});


test('actual shared upload hook reports preparation/transfer/registration failures and preserves success and validation behavior',async()=>{
    const load=(failure)=>{
        const events=[],callbacks=[],states=[];let businessAttempts=0;
        const exports={};
        const session={uploadId:'synthetic-upload',path:'private/not-collected',uploadUrl:'https://storage.googleapis.com/private?Signature=not-collected'};
        vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../lib/hooks/useVideoUpload.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Error,require:name=>({
            react:{useState:()=>[null,value=>states.push(value)],useCallback:fn=>fn},
            '@/lib/client-private-upload':{requestPrivateUpload:async()=>{if(failure==='prepare')throw new TypeError('Failed to fetch');return session;},uploadPrivateFile:async()=>{if(failure==='transfer')throw new TypeError('Failed to fetch');},cancelPrivateFile:async()=>{}},
            '@/lib/learning-session':{recordLearningLogAttempt:()=>businessAttempts++,setActiveLearningAttempt:()=>{},trackedLearningFetch:async()=>({ok:failure!=='submit',status:failure==='submit'?503:200,json:async()=>failure==='submit'?{error:'synthetic unavailable'}:{videoUrl:'private/not-collected'}})},
            '@/lib/error-handler':{getErrorDetails:()=>({message:'synthetic error'})},'@/lib/client-operations-reporter':{reportClientFailure:(error,context)=>events.push(context)},
        })[name]});
        const hook=exports.useVideoUpload({videoType:'SHT',user:{email:owner.email},userProfile:owner,apiEndpoint:'/api/sht-video-upload',onSuccess:value=>callbacks.push(['success',value]),onError:error=>callbacks.push(['error',error.message])});
        return {hook,events,callbacks,states,attempts:()=>businessAttempts};
    };
    for(const stage of ['prepare','transfer','submit']){
        const f=load(stage);await assert.rejects(f.hook.uploadVideo({name:'private-patient.mp4',type:'video/mp4',size:1024}));
        assert.equal(f.events.length,1);assert.equal(f.events[0].stage,stage);assert.equal(f.events[0].module,'SHT');assert.ok(!JSON.stringify(f.events).includes('private-patient'));assert.ok(f.callbacks.some(row=>row[0]==='error'));assert.equal(f.states.at(-1),false);
    }
    const success=load();const value=await success.hook.uploadVideo({name:'private-patient.mp4',type:'video/mp4',size:1024});assert.equal(value.videoUrl,'private/not-collected');assert.equal(success.events.length,0);assert.equal(success.attempts(),1);
    const invalid=load();await assert.rejects(invalid.hook.uploadVideo({name:'private.txt',type:'text/plain',size:1024}));assert.equal(invalid.events.length,0);assert.equal(invalid.attempts(),0);
});


test('quiet clients do not write storage; expired or tampered queued payloads are removed when read',async()=>{
    const f=reporterFixture(),r=f.create();f.setOnline(true);await r.flush();assert.equal(f.data.size,0);r.dispose();
    f.data.set(CLIENT_INCIDENT_QUEUE_KEY,JSON.stringify([{owner:owner.uid,at:now-25*3600000,report:{...report(),message:'private patient message'}},{owner:owner.uid,at:now,report:{...report('fixture-valid-000001'),message:'private patient message'}}]));
    const clean=f.create();assert.equal(clean.pendingCount(),1);assert.ok(!f.data.get(CLIENT_INCIDENT_QUEUE_KEY).includes('private patient'));clean.dispose();
});

test('unchanged pending reports do not rewrite storage; rate limits pause retry for one minute',async()=>{
    const storageData=new Map();let writes=0;
    const storage={getItem:key=>storageData.get(key)??null,setItem:(key,value)=>{writes++;storageData.set(key,value);}};
    const f=reporterFixture({storage}),r=f.create();
    try{
        r.report(Error('failure'));const originalWrites=writes;
        f.setOnline(true);f.setStatus(429);await r.flush();
        assert.equal(f.sent.length,1);assert.equal(writes,originalWrites);
        f.setTime(now+30000);await r.flush();assert.equal(f.sent.length,1);assert.equal(writes,originalWrites);
        f.setTime(now+60000);f.setStatus(202);await r.flush();assert.equal(f.sent.length,2);assert.equal(r.pendingCount(),0);assert.equal(writes,originalWrites+1);
        r.report(Error('other failure'),{line:55});const afterReport=writes;
        const other=f.create({owner:'different-user'});
        try{await other.flush();assert.equal(f.sent.length,2);assert.equal(writes,afterReport);}finally{other.dispose();}
    }finally{r.dispose();}
});
