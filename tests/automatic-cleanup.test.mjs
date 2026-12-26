import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server.js';
import { runAutomaticCleanup, cleanTemporaryUploadIntents, SUBMITTED_VIDEO_AGE_MS, VISUALIZATION_AGE_MS } from '../lib/automatic-cleanup.ts';
import { UPLOAD_COLLECTION } from '../lib/private-upload-policy.ts';
import { withCycleWriteLease, CYCLE_STATE_PATH, CYCLE_LEASES, TrainingCyclePaused } from '../lib/training-cycle.ts';

const now=Date.parse('2026-12-26T12:00:00Z');
const video='Simulator_training/EMT/EMT_result/';
const vis='Simulator_training/EMT/EMT_visualization/';
const old=6*86400000;
const id='a'.repeat(32), activeId='b'.repeat(32);
function fixture(){
 const objects=new Map(), rows=new Map(), removed=[], removedRows=[], calls=[];
 const add=(name,age=old,extra={})=>objects.set(name,{generation:'42',timeCreated:new Date(now-age).toISOString(),...extra});
 const ref=path=>({path,id:path.split('/').at(-1),get:async()=>snap(path),delete:async()=>rows.delete(path),update:async update=>Object.assign(rows.get(path),update)});
 const snap=path=>({exists:rows.has(path),data:()=>rows.get(path),ref:ref(path)});
 const db={doc:ref,collection:path=>({doc:id=>ref(path+'/'+id),where:(field,_op,values)=>({get:async()=>({docs:[...rows].filter(([key,data])=>key.startsWith(path+'/')&&values.includes(data[field])).map(([key])=>snap(key))})})}),
  runTransaction:async fn=>fn({get:r=>r.get(),create:(r,data)=>rows.set(r.path,data),delete:r=>{removedRows.push(r.path);rows.delete(r.path);}})};
 const bucket={getFiles:async({prefix})=>{calls.push(prefix);return [[...objects].filter(([name])=>name.startsWith(prefix)).map(([name,metadata])=>({name,metadata,getMetadata:async()=>[metadata]}))]},
  file:name=>({delete:async options=>{assert.equal(options.ifGenerationMatch,'42');assert.equal(options.ignoreNotFound,false);const meta=objects.get(name);if(meta.race)throw Object.assign(new Error('race'),{code:meta.race});removed.push(name);objects.delete(name)}})};
 return {objects,rows,removed,removedRows,calls,db,bucket,add};
}

test('retention plan and deletion preserve every grading record, reference video and report attachment; only old submitted MP4/AVI and generated frames are removed',async()=>{
 const f=fixture();
 const eligible=[video+'사람-EMT-123.mp4','Simulator_training/LHT/LHT_result/legacy.AVI','Simulator_training/SHT/SHT_result/some.aVi',vis+'old/frame_000001.jpg'];
 for(const path of eligible)f.add(path);
 const protectedPaths=[video+'result.txt',video+'report.pdf',video+'report.xlsx',video+'report.json',video+'EMT_demo.mp4',video+'시범영상.mp4',video+'expert_clip.avi',vis+'analysis.json',vis+'plot.png',vis+'demo/frame_000002.jpg','log/old.avi','log_EGD_Lesion_Dx/old.mp4','Lectures/old.mp4','Simulator_training/MT/MT_demo.mp4',video+'nested/unknown.mp4',video+'material.webm'];
 for(const path of protectedPaths)f.add(path);
 f.add(video+'young.mp4',SUBMITTED_VIDEO_AGE_MS-1);
 f.add(vis+'frame_000003.jpg',VISUALIZATION_AGE_MS-1);
 f.add(video+'owned.mp4',old,{metadata:{aioUploadId:id}});
 f.add(video+'processing.mp4',old,{metadata:{aioUploadId:activeId}});
 f.add(video+'runningjob.mp4');
 f.add(video+'invalid.mp4',old,{generation:''});
 f.add(video+'replaced.mp4',old,{race:412});
 f.add(video+'no-longer-there.mp4',old,{race:404});
 f.rows.set(UPLOAD_COLLECTION+'/'+id,{state:'submitted',path:video+'owned.mp4',generation:'42',expiresAt:new Date(now-1)});
 f.rows.set(UPLOAD_COLLECTION+'/'+activeId,{state:'processing',path:video+'processing.mp4',generation:'42',expiresAt:new Date(now-1)});
 f.rows.set('emtJobs/live',{status:'processing',updatedAt:new Date(now).toISOString(),videoPath:video+'runningjob.mp4'});
 f.rows.set('emtJobs/past',{status:'completed',result:{analysisPassed:true}});
 f.rows.set('video_watch_times/past',{percentage:100});
 f.rows.set(UPLOAD_COLLECTION+'/expired',{state:'failed',expiresAt:new Date(now-1)});
 const plan=await runAutomaticCleanup(f.db,f.bucket,true,now);
 assert.equal(plan.videos.eligible,6); assert.equal(plan.visualization.eligible,1); assert.equal(plan.temporaryUploads.eligible,1);
 assert.deepEqual(f.removed,[]); assert.deepEqual(f.removedRows,[]);
 const result=await runAutomaticCleanup(f.db,f.bucket,false,now);
 assert.deepEqual(new Set(f.removed),new Set([...eligible,video+'owned.mp4']));
 assert.equal(result.videos.changed,1);assert.equal(result.videos.alreadyAbsent,1);assert.equal(result.videos.invalidMetadata,1);
 assert.equal(result.temporaryUploads.deleted,1);
 for(const path of [...protectedPaths,video+'young.mp4',vis+'frame_000003.jpg',video+'processing.mp4',video+'runningjob.mp4',video+'replaced.mp4'])assert.ok(f.objects.has(path),path);
 assert.deepEqual(f.removedRows,[UPLOAD_COLLECTION+'/expired']);
 assert.ok(f.rows.has(UPLOAD_COLLECTION+'/'+id)); assert.ok(f.rows.has(UPLOAD_COLLECTION+'/'+activeId));
 assert.ok(f.rows.has('emtJobs/past'));assert.ok(f.rows.has('video_watch_times/past'));
});

test('temporary intent expiry rechecks state inside transaction, retaining newly claimed uploads and completed ownership records',async()=>{
 const f=fixture(), path=UPLOAD_COLLECTION+'/candidate';
 f.rows.set(path,{state:'issued',expiresAt:new Date(now-1)});
 f.rows.set(UPLOAD_COLLECTION+'/recent',{state:'cancelled',expiresAt:new Date(now+1)});
 f.rows.set(UPLOAD_COLLECTION+'/submitted',{state:'submitted',expiresAt:new Date(now-1)});
 const base=f.db.runTransaction;
 f.db.runTransaction=fn=>{f.rows.set(path,{state:'processing',expiresAt:null});return base(fn)};
 const result=await cleanTemporaryUploadIntents(f.db,false,now);
 assert.equal(result.eligible,1);assert.equal(result.changed,1);assert.equal(result.deleted,0);
 assert.equal(f.rows.size,3);
});

test('actual training-cycle lease blocks all cleanup during every paused phase and releases after active operation',async()=>{
 const f=fixture();f.add(video+'old.mp4');
 for(const phase of ['pausing','backing_up','deleting','failed','awaiting_roster']){
  f.rows.set(CYCLE_STATE_PATH,{phase,cycleId:'one'});
  await assert.rejects(withCycleWriteLease(f.db,()=>runAutomaticCleanup(f.db,f.bucket,false,now)),TrainingCyclePaused);
 }
 assert.equal(f.calls.length,0);assert.equal(f.removed.length,0);
 f.rows.set(CYCLE_STATE_PATH,{phase:'active',cycleId:'one'});
 const result=await withCycleWriteLease(f.db,async()=>{
  assert.ok([...f.rows.keys()].some(x=>x.startsWith(CYCLE_LEASES+'/')));
  return runAutomaticCleanup(f.db,f.bucket,false,now);
 });
 assert.equal(result.videos.deleted,1);assert.ok(![...f.rows.keys()].some(x=>x.startsWith(CYCLE_LEASES+'/')));
});

function loadSource(rel, imports, globals={}){
 const source=fs.readFileSync(new URL('../'+rel,import.meta.url),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 const exports={};vm.runInNewContext(outputText,{exports,console:{info(){},error(){}},process:{env:{CLEANUP_SECRET_TOKEN:'legacy-token'}},require:id=>{if(!(id in imports))throw Error(id);return imports[id]},...globals});return exports;
}

test('scheduler OIDC verifies signed identity and audience, legacy credentials cannot trigger video/intent deletion',async()=>{
 let claims={email:'education-cleanup-scheduler@amcgi-bulletin.iam.gserviceaccount.com',email_verified:true}, checked;
 const auth=loadSource('lib/cleanup-scheduler-auth.ts',{'google-auth-library':{OAuth2Client:class {async verifyIdToken(token){checked=token;return {getPayload:()=>claims}}}},'./emt-queue-policy.ts':{EMT_TASK_WORKER_ORIGIN:'https://worker.test'}});
 assert.equal(await auth.verifyCleanupSchedulerCaller('Bearer signed'),true);assert.equal(checked.audience,'https://worker.test');
 claims={...claims,email:'other@project.test'};assert.equal(await auth.verifyCleanupSchedulerCaller('Bearer signed'),false);
 claims={email:'education-cleanup-scheduler@amcgi-bulletin.iam.gserviceaccount.com',email_verified:false};assert.equal(await auth.verifyCleanupSchedulerCaller('Bearer signed'),false);
 let invocations=[];
 const monitored=[];
 const route=loadSource('app/api/cleanup-emt-visualization/route.ts',{'node:crypto':crypto,'next/server':{NextResponse},'@/lib/api-auth':{withTrainingCycleWrite:fn=>fn()},'@/lib/firebase-admin':{getAdminStorage:()=>({bucket:()=>({})}),getAdminDb:()=>({})},'@/lib/cleanup-scheduler-auth':{verifyCleanupSchedulerCaller:async h=>h==='Bearer scheduler'},'@/lib/operations-health':{recordOperationsHealth:async(_db,component,sample)=>monitored.push([component,sample.outcome])},'@/lib/automatic-cleanup':{cleanVisualizationFrames:async()=>{invocations.push('visual');return{failed:0}},runAutomaticCleanup:async(_db,_bucket,dryRun)=>{invocations.push(dryRun?'plan':'prune');return{videos:{failed:0}}}}});
 function request(token,action){return new NextRequest('http://localhost/api/cleanup-emt-visualization',{method:'POST',headers:{authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action})})}
 assert.equal((await route.POST(request('invalid','prune'))).status,401);
 assert.equal((await route.POST(request('scheduler','unknown'))).status,400);
 assert.equal((await route.POST(request('legacy-token','prune'))).status,200);
 assert.equal((await route.POST(request('scheduler','plan'))).status,200);
 assert.equal((await route.POST(request('scheduler','prune'))).status,200);
 assert.deepEqual(invocations,['visual','plan','prune']);
 assert.deepEqual(monitored,[['cleanup','success']]);
});
