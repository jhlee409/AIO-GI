import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { parseJobTimestampMs } from '../lib/training-cycle.ts';
import { NextRequest, NextResponse } from 'next/server.js';
import { OPERATIONS_HEALTH_COLLECTION, recordOperationsHealth, readOperationsHealth, monitorOperationsWork, monitorAnalysisProbe, ANALYSIS_PROBE_INTERVAL_MS } from '../lib/operations-health.ts';
import { buildMonitoringPlan, applyMonitoringPlan } from '../scripts/setup-operations-monitoring.mjs';

const now=Date.parse('2026-12-26T12:00:00Z');
function database(){
    const records=new Map();let chain=Promise.resolve();
    const collection=path=>({doc:id=>({path:`${path}/${id}`,get:async()=>({data:()=>structuredClone(records.get(`${path}/${id}`))})})});
    const db={collection,runTransaction:fn=>{
        const run=chain.then(()=>fn({get:ref=>ref.get(),set:(ref,fields)=>records.set(ref.path,structuredClone(fields))}));chain=run.catch(()=>{});return run;
    }};
    return {db,records};
}

test('health monitoring shows failed, paused, stale and unobserved services; older completion cannot overwrite a newer observation',async()=>{
    const f=database(),logs=[],original=console.log;console.log=value=>logs.push(JSON.parse(value));
    try{
        await recordOperationsHealth(f.db,'emt-reconcile',{outcome:'success',counts:{pending:3,delayed:2}},now-1000,now);
        await recordOperationsHealth(f.db,'cleanup',{outcome:'paused'},now-1000,now);
        await recordOperationsHealth(f.db,'result-mail',{outcome:'failure'},now-1000,now);
        await recordOperationsHealth(f.db,'result-mail',{outcome:'success'},now-2000,now+1000);
        const health=await readOperationsHealth(f.db,now+2000);
        assert.equal(health.find(row=>row.id==='emt-reconcile').state,'success');
        assert.equal(health.find(row=>row.id==='emt-reconcile').counts.delayed,2);
        assert.equal(health.find(row=>row.id==='result-mail').state,'failure');
        assert.equal(health.find(row=>row.id==='result-mail').lastSuccessAt,now+1000);
        assert.equal(health.find(row=>row.id==='cleanup').state,'paused');
        assert.equal(health.find(row=>row.id==='analysis-server').state,'unobserved');
        assert.equal((await readOperationsHealth(f.db,now+13*60_000)).find(row=>row.id==='emt-reconcile').state,'stale');
        assert.ok(logs.some(event=>event.component==='emt-reconcile'&&event.event==='attention'&&event.delayed===2));
        assert.ok(logs.every(event=>event.aioOps==='v1'&&!('email' in event)&&!('jobId' in event)));
        assert.ok([...f.records.keys()].every(key=>key.startsWith(OPERATIONS_HEALTH_COLLECTION+'/')));
    }finally{console.log=original;}
});

test('telemetry errors have no effect on business work; work failures remain failures; private health checks are rate limited across concurrent invocations',async()=>{
    const failing={collection(){throw Error('offline')}};
    const result=await monitorOperationsWork(failing,'emt-reconcile',async()=>({outcome:'success',counts:{pending:1}}));assert.equal(result.outcome,'success');
    await assert.rejects(monitorOperationsWork(failing,'result-mail',async()=>{throw Error('worker unavailable')}),/worker unavailable/);
    const f=database();let probes=0;
    await Promise.all([monitorAnalysisProbe(f.db,async()=>{probes++},()=>now),monitorAnalysisProbe(f.db,async()=>{probes++},()=>now)]);
    assert.equal(probes,1);
    await monitorAnalysisProbe(f.db,async()=>{probes++;throw Error('probe unavailable')},()=>now+ANALYSIS_PROBE_INTERVAL_MS);
    assert.equal(probes,2);assert.equal((await readOperationsHealth(f.db,now+ANALYSIS_PROBE_INTERVAL_MS)).find(row=>row.id==='analysis-server').state,'failure');
});

test('Cloud Monitoring plan contains independent heartbeat absence, failure, delayed analysis and mail policies; dry-run is credential-free',()=>{
    const plan=buildMonitoringPlan('demo-aio-monitor');
    assert.equal(plan.metrics.length,9);assert.equal(plan.policies.length,9);
    assert.deepEqual(plan.policies.filter(p=>p.conditions[0].conditionAbsent).map(p=>p.conditions[0].conditionAbsent.duration),['720s','720s','720s','2700s','9000s']);
    assert.ok(plan.policies.every(p=>p.notificationChannels.length===0));
    assert.ok(plan.metrics.every(m=>m.metricDescriptor.metricKind==='DELTA'));
    assert.ok(plan.metrics.filter(m=>!m.name.endsWith('scheduler_errors')).every(m=>m.filter.includes('jsonPayload.aioOps="v1"')));
    assert.match(plan.metrics.find(m=>m.name.endsWith('scheduler_errors')).filter,/cloud_scheduler_job.*emt-job-reconcile.*cleanup-emt-visualization/);
    assert.throws(()=>buildMonitoringPlan('demo-aio-monitor',['projects/other/notificationChannels/1']));
    const result=spawnSync(process.execPath,[fileURLToPath(new URL('../scripts/setup-operations-monitoring.mjs',import.meta.url)),'--dry-run','--project','demo-aio-monitor'],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).dryRun,true);assert.equal(JSON.parse(result.stdout).policies.length,9);
});

test('mail attention scan detects an interrupted sending claim and old failed outbox rows without any send or record mutation',async()=>{
    const collectionEducation='education-fixture',collectionResult='result-fixture';
    const rows=[{id:'a',data:{cycleId:'current',status:'sending',attemptId:'mail-1',attemptedAt:now-16*60_000}},
        {id:'b',data:{cycleId:'current',status:'sending',attemptId:'mail-1',attemptedAt:now-16*60_000}},
        {id:'c',data:{cycleId:'current',status:'sending',attemptId:'live',attemptedAt:now-60_000}},
        {id:'d',data:{cycleId:'current',status:'uncertain',attemptId:'mail-2',attemptedAt:now}},
        {id:'e',data:{cycleId:'old',status:'uncertain',attemptId:'old',attemptedAt:now}}];
    const resultRows=[{id:'one',data:{cycleId:'current',mode:'cloud',status:'attention'}},{id:'two',data:{cycleId:'old',mode:'cloud',status:'attention'}}];
    const original=structuredClone([rows,resultRows]),events=[];let reads=0,phase='active';
    const db={collection:name=>({where:()=>({get:async()=>{reads++;return {docs:(name===collectionEducation?rows:resultRows).map(row=>({id:row.id,data:()=>row.data,get:key=>row.data[key]}))}}})})};
    const exports={},code=ts.transpileModule(fs.readFileSync(new URL('../lib/operations-mail-health.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    vm.runInNewContext(code,{exports,Date,require:name=>({'./automatic-education-delivery':{AUTOMATIC_DELIVERY_COLLECTION:collectionEducation},'./simulator-result-mail':{RESULT_MAIL_COLLECTION:collectionResult},'./training-cycle':{readTrainingCycle:async()=>({cycleId:'current',phase}),parseJobTimestampMs},'./operations-health':{emitOperationsEvent:(...values)=>events.push(values)}}[name])});
    const sample=await exports.scanEducationMailAttention(db,now);assert.equal(sample.counts.reviewRequired,2);assert.equal(sample.counts.expiredSending,1);assert.equal(sample.counts.resultReviewRequired,1);assert.equal(events.length,1);
    assert.deepEqual([rows,resultRows],original);assert.equal(reads,2);phase='pausing';assert.equal((await exports.scanEducationMailAttention(db,now)).outcome,'paused');assert.equal(reads,2);
});

test('minute health refresh requires admin and avoids querying all incident history',async()=>{
    const exports={},code=ts.transpileModule(fs.readFileSync(new URL('../app/api/admin/operations-incidents/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    let healthReads=0,incidentReads=0,dbReads=0;
    vm.runInNewContext(code,{exports,require:name=>({
        'next/server':{NextRequest,NextResponse},'@/lib/api-auth':{requireAdmin:async request=>request.headers.get('authorization')==='Bearer fixture'?{uid:'fixture',email:'fixture@example.test'}:NextResponse.json({}, {status:401})},
        '@/lib/firebase-admin':{getAdminDb:()=>{dbReads++;return {}}},
        '@/lib/operations-incidents':{listOperationsIncidents:async()=>{incidentReads++;return {items:[]}},resolveOperationsIncident:async()=>{throw Error('unexpected write')},validDecision:()=>false},
        '@/lib/training-cycle':{readTrainingCycle:async()=>({cycleId:'fixture',phase:'active'}),TrainingCyclePaused:class extends Error{}},
        '@/lib/operations-health':{readOperationsHealth:async()=>{healthReads++;return []}},
    })[name]});
    const request=(query,authorized)=>new NextRequest(`http://localhost/api/admin/operations-incidents${query}`,{headers:{authorization:authorized?'Bearer fixture':'invalid'}});
    assert.equal((await exports.GET(request('?healthOnly=1',false))).status,401);assert.equal(dbReads,0);
    const response=await exports.GET(request('?healthOnly=1',true));assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal((await response.json()).cycleId,'fixture');assert.equal(healthReads,1);assert.equal(incidentReads,0);
    assert.equal((await exports.GET(request('',true))).status,200);assert.equal(incidentReads,1);
});

test('monitoring apply can be retried without policy or metric duplication, with channel changes only when explicitly requested',async()=>{
    const metrics=new Map(),policies=[],writes=[];
    const request=async(method,url,body,allowMissing)=>{
        const path=new URL(url).pathname;
        if(path.includes('/metrics')){
            if(method==='GET')return metrics.get(path.split('/').at(-1))??(allowMissing?null:undefined);
            assert.equal(method,'POST');metrics.set(body.name,structuredClone(body));writes.push(['metric',body.name]);return body;
        }
        if(method==='GET')return {alertPolicies:policies};
        if(method==='POST'){const saved={...structuredClone(body),name:`projects/demo-aio-monitor/alertPolicies/${policies.length+1}`};saved.conditions[0].name=`${saved.name}/conditions/1`;policies.push(saved);writes.push(['policy',body.displayName]);return saved;}
        assert.equal(method,'PATCH');const existing=policies.find(policy=>path.endsWith(policy.name));existing.notificationChannels=body.notificationChannels;writes.push(['channel',existing.displayName]);return existing;
    };
    const plan=buildMonitoringPlan('demo-aio-monitor');await applyMonitoringPlan(plan,request);assert.equal(writes.length,18);
    await applyMonitoringPlan(plan,request);assert.equal(writes.length,18);
    const channel='projects/demo-aio-monitor/notificationChannels/123';await applyMonitoringPlan(buildMonitoringPlan('demo-aio-monitor',[channel]),request,true);assert.equal(writes.length,27);assert.ok(policies.every(p=>p.notificationChannels[0]===channel));
    await applyMonitoringPlan(plan,request,false);assert.equal(writes.length,27);assert.ok(policies.every(p=>p.notificationChannels[0]===channel));
});
