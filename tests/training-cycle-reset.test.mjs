import {listCycleArchives,readCycleArchive,exportCycleArchiveCsv} from '../lib/training-cycle-archive.ts';
import * as joiningRoster from '../lib/user-roster.ts';
import {captureResetAccountPlan} from '../lib/training-cycle-accounts.ts';
import * as errorHandler from '../lib/error-handler.ts';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import test from 'node:test';
import syncFs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { NextRequest, NextResponse } from 'next/server.js';
import * as cycle from '../lib/training-cycle.ts';
import * as rosterHistory from '../lib/roster-history.ts';
import * as egd from '../lib/egd-completion.ts';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { Timestamp, GeoPoint } from 'firebase-admin/firestore';
import { activeCycleWriters, cancelUndeletedCycleReset, CYCLE_LEASES, CYCLE_STATE_PATH, readTrainingCycle,
  requestCycleReset, resumeTrainingCycle, TrainingCyclePaused, withCycleWriteLease } from '../lib/training-cycle.ts';
import { deleteVerifiedCycleRecords, prepareCycleBackup, verifyCycleBackup, readVerifiedCycleSnapshot } from '../lib/training-cycle-backup.ts';
import { renderArchivedCycleReport, restoreTrainingCycleBackup, verifyArchivedReport } from '../scripts/restore-training-cycle-backup.mjs';
import * as XLSX from 'xlsx';
import { isTrainingCycleHelperHealth } from '../lib/training-cycle-config.ts';
import { createTrainingCycleHelper } from '../lib/training-cycle-helper.ts';
import { runAutomaticCleanup } from '../lib/automatic-cleanup.ts';

async function fixture(t) {
  const destination = await fs.mkdtemp(path.join(os.tmpdir(), 'aio-training-cycle-test-'));
  t.after(async () => { assert.equal(path.dirname(destination), path.resolve(os.tmpdir())); await fs.rm(destination,{recursive:true,force:true}); });
  const rows = new Map(), objects = new Map(), mutations = [], downloads = [];
  let queue = Promise.resolve(), failName, failAfter = Infinity, deleted = 0;
  const ref = name => ({ path:name, parent:{id:name.split('/')[0]}, id:name.split('/').at(-1),
    get: async()=>snapshot(name),
    update: async value => { const old=rows.get(name); if(!old) throw new Error('missing'); rows.set(name,{...old,data:{...old.data,...value}}); },
    delete: async options => {
      if (!name.startsWith(CYCLE_LEASES+'/')) {
        assert.ok(/^(video_watch_times|emtJobs|users)\/[^/]+$/.test(name),'Unexpected deletion target '+name);
        if(name===failName || deleted>=failAfter) throw new Error('Synthetic deletion failure');
        const row=rows.get(name); assert.ok(row);
        assert.equal(options.lastUpdateTime.seconds,row.time.seconds); assert.equal(options.lastUpdateTime.nanoseconds,row.time.nanoseconds);
        mutations.push(name);deleted++;
      }
      rows.delete(name);
    },
  });
  const snapshot = name => {
    const row=rows.get(name);
    return { exists:Boolean(row), id:name.split('/').at(-1), ref:ref(name), data:()=>row?.data, get:key=>row?.data[key],
      createTime:row?.time,updateTime:row?.time };
  };
  const db={doc:ref, collection:name=>({doc:id=>ref(name+'/'+id), get:async()=>({docs:[...rows.keys()].filter(key=>key.startsWith(name+'/')&&!key.slice(name.length+1).includes('/')).map(snapshot)}),
      where:(field,_op,values)=>({get:async()=>({docs:[...rows].filter(([key,item])=>key.startsWith(name+'/')&&values.includes(item.data[field])).map(([key])=>snapshot(key))}),limit:()=>({get:async()=>({empty:![...rows].some(([key,item])=>key.startsWith(name+'/')&&values.includes(item.data[field]))})})})}),
    runTransaction(fn) {
      const pending=queue.then(()=>fn({get:r=>r.get(), delete:r=>rows.delete(r.path), create:(r,data)=>{assert.ok(!rows.has(r.path));rows.set(r.path,{data,time:new Timestamp(1,0)});},
        set:(r,data)=>rows.set(r.path,{data,time:new Timestamp(1,0)}),
        update:(r,data)=>{const old=rows.get(r.path);assert.ok(old);rows.set(r.path,{...old,data:{...old.data,...data}});} }));
      queue=pending.catch(()=>{});return pending;
    },
  };
  const bucket={name:'fixture-grading-only',
    getFiles:async({prefix})=>[[...objects].filter(([name])=>name.startsWith(prefix)).map(([name,item])=>({name,metadata:item.metadata}))],
    file:(name, options)=>({
      download:async()=>{downloads.push(name);const file=objects.get(name);assert.ok(file);assert.equal(options.generation,file.metadata.generation);return[Buffer.from(file.body)];},
      delete:async opts=>{
        if(name===failName||deleted>=failAfter)throw new Error('Synthetic deletion failure');
        const file=objects.get(name);assert.ok(file);assert.equal(opts.ifGenerationMatch,file.metadata.generation);
        objects.delete(name);mutations.push(name);deleted++;
      },
    }),
  };
  const put=(name,body,contentType='text/plain')=>objects.set(name,{body:Buffer.from(body),metadata:{generation:'10',size:String(Buffer.byteLength(body)),timeCreated:'2026-12-01T00:00:00Z',contentType}});
  put('log/F1-Learner-MT','\uFEFFEmail: learner@example.test\nResult: Pass');
  put('log_EGD_Lesion_Dx/account-uid__F1_13월_sto_01__sha256_'+'a'.repeat(64),'Email: learner@example.test\nTimestamp: 2027-01-10T00:00:00Z');
  put('Simulator_training/EMT/EMT_result/F1-Learner-EMT_result.txt','Original evaluation report');
  put('Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.mp4','Student video must be deleted without backup');
  put('Simulator_training/EMT/EMT_demo.mp4','Lecture remains');
  put('Simulator_training/EMT/EMT-L_demo.mp4','Lecture remains');
  put('Lectures/course.mp4','Lecture remains');
  put('Simulator_training/EMT/EMT_result/EMT_demo.mp4','Misplaced demo still remains');
  put('EGD_Dx_training/13월/F1/images/13월_sto_01.png','Training content remains');
  rows.set('video_watch_times/watch',{time:new Timestamp(20,4),data:{email:'learner@example.test',watchedTime:90,duration:100,
    measuredAt:new Timestamp(19,3),location:new GeoPoint(1,2),bytes:Buffer.from([1,2,3]),large:1234567890123456789n}});
  rows.set('emtJobs/standard',{time:new Timestamp(21,5),data:{version:'EMT',status:'completed',result:{analysisPassed:true}}});
  rows.set('emtJobs/light',{time:new Timestamp(22,6),data:{version:'EMT-L',status:'completed',result:{analysisPassed:true}}});
  rows.set('users/unchanged',{time:new Timestamp(1,0),data:{email:'learner@example.test',password:'Never export or delete this'}});
  const report={tableData:[['','소속','Hospital','',''],['과정','직위','F1'],['과정','이름','Learner'],['EGD lesion Dx F1','F1_13월','20']]};
  const reset=async()=>requestCycleReset(db,'admin-uid','2026–2027 교육주기');
  const prepare=async()=>{const state=await reset();return prepareCycleBackup(db,bucket,destination,{cycleId:state.cycleId,resetId:state.resetId,label:state.label},report,{learners:[{email:'learner@example.test',name:'Learner'}]});};
  return{db,bucket,destination,rows,objects,mutations,downloads,report,reset,prepare,
    failDelete:name=>{failName=name;},failAfter:count=>{failAfter=count;},put};
}

test('roster annual snapshot retains existing and removed users, omits credentials, and survives roster replacement', async t=>{
  const f=await fixture(t);
  const active=await readTrainingCycle(f.db);
  const created=new Date('2026-07-04T16:00:00.000Z');
  const late={email:'late@example.test',name:'Late',password:'private-late',...rosterHistory.rosterAdditionFields(active,created)};
  f.rows.set('users/late',{time:new Timestamp(1,0),data:late});
  await f.db.runTransaction(async transaction=>{
    const state=await rosterHistory.rosterMutationCycle(f.db,transaction);
    const removed=await transaction.get(f.db.doc('users/late'));
    rosterHistory.recordRosterRemovals(f.db,transaction,state,'users',[removed]);
  });
  f.rows.delete('users/late');
  const live=await rosterHistory.readRosterHistory(f.db,'initial');
  assert.equal(live.length,2);
  assert.match(live.find(row=>row.email==='late@example.test').비고,/추가 2026-07-05.*삭제 /);
  const backup=await f.prepare();
  await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
  const newCycle=await readTrainingCycle(f.db);
  assert.equal(cycle.rosterAcademicYear(newCycle),2027);
  assert.deepEqual(rosterHistory.rosterAdditionFields(newCycle,new Date()),{});
  f.rows.delete('users/unchanged');
  f.rows.set('users/new',{time:new Timestamp(1,0),data:{email:'new@example.test',name:'Next'}});
  const archived=await rosterHistory.readRosterHistory(f.db,'initial');
  assert.deepEqual(archived,live);
  assert.doesNotMatch(JSON.stringify(archived),/password|private-late|Never export/);
  const catalog=await rosterHistory.rosterHistoryCatalog(f.db);
  assert.deepEqual(catalog.map(item=>[item.year,item.archived]),[[2027,false],[2026,true]]);
  await resumeTrainingCycle(f.db);
  assert.equal(cycle.rosterAcademicYear(await readTrainingCycle(f.db)),2027);
});

test('failed Firebase roster archive prevents deletion of learning records', async t=>{
  const f=await fixture(t), backup=await f.prepare();
  await assert.rejects(f.db.runTransaction(transaction=>rosterHistory.rosterMutationCycle(f.db,transaction)),/명단을 변경할 수 없습니다/);
  const base=f.db.runTransaction.bind(f.db);
  f.db.runTransaction=fn=>base(transaction=>fn({...transaction,set:(ref,data)=>{
    if(ref.path.includes('/snapshots/')) throw new Error('Synthetic roster archive failure');
    return transaction.set(ref,data);
  }}));
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/Synthetic roster archive failure/);
  assert.equal(f.mutations.length,0);
  assert.ok(f.rows.has('users/unchanged'));
});

test('reset verifies all records and reports before deleting them and purges trainee videos without copying them',async t=>{
  const f=await fixture(t), backup=await f.prepare();
  const manifest=await verifyCycleBackup(backup.folder,backup.manifestSha256);
  assert.equal(manifest.entries.length,6);
  assert.equal(JSON.parse(await fs.readFile(path.join(backup.folder,'백업검증완료.json'),'utf8')).manifestSha256,backup.manifestSha256);
  assert.deepEqual(new Set(manifest.entries.filter(e=>e.source==='firestore').map(e=>e.name)),new Set(['video_watch_times/watch','emtJobs/standard','emtJobs/light']));
  const watched=manifest.entries.find(e=>e.name==='video_watch_times/watch');
  const encoded=JSON.parse(await fs.readFile(path.join(backup.folder,watched.file),'utf8'));
  assert.deepEqual(encoded.data.mapValue.measuredAt.timestampValue,{seconds:19,nanoseconds:3});
  assert.equal(encoded.data.mapValue.large.integerValue,'1234567890123456789');
  assert.equal(encoded.data.mapValue.bytes.bytesValue,'AQID');
  assert.equal(f.mutations.length,0);
  const result=await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
  assert.equal(result.deleted,6);
  assert.equal((await readTrainingCycle(f.db)).phase,'awaiting_roster');
  assert.ok(f.rows.has('users/unchanged'));
  assert.equal(f.rows.get('users/unchanged').data.password,'Never export or delete this');
  assert.ok(f.objects.has('EGD_Dx_training/13월/F1/images/13월_sto_01.png'));
  assert.equal(result.videosDeleted,1);
  assert.equal(result.videoPayloadBackedUp,false);
  assert.ok(!f.objects.has('Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.mp4'));
  for(const name of ['Simulator_training/EMT/EMT_demo.mp4','Simulator_training/EMT/EMT-L_demo.mp4','Lectures/course.mp4','Simulator_training/EMT/EMT_result/EMT_demo.mp4']) assert.ok(f.objects.has(name),name);
  assert.ok(!f.downloads.some(name=>/\.mp4$/i.test(name)));
  assert.equal(manifest.schemaVersion,2);
  assert.equal(manifest.deleteOnlyVideos.length,1);
  await assert.rejects(withCycleWriteLease(f.db,async()=>{}),TrainingCyclePaused);
  await resumeTrainingCycle(f.db);
  assert.equal((await readTrainingCycle(f.db)).phase,'active');
  assert.notEqual((await readTrainingCycle(f.db)).cycleId,'initial');
  assert.equal((await verifyCycleBackup(backup.folder,backup.manifestSha256)).entries.length,6);
});

test('a changed or missing backup file prevents every source deletion',async t=>{
  for(const file of ['전체리포트.csv','전체리포트.xlsx','전체리포트.json']) await t.test(file,async t=>{
    const f=await fixture(t),backup=await f.prepare();await fs.writeFile(path.join(backup.folder,file),'damaged');
    await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/integrity/);
    assert.equal(f.mutations.length,0);assert.equal(f.rows.size,5);
  });
});

test('source changes or new unbacked records after backup abort before the first deletion',async t=>{
  for(const change of ['update document','new log','replace log']) await t.test(change,async t=>{
    const f=await fixture(t),backup=await f.prepare();
    if(change==='update document')f.rows.get('video_watch_times/watch').time=new Timestamp(30,0);
    if(change==='new log')f.put('log/new-unbacked','New completion');
    if(change==='replace log')f.objects.get('log/F1-Learner-MT').metadata.generation='11';
    await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/변경/);
    assert.equal(f.mutations.length,0);
  });
});

test('partial deletion cannot start a new cycle, cancel the reset, or destroy the verified recovery input',async t=>{
  const f=await fixture(t),backup=await f.prepare();f.failAfter(2);
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/Synthetic/);
  const state=await readTrainingCycle(f.db);assert.equal(state.phase,'deleting');assert.equal(state.cycleId,'initial');
  await assert.rejects(resumeTrainingCycle(f.db));await assert.rejects(cancelUndeletedCycleReset(f.db));
  assert.equal((await verifyCycleBackup(backup.folder,backup.manifestSha256)).entries.length,6);
});

test('a stopped reset resumes the original full archive and deletes only its unchanged remaining records',async t=>{
  const f=await fixture(t),backup=await f.prepare();
  const first=await readTrainingCycle(f.db);
  f.failAfter(2);
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/Synthetic/);
  const stopped=await readTrainingCycle(f.db);
  assert.equal(stopped.backupPath,backup.folder);assert.equal(stopped.backupSha256,backup.manifestSha256);
  await cycle.updateOwnedReset(f.db,first.resetId,'admin-uid',{phase:'failed'});
  const resumed=await requestCycleReset(f.db,'admin-uid','Do not replace original name');
  assert.equal(resumed.resetId,first.resetId);assert.equal(resumed.label,first.label);
  f.failAfter(Infinity);
  const receipt=await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
  assert.equal(receipt.deleted,6);assert.equal(receipt.previouslyAbsentRecords,2);
  assert.equal(f.mutations.length,7);assert.equal(new Set(f.mutations).size,7);
  assert.equal((await readTrainingCycle(f.db)).phase,'awaiting_roster');
  assert.equal((await fs.readdir(f.destination)).length,1);
});

test('a resumed deletion refuses a newly added or changed learning record and retains the original backup',async t=>{
  for(const change of ['new','changed']) await t.test(change,async t=>{
    const f=await fixture(t),backup=await f.prepare();f.failAfter(2);
    await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/Synthetic/);
    const count=f.mutations.length;
    if(change==='new')f.put('log/unbacked','New record');
    else f.rows.get('video_watch_times/watch').time=new Timestamp(31,0);
    f.failAfter(Infinity);
    await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/변경/);
    assert.equal(f.mutations.length,count);
    assert.equal((await readTrainingCycle(f.db)).backupPath,backup.folder);
  });
});

test('a resumed video deletion records previously absent video separately from confirmed deletions',async t=>{
  const f=await fixture(t);
  f.put('Simulator_training/EMT/EMT_result/F1-Learner-EMT-124.mp4','Second disposable submission','video/mp4');
  const backup=await f.prepare();f.failAfter(7);
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/Synthetic/);
  assert.equal(f.mutations.length,7);f.failAfter(Infinity);
  const receipt=await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
  assert.equal(receipt.deleted,6);assert.equal(receipt.videosDeleted,1);assert.equal(receipt.previouslyAbsentVideos.length,1);
  assert.equal(receipt.expiredBeforeDeletion.length,0);assert.equal(f.mutations.length,8);
});

test('two helpers cannot execute the same reset and an expired worker can be replaced',async t=>{
  const f=await fixture(t),state=await f.reset();
  const worker=await cycle.claimResetWorker(f.db,state.resetId,'admin-uid');
  await assert.rejects(cycle.claimResetWorker(f.db,state.resetId,'admin-uid'),/다른 백업/);
  await assert.rejects(cancelUndeletedCycleReset(f.db));
  f.rows.get(CYCLE_STATE_PATH).data.resetWorker.expiresAt=Date.now()-1;
  const replacement=await cycle.claimResetWorker(f.db,state.resetId,'admin-uid');
  try {
    await assert.rejects(cycle.requireOwnedReset(f.db,state.resetId,'admin-uid',worker.id));
    await worker.release();
    assert.equal((await cycle.requireOwnedReset(f.db,state.resetId,'admin-uid',replacement.id)).resetWorker.id,replacement.id);
  } finally {await worker.release();await replacement.release();}
});

test('verified archived raw records independently reproduce the original instructor report and restore typed values',async t=>{
  const f=await fixture(t),state=await f.reset();
  const template=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(template,XLSX.utils.aoa_to_sheet([['','직위'],['과정','강의']]),'report format');
  Object.assign(f.rows.get('video_watch_times/watch').data,{videoTitle:'Basic orientation',watchedTime:80,duration:100,sessionType:'final'});
  Object.assign(f.rows.get('emtJobs/light').data,{userEmail:'learner@example.test',completedAt:'2027-01-10T00:00:00Z'});
  const context={schemaVersion:1,categories:['simulator basic course','basic course','egd lesion dx f1'],capturedAt:Date.parse('2027-01-10T12:00:00Z'),
    catalogue:[{id:'mt',category:'Simulator Basic Course',title:'MT'},{id:'emt',category:'Simulator Basic Course',title:'EMT'},{id:'orientation',category:'Basic course',title:'Basic orientation',isVideo:true}],
    learners:[{email:'learner@example.test',name:'Learner',hospital:'Hospital',position:'F1','3월 근무':'no',joining:joiningRoster.rosterJoiningInfo({합류일:'2026-05-01',_rosterAddedAt:'2026-05-03T00:00:00Z'})}],contents:[],accounts:{'account-uid':'learner@example.test'},templateBase64:XLSX.write(template,{type:'buffer',bookType:'xlsx'}).toString('base64')};
  context.applicability={schemaVersion:1,joins:[{column:2,at:Date.parse('2026-05-01T00:00:00+09:00'),year:2026,hospital:'Hospital',position:'f1'}],deadlines:[{institution:'Hospital',year:2026,target:'F1',module:'EMT',end:Date.parse('2026-04-01T00:00:00+09:00')}],warnings:[]};
  const original={manifest:{resetId:state.resetId},report:{backupContext:context},storage:f.objects,documents:new Map([...f.rows].map(([name,record])=>[name,{data:record.data}]))};
  const report=await renderArchivedCycleReport(original);
  assert.ok(report.inapplicableCells.some(([r,c])=>report.tableData[r][1]==='EMT'&&c===2));
  assert.equal(report.backupContext.learners[0].joining.registeredAt,'2026-05-03T00:00:00.000Z');
  assert.equal(report.tableData.find(row=>row[1]==='MT')[2],'yes');
  assert.equal(report.tableData.find(row=>row[1]==='EMT')[2],'yes');
  assert.equal(report.tableData.find(row=>row[1]==='Basic orientation')[2],'yes');
  assert.ok(report.tableData.some(row=>row[0]==='EGD lesion Dx F1'&&String(row[2])==='1'));
  const backup=await prepareCycleBackup(f.db,f.bucket,f.destination,{cycleId:state.cycleId,resetId:state.resetId,label:state.label},report,{learners:context.learners});
  assert.deepEqual((await verifyArchivedReport(await readVerifiedCycleSnapshot(backup.folder,backup.manifestSha256),true)).tableData,report.tableData);
  await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
  const restored=await readVerifiedCycleSnapshot(backup.folder,backup.manifestSha256);
  assert.equal(restored.identities.learners[0].joining.manualDate,'2026-05-01');
  const [archive]=await listCycleArchives(f.destination),rosterView=await readCycleArchive(f.destination,archive.id,'roster');assert.equal(rosterView.total,1);assert.equal(rosterView.rows[0].joining.registeredAt,'2026-05-03T00:00:00.000Z');
  const joiningCsv=await exportCycleArchiveCsv(f.destination,archive.id,'roster');assert.ok(joiningCsv.csv.includes('2026-05-01'));assert.ok(joiningCsv.csv.includes('2026-05-03T00:00:00.000Z'));assert.ok(joiningCsv.csv.includes('지정 합류일'));
  const watch=restored.documents.get('video_watch_times/watch').data;
  assert.ok(watch.measuredAt instanceof Timestamp);assert.equal(watch.measuredAt.nanoseconds,3);
  assert.ok(watch.location instanceof GeoPoint);assert.deepEqual(watch.bytes,Buffer.from([1,2,3]));assert.equal(watch.large,1234567890123456789n);
  assert.equal(restored.storage.get('log/F1-Learner-MT').metadata.timeCreated,'2026-12-01T00:00:00Z');
  const summary=await restoreTrainingCycleBackup(backup.folder,path.join(f.destination,'recovered'));
  assert.equal(summary.sourceRecords,6);assert.equal(summary.recomputedFromRestoredRecords,true);assert.equal(summary.reportCellsMatch,true);
  assert.equal(f.mutations.length,7);
});

test('completion can be retried after recording the receipt but before the final cycle state commit',async t=>{
  const f=await fixture(t),backup=await f.prepare();
  const base=f.db.runTransaction.bind(f.db);let failComplete=true;
  f.db.runTransaction=fn=>base(tx=>fn({...tx,update:(ref,data)=>{
    if(failComplete && ref.path===CYCLE_STATE_PATH && data.phase==='awaiting_roster')throw new Error('Synthetic completion commit failure');
    return tx.update(ref,data);
  }}));
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/Synthetic completion/);
  assert.equal(f.mutations.length,7);assert.equal((await readTrainingCycle(f.db)).phase,'deleting');
  failComplete=false;
  const receipt=await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
  assert.equal(receipt.deleted,6);assert.equal(receipt.videosDeleted,1);assert.equal(f.mutations.length,7);
  assert.equal((await readTrainingCycle(f.db)).phase,'awaiting_roster');
});

test('an in-flight writer can finish but a paused cycle denies new writers and refuses backup deletion',async t=>{
  const f=await fixture(t);let release,started;
  const ready=new Promise(resolve=>{started=resolve;});
  const running=withCycleWriteLease(f.db,async()=>{started();await new Promise(resolve=>{release=resolve;});});
  await ready;await f.reset();assert.equal(await activeCycleWriters(f.db),1);
  await assert.rejects(withCycleWriteLease(f.db,async()=>assert.fail('must not run')),TrainingCyclePaused);
  release();await running;assert.equal(await activeCycleWriters(f.db),0);
  await cancelUndeletedCycleReset(f.db);assert.equal((await readTrainingCycle(f.db)).phase,'active');
});

test('scheduled retention completes before an entering cycle reset, and the verified archive contains untouched learning records',async t=>{
  const f=await fixture(t);
  const frame='Simulator_training/EMT/EMT_visualization/old/frame_000001.jpg';
  const attachment='Simulator_training/EMT/EMT_visualization/assessment-plot.png';
  f.put(frame,'Disposable generated frame','image/jpeg');
  f.put(attachment,'Original assessment attachment','image/png');
  const baseFile=f.bucket.file;
  let started,release;
  const ready=new Promise(resolve=>{started=resolve});
  const resume=new Promise(resolve=>{release=resolve});
  f.bucket.file=(name,options)=>{const file=baseFile(name,options);return {...file,delete:async args=>{
    if(name.endsWith('F1-Learner-EMT-123.mp4')){started();await resume;}
    return file.delete(args);
  }}};
  const cleanup=withCycleWriteLease(f.db,()=>runAutomaticCleanup(f.db,f.bucket,false,Date.parse('2026-12-26T12:00:00Z')));
  await ready;
  const state=await f.reset();
  assert.equal(await activeCycleWriters(f.db),1);
  await assert.rejects(withCycleWriteLease(f.db,()=>runAutomaticCleanup(f.db,f.bucket,false)),TrainingCyclePaused);
  release();
  const result=await cleanup;
  assert.equal(result.videos.deleted,1);assert.equal(result.visualization.deleted,1);
  assert.equal(await activeCycleWriters(f.db),0);
  assert.ok(f.objects.has(attachment));assert.ok(f.objects.has('Simulator_training/EMT/EMT_result/F1-Learner-EMT_result.txt'));
  assert.ok(f.objects.has('log/F1-Learner-MT'));assert.ok(f.rows.has('emtJobs/standard'));assert.ok(f.rows.has('video_watch_times/watch'));
  const archive=await prepareCycleBackup(f.db,f.bucket,f.destination,{cycleId:state.cycleId,resetId:state.resetId,label:state.label},f.report,{learners:[]});
  const verified=await verifyCycleBackup(archive.folder,archive.manifestSha256);
  assert.equal(verified.entries.length,7);
  assert.ok(verified.entries.some(entry=>entry.name===attachment));
  assert.ok(verified.entries.some(entry=>entry.name==='log/F1-Learner-MT'));
  assert.ok(!verified.entries.some(entry=>entry.name===frame));
  const receipt=await deleteVerifiedCycleRecords(f.db,f.bucket,archive.folder,archive.manifestSha256,'admin-uid');
  assert.equal(receipt.deleted,7);
  assert.equal((await readTrainingCycle(f.db)).phase,'awaiting_roster');
});

test('pending analysis and an invalid manifest can never expand the deletion scope to rosters',async t=>{
  const f=await fixture(t);f.rows.get('emtJobs/light').data.status='processing';
  await assert.rejects(f.prepare(),/분석이 진행/);assert.equal(f.mutations.length,0);
  await cancelUndeletedCycleReset(f.db);f.rows.get('emtJobs/light').data.status='completed';
  const backup=await f.prepare();const location=path.join(backup.folder,'manifest.json');
  const manifest=JSON.parse(await fs.readFile(location,'utf8'));manifest.entries[0]={...manifest.entries[0],source:'firestore',name:'users/unchanged',revision:{seconds:1,nanoseconds:0}};
  const body=Buffer.from(JSON.stringify(manifest));await fs.writeFile(location,body);
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,createHash('sha256').update(body).digest('hex'),'admin-uid'),/unauthorized/);
  assert.equal(f.mutations.length,0);
});

test('wrong reset owner or reset identity denies cleanup even when backup bytes are valid',async t=>{
  const f=await fixture(t),backup=await f.prepare();
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'another-admin'));
  assert.equal(f.mutations.length,0);
});

test('loopback helper requires the configured Origin, a valid administrator token and explicit confirmation',async t=>{
  const f=await fixture(t);let apiCalls=0;
  const server=createTrainingCycleHelper({db:f.db,bucket:f.bucket,destination:f.destination,appOrigin:'http://127.0.0.1:3191',
    fetch:async(_url,options)=>{
      apiCalls++;
      if(options.headers.Authorization!=='Bearer valid-admin')return new Response(JSON.stringify({error:'Forbidden'}),{status:403});
      return new Response(JSON.stringify({viewerUid:'admin-uid',state:await readTrainingCycle(f.db)}),{status:200});
    }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(url+'/health',{headers:{Origin:'https://untrusted.invalid'}})).status,403);
  assert.equal((await fetch(url+'/reset',{method:'POST',headers:{Origin:'http://127.0.0.1:3191'}})).status,401);
  const health=await(await fetch(url+'/health',{headers:{Origin:'http://127.0.0.1:3191'}})).json();
  assert.equal(health.version,2);assert.equal(health.destination,f.destination);assert.equal(health.busy,false);
  assert.equal(apiCalls,0);
  assert.equal((await fetch(url+'/reset',{method:'POST',headers:{Origin:'http://127.0.0.1:3191',Authorization:'Bearer invalid'}})).status,403);
  assert.equal((await fetch(url+'/reset',{method:'POST',headers:{Origin:'http://127.0.0.1:3191',Authorization:'Bearer valid-admin','Content-Type':'application/json'},body:JSON.stringify({label:'cohort',confirmation:'wrong'})})).status,400);
  assert.equal(f.mutations.length,0);assert.equal((await readTrainingCycle(f.db)).phase,'active');
});


test('authenticated administrator reset runs end to end through the local helper and keeps the new cycle paused',async t=>{
  const f=await fixture(t);
  f.rows.set('admin_jobs/administrator_roles',{time:new Timestamp(1,0),data:{schemaVersion:2,entries:[{email:'admin@example.test'}]}});
  const accountRows=new Map([['admin-uid',{uid:'admin-uid',email:'admin@example.test',metadata:{creationTime:'original-admin'}}],['learner-uid',{uid:'learner-uid',email:'learner@example.test',metadata:{creationTime:'original-learner'}}]]);
  const auth={listUsers:async()=>({users:[...accountRows.values()]}),getUser:async uid=>accountRows.get(uid),revokeRefreshTokens:async()=>{},deleteUser:async uid=>accountRows.delete(uid)};
  const plan=await captureResetAccountPlan(f.db,auth);

  const server=createTrainingCycleHelper({auth,db:f.db,bucket:f.bucket,destination:f.destination,appOrigin:'http://127.0.0.1:3191',
    fetch:async(_url,options)=>{
      assert.equal(options.headers.Authorization,'Bearer valid-admin');
      if(options.method==='GET')return new Response(JSON.stringify({viewerUid:'admin-uid',state:await readTrainingCycle(f.db)}));
      const body=JSON.parse(options.body);
      if(body.action==='pause')return new Response(JSON.stringify({state:await requestCycleReset(f.db,'admin-uid',body.label)}));
      assert.equal(body.action,'report');
      assert.equal(await activeCycleWriters(f.db),0);
      return new Response(JSON.stringify({state:await readTrainingCycle(f.db),report:f.report,identities:{learners:[],resetAccounts:plan}}));
    }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port;
  const headers={Origin:'http://127.0.0.1:3191',Authorization:'Bearer valid-admin','Content-Type':'application/json'};
  const response=await fetch(url+'/reset',{method:'POST',headers,body:JSON.stringify({label:'2026–2027',confirmation:'교육주기 초기화'})});
  assert.equal(response.status,202);
  let current;
  for(let i=0;i<400;i++){
    current=await(await fetch(url+'/status',{headers})).json();
    if(!current.busy)break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(current.busy,false);
  assert.equal(current.progress.phase,'complete',current.progress.message);
  assert.equal(current.state.phase,'awaiting_roster');
  assert.equal(f.mutations.length,8);
  assert.equal(f.rows.has('users/unchanged'),false);assert.equal(accountRows.size,1);assert.ok(accountRows.has('admin-uid'));assert.equal(current.state.enrollmentMode,'per-institution');
  assert.equal((await fetch(url+'/reset',{method:'POST',headers,body:JSON.stringify({label:'again',confirmation:'교육주기 초기화'})})).status,409);
});

test('a restarted helper waits for confirmation and resumes the anchored archive without requesting a partial report',async t=>{
  const f=await fixture(t),backup=await f.prepare();f.failAfter(2);
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/Synthetic/);
  const stopped=await readTrainingCycle(f.db);
  await cycle.updateOwnedReset(f.db,stopped.resetId,'admin-uid',{phase:'failed'});
  const server=createTrainingCycleHelper({db:f.db,bucket:f.bucket,destination:f.destination,appOrigin:'http://127.0.0.1:3191',fetch:async(_url,options)=>{
    assert.equal(options.method,'GET','A resumed deletion must not pause or recalculate the report');
    return new Response(JSON.stringify({viewerUid:'admin-uid',state:await readTrainingCycle(f.db)}));
  }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port;
  const headers={Origin:'http://127.0.0.1:3191',Authorization:'Bearer valid-admin','Content-Type':'application/json'};
  assert.equal((await fetch(url+'/health',{headers})).status,200);
  assert.equal((await(await fetch(url+'/status',{headers})).json()).busy,false);assert.equal(f.mutations.length,2);
  f.failAfter(Infinity);
  assert.equal((await fetch(url+'/reset',{method:'POST',headers,body:JSON.stringify({label:stopped.label,confirmation:'교육주기 초기화'})})).status,202);
  let current;
  for(let i=0;i<400;i++){
    current=await(await fetch(url+'/status',{headers})).json();if(!current.busy)break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(current.progress.phase,'complete',current.progress.message);
  assert.equal(current.state.backupPath,backup.folder);assert.equal(f.mutations.length,7);
});

test('the installed helper refuses an old server before pausing and blocks deletion when independent reconstruction fails',async t=>{
  const f=await fixture(t);let protocol=2,verified=0;
  const server=createTrainingCycleHelper({db:f.db,bucket:f.bucket,destination:f.destination,appOrigin:'http://127.0.0.1:3191',
    verifyRecovery:async()=>{verified++;throw new Error('Synthetic restoration mismatch');},
    fetch:async(_url,options)=>{
      if(options.method==='GET')return new Response(JSON.stringify({viewerUid:'admin-uid',state:await readTrainingCycle(f.db),backupProtocolVersion:protocol}));
      const body=JSON.parse(options.body);
      if(body.action==='pause')return new Response(JSON.stringify({state:await requestCycleReset(f.db,'admin-uid',body.label)}));
      return new Response(JSON.stringify({state:await readTrainingCycle(f.db),report:f.report,identities:{learners:[]}}));
    }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const url='http://127.0.0.1:'+server.address().port;
  const headers={Origin:'http://127.0.0.1:3191',Authorization:'Bearer valid-admin','Content-Type':'application/json'};
  const submit=()=>fetch(url+'/reset',{method:'POST',headers,body:JSON.stringify({label:'cohort',confirmation:'교육주기 초기화'})});
  assert.equal((await submit()).status,409);assert.equal((await readTrainingCycle(f.db)).phase,'active');
  protocol=4;assert.equal((await submit()).status,202);
  let current;
  for(let i=0;i<400;i++){
    current=await(await fetch(url+'/status',{headers})).json();if(!current.busy)break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.equal(verified,1);assert.equal(current.state.phase,'failed');assert.equal(current.state.deletionStarted,false);assert.equal(f.mutations.length,0);
});

function loadTypeScript(relative,imports,globals={}){
  const source=syncFs.readFileSync(new URL(relative,import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const exports={};vm.runInNewContext(compiled,{exports,console,Buffer,process,URL,...globals,
    require:name=>{if(name==='@/lib/error-handler')return errorHandler;assert.ok(Object.hasOwn(imports,name),'Unexpected dependency '+name);return imports[name];}});
  return exports;
}

test('coordinator authenticates administrators and prepares the full report without exposing passwords or changing accounts',async t=>{
  const f=await fixture(t);let role='admin', reportRequest;
  const backend=loadTypeScript('../app/api/admin/training-cycle/route.ts',{
    'next/server':{NextRequest,NextResponse},
    '@/lib/api-auth':{requireAdmin:async()=>role==='admin'?{uid:'admin-uid',email:'admin@example.test'}:NextResponse.json({error:'Forbidden'},{status:403})},
    '@/lib/firebase-admin':{getAdminDb:()=>f.db,getAdminStorage:()=>({bucket:()=>f.bucket}),getAdminAuth:()=>({})},
    '@/lib/user-roster':joiningRoster,'@/lib/training-cycle-accounts':{captureResetAccountPlan:async()=>({schemaVersion:1,accounts:[],rows:[],protectedEmails:['admin@example.test'],protectedUids:['admin-uid']})},'@/lib/training-cycle':cycle,'@/lib/roster-history':rosterHistory,'@/lib/egd-completion':egd,'@/lib/report-watch-time':{GENERAL_VIDEO_REPORT_CATEGORY:'일반 콘텐츠 동영상'},
    '@/lib/report-learners':{
      getReportAccountIds:async()=>new Map([['uid','learner@example.test']]),
      getReportLearners:async()=>[{email:'learner@example.test',이름:'Learner',병원:'Hospital',직위:'F1',비밀번호:'do-not-export',password:'also-private'}],
    },
    '@/app/api/instructor/generate-report/route':{POST:async request=>{
      assert.equal(request.headers.get('authorization'),'Bearer valid-admin');reportRequest=await request.json();return NextResponse.json(f.report);
    }},
  });
  const send=body=>backend.POST(new NextRequest('https://amcgi-bulletin.web.app/api/admin/training-cycle',{
    method:'POST',headers:{Authorization:'Bearer valid-admin','Content-Type':'application/json'},body:JSON.stringify(body)}));
  role='learner';assert.equal((await send({action:'pause',label:'cohort',confirmation:'교육주기 초기화'})).status,403);
  assert.equal((await readTrainingCycle(f.db)).phase,'active');
  role='admin';assert.equal((await send({action:'pause',label:'cohort',confirmation:'wrong'})).status,400);
  const paused=await(await send({action:'pause',label:'cohort',confirmation:'교육주기 초기화'})).json();
  const result=await send({action:'report',resetId:paused.state.resetId});assert.equal(result.status,200);
  const body=await result.json();assert.doesNotMatch(JSON.stringify(body.identities),/do-not-export|also-private|password|비밀번호/);
  assert.deepEqual(new Set(reportRequest.categories),new Set(['EGD lesion Dx F1','EGD lesion Dx F2','일반 콘텐츠 동영상']));
  assert.equal(reportRequest.hospitals,undefined);assert.equal(reportRequest.positions,undefined);
  assert.equal(f.mutations.length,0);
  assert.equal((await send({action:'resume'})).status,409);
});

test('administrator panel disables reset without the helper or the exact confirmation and separates roster replacement',()=>{
  const state={phase:'active',label:'cohort'};
  function panel(connected,confirmation,currentState=state,label='cohort'){
    const initial=[currentState,connected,false,label,confirmation,'',String.raw`D:\OneDrive\PC별성과백업`];let index=0;
    const module=loadTypeScript('../components/admin/TrainingCyclePanel.tsx',{
      '@/components/admin/EnrollmentStatusPanel':{default:()=>null},'react/jsx-runtime':jsx,
      react:{useState:()=>[initial[index++],()=>{}],useCallback:fn=>fn,useEffect:()=>{}},
      '@/lib/client-authenticated-fetch':{authenticatedFetch:()=>assert.fail('render must not make requests')},
      '@/lib/training-cycle-config':{isTrainingCycleHelperHealth,TRAINING_RESET_LOCAL_ORIGIN:'http://127.0.0.1:3192'},
    });
    return renderToStaticMarkup(module.default());
  }
  assert.match(panel(false,'교육주기 초기화'),/disabled=""[^>]*>교육주기 초기화/);
  assert.match(panel(true,'wrong'),/disabled=""[^>]*>교육주기 초기화/);
  assert.doesNotMatch(panel(true,'교육주기 초기화'),/disabled=""[^>]*>교육주기 초기화/);
  assert.match(panel(true,'',{phase:'active',label:'현재 교육주기',rosterYear:2026},'현재 교육주기'), /value="2026\.3 - 2027\.2"/);
  assert.match(panel(true,'교육주기 초기화'),/PC별성과백업/);
  const waiting=panel(true,'교육주기 초기화',{phase:'awaiting_roster',label:'cohort'});
  assert.match(waiting,/명단 교체 후 새 교육주기 학습 시작/);
  assert.doesNotMatch(waiting,/placeholder="교육주기 초기화"/);
});


test('administrator reset warns before making any request and cancellation clears the written confirmation', async () => {
  async function clickReset(accept, connected=true, confirmation='교육주기 초기화') {
    const initial=[{phase:'active',label:'cohort'},connected,false,'2026–2027',confirmation,''];
    const events=[], stateChanges=[];
    let index=0;
    const module=loadTypeScript('../components/admin/TrainingCyclePanel.tsx',{
      '@/components/admin/EnrollmentStatusPanel':{default:()=>null},'react/jsx-runtime':jsx,
      react:{
        useState:()=>{
          const slot=index++;
          return [initial[slot],value=>stateChanges.push([slot,value])];
        },
        useCallback:fn=>fn,
        useEffect:()=>{},
      },
      '@/lib/client-authenticated-fetch':{
        authenticatedFetch:async (url,options)=>{
          events.push({url,options});
          return {ok:true,json:async()=>({})};
        },
      },
      '@/lib/training-cycle-config':{isTrainingCycleHelperHealth,TRAINING_RESET_LOCAL_ORIGIN:'http://127.0.0.1:3192'},
    },{window:{confirm:message=>{events.push(message);return accept;}}});
    function findReset(node) {
      if (!node || typeof node!=='object') return;
      if (node.type==='button' && node.props.children==='교육주기 초기화') return node;
      const children=[node.props?.children].flat();
      for (const child of children) {
        const result=findReset(child);
        if (result) return result;
      }
    }
    const button=findReset(module.default());
    assert.ok(button);
    await button.props.onClick();
    return {events,stateChanges};
  }
  const cancelled=await clickReset(false);
  assert.equal(cancelled.events.length,1);
  assert.match(cancelled.events[0],/경고.*2026–2027/);
  assert.match(cancelled.events[0],/백업 및 검증 후 삭제/);
  assert.match(cancelled.events[0],/백업 없이 삭제되므로 복구할 수 없습니다/);
  assert.deepEqual(cancelled.stateChanges,[[4,'']]);
  assert.deepEqual((await clickReset(true,false)).events,[]);
  assert.deepEqual((await clickReset(true,true,'wrong')).events,[]);
  const accepted=await clickReset(true);
  assert.equal(accepted.events.length,2);
  assert.equal(accepted.events[0],cancelled.events[0]);
  assert.equal(accepted.events[1].url,'http://127.0.0.1:3192/reset');
  assert.equal(accepted.events[1].options.method,'POST');
  assert.deepEqual(JSON.parse(accepted.events[1].options.body),{label:'2026–2027',confirmation:'교육주기 초기화'});
});


test('the old all-log deletion API cannot bypass independent cycle backup verification',async()=>{
  const route=loadTypeScript('../app/api/admin/delete-logs/route.ts',{
    'next/server':{NextRequest,NextResponse},
    '@/lib/api-auth':{requireAdmin:async()=>({uid:'admin-uid',email:'admin@example.test'}),withTrainingCycleWrite:()=>assert.fail('old all-log path must not write')},
    '@/lib/firebase-admin':{getAdminDb:()=>assert.fail('must not reach Firebase'),getAdminStorage:()=>assert.fail('must not reach Firebase'),getAdminAuth:()=>assert.fail('must not reach Auth')},
    '@/lib/log-archive':{backupAndDeleteLogs:()=>assert.fail('must not delete'),requirePrivateLogArchive:()=>assert.fail('must not write a cloud archive'),UnsafeBackupAccess:class extends Error{}},
    '@/lib/user-roster':{getRosterEmail:()=>''},
  });
  const response=await route.POST(new NextRequest('https://amcgi-bulletin.web.app/api/admin/delete-logs',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'backup-and-delete',scope:'all'})}));
  assert.equal(response.status,409);
  assert.match((await response.json()).error,/교육주기 초기화/);
});


test('legacy watch-time cleanup observes the paused-cycle barrier before touching records',async()=>{
  const route=loadTypeScript('../app/api/video/watch-time/cleanup/route.ts',{
    'next/server':{NextRequest,NextResponse},
    '@/lib/api-auth':{requireAdmin:async()=>({uid:'admin-uid',email:'admin@example.test'}),
      withTrainingCycleWrite:async()=>NextResponse.json({code:'TRAINING_CYCLE_PAUSED'},{status:503})},
    '@/lib/firebase-admin':{getAdminDb:()=>assert.fail('paused cleanup must not touch watch-time records')},
  });
  const response=await route.DELETE(new NextRequest('https://amcgi-bulletin.web.app/api/video/watch-time/cleanup?email=a&videoTitle=b',{method:'DELETE'}));
  assert.equal(response.status,503);
});


test('a missing full report aborts before backing up or deleting grading records',async t=>{
  const f=await fixture(t);f.report.tableData=[];
  await assert.rejects(f.prepare(),/전체 리포트 형식/);
  assert.equal(f.mutations.length,0);
  assert.equal((await readTrainingCycle(f.db)).deletionStarted,false);
});


test('opening user management loads the roster without automatically mirroring or changing Authentication',()=>{
  const text=syncFs.readFileSync(new URL('../app/(admin)/admin/users/page.tsx',import.meta.url),'utf8');
  const parsed=ts.createSourceFile('page.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const component=parsed.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='AdminUsersPage');
  const effect=component.body.statements.find(node=>ts.isExpressionStatement(node)&&ts.isCallExpression(node.expression)&&
    node.expression.expression.getText(parsed)==='useEffect'&&node.getText(parsed).includes('loadUsers()'));
  assert.ok(effect);
  const code=ts.transpileModule(effect.getText(parsed),{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
  let loads=0,mirrors=0;
  const context={user:{uid:'admin-1'},initialLoadFor:{current:null},useEffect:callback=>callback(),
    loadUsers:()=>{loads++;},synchronizeAuth:()=>{mirrors++;}};
  vm.runInNewContext(code,context);vm.runInNewContext(code,context);
  assert.equal(loads,1);assert.equal(mirrors,0);
  context.user.uid='admin-2';vm.runInNewContext(code,context);
  assert.equal(loads,2);assert.equal(mirrors,0);
});


test('the web accepts independently configured PC paths and rejects an old helper',()=>{
  const base={service:'aio-gi-training-cycle',version:2,backupProtocolVersion:4,localSettingsVersion:1,busy:false,appOrigin:'https://amcgi-bulletin.web.app',apiOrigin:'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app'};
  for(const destination of [String.raw`C:\Users\admin\backups`,String.raw`D:\OneDrive\성과백업`]) assert.ok(isTrainingCycleHelperHealth({...base,destination}));
  assert.equal(isTrainingCycleHelperHealth({...base,destination:'relative/path'}),false);
  assert.equal(isTrainingCycleHelperHealth({...base,destination:'C:\\backups',localSettingsVersion:undefined}),false);
});

test('all persisted report formats and result attachments are backed up and removed from every learner result root',async t=>{
  const f=await fixture(t);
  const names=['Simulator_training/MT/MT_result/old-evaluation.pdf','Simulator_training/SHT/SHT_result/summary.csv',
    'Simulator_training/LHT/LHT_result/nested/report.xlsx','Simulator_training/EMT/EMT_visualization/analysis.json',
    'Simulator_training/EMT/EMT_visualization/plot.png','Simulator_training/EMT/EMT_result/legacy-report.docx',
    'Simulator_training/EMT/EMT_result/F1-Learner-EMT_expert_comparison.txt'];
  // A legacy report with mislabeled MIME must still be backed up, never treated as disposable video.
  for(const name of names)f.put(name,'Exact original report bytes: '+name,name.endsWith('.pdf')?'video/mp4':'text/plain');
  const backup=await f.prepare(),manifest=await verifyCycleBackup(backup.folder,backup.manifestSha256);
  for(const name of names){
    const entry=manifest.entries.find(item=>item.name===name);assert.ok(entry,name);
    assert.deepEqual(await fs.readFile(path.join(backup.folder,entry.file)),f.objects.get(name).body);
  }
  const receipt=await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
  assert.equal(receipt.deleted,6+names.length);
  for(const name of names)assert.ok(!f.objects.has(name),name);
  assert.equal((await readTrainingCycle(f.db)).phase,'awaiting_roster');
});

test('all submission video formats are purged without payload downloads while teaching videos and adjacent folders remain',async t=>{
  const f=await fixture(t);
  const submitted=['Simulator_training/MT/MT_result/F2-Learner-MT-1.AVI','Simulator_training/SHT/SHT_result/F2-Learner-SHT-2.mov',
    'Simulator_training/LHT/LHT_result/F2-Learner-LHT-3.webm','Simulator_training/EMT/EMT_visualization/F2-Learner-EMT-4.mp4',
    'Simulator_training/EMT/EMT_result/F2-Learner-EMT-5.upload'];
  const protectedNames=['Simulator_training/MT/MT_result_backup/student.mp4','Simulator_training/SHT/lecture.mp4',
    'Simulator_training/EMT/EMT_result/시범영상.mp4','Simulator_training/EMT/EMT_visualization/expert_example.mp4',
    'Simulator_training/LHT/LHT_result/강의자료/lesson.mp4','EGD_Hemostasis_training/lecture/lecture.mp4'];
  for(const name of submitted)f.put(name,'NEVER DOWNLOAD THIS VIDEO','video/mp4');
  for(const name of protectedNames)f.put(name,'Teaching content','video/mp4');
  const backup=await f.prepare(),manifest=await verifyCycleBackup(backup.folder,backup.manifestSha256);
  assert.equal(manifest.entries.length,6);assert.equal(manifest.deleteOnlyVideos.length,1+submitted.length);
  assert.ok(!f.downloads.some(name=>submitted.includes(name)));
  const receipt=await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
  assert.equal(receipt.videosDeleted,1+submitted.length);
  for(const name of submitted)assert.ok(!f.objects.has(name),name);
  for(const name of protectedNames)assert.ok(f.objects.has(name),name);
  const stored=JSON.parse(await fs.readFile(path.join(backup.folder,'초기화완료.json'),'utf8'));
  assert.equal(stored.videoPayloadBackedUp,false);assert.equal(stored.deletedVideos.length,1+submitted.length);
});

test('scheduled video expiry during backup does not invalidate verified learning records',async t=>{
  const f=await fixture(t),backup=await f.prepare();
  f.objects.delete('Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.mp4');
  const receipt=await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
  assert.equal(receipt.deleted,6);assert.equal(receipt.videosDeleted,0);assert.equal(receipt.expiredBeforeDeletion.length,1);
  assert.equal((await readTrainingCycle(f.db)).phase,'awaiting_roster');
});

test('missing videos and replaced generations during deletion are handled without unconditional deletion',async t=>{
  for(const race of ['expired','replaced'])await t.test(race,async t=>{
    const f=await fixture(t),backup=await f.prepare(),original=f.bucket.file;let changed=false;
    f.bucket.file=(name,options)=>{
      const file=original(name,options);return{...file,delete:async opts=>{
        if(name.endsWith('.mp4')&&!changed){changed=true;
          if(race==='expired'){f.objects.delete(name);throw Object.assign(new Error('expired'),{code:404});}
          f.objects.get(name).metadata.generation='11';throw Object.assign(new Error('generation changed'),{code:412});
        }
        return file.delete(opts);
      }};
    };
    const receipt=await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
    assert.equal(receipt.videosDeleted,race==='expired'?0:1);
    if(race==='expired')assert.equal(receipt.alreadyAbsentVideos.length,1);
    else assert.equal(receipt.deletedVideos[0].revision,'11');
    assert.equal((await readTrainingCycle(f.db)).phase,'awaiting_roster');
  });
});

test('late trainee uploads are removed but persistent uploads or deletion errors prevent cycle completion',async t=>{
  for(const race of ['one late upload','persistent uploads','permission error'])await t.test(race,async t=>{
    const f=await fixture(t),backup=await f.prepare(),original=f.bucket.file;let attempts=0;
    f.bucket.file=(name,options)=>{
      const file=original(name,options);return{...file,delete:async opts=>{
        if(name.endsWith('.mp4')&&race==='permission error')throw Object.assign(new Error('Video permission denied'),{code:403});
        await file.delete(opts);
        if(name.endsWith('.mp4')&&(race==='persistent uploads'||attempts===0))f.put('Simulator_training/MT/MT_result/late-'+(++attempts)+'.mp4','Late student video');
      }};
    };
    if(race==='one late upload'){
      const receipt=await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid');
      assert.equal(receipt.videosDeleted,2);assert.equal((await readTrainingCycle(f.db)).phase,'awaiting_roster');
    }else{
      await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid'),/남은 학습 기록|Video permission denied/);
      assert.equal((await readTrainingCycle(f.db)).cycleId,'initial');
      assert.equal((await verifyCycleBackup(backup.folder,backup.manifestSha256)).entries.length,6);
      await assert.rejects(fs.access(path.join(backup.folder,'초기화완료.json')));
    }
  });
});

test('a manifest cannot list a lecture as a delete-only student video',async t=>{
  const f=await fixture(t),backup=await f.prepare(),location=path.join(backup.folder,'manifest.json');
  const manifest=JSON.parse(await fs.readFile(location,'utf8'));
  manifest.deleteOnlyVideos.push({name:'Lectures/course.mp4',revision:'10',bytes:'15',contentType:'video/mp4'});
  const body=Buffer.from(JSON.stringify(manifest));await fs.writeFile(location,body);
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,createHash('sha256').update(body).digest('hex'),'admin-uid'),/unauthorized/);
  assert.equal(f.mutations.length,0);
});


test('legacy archives remain verifiable offline but cannot bypass the new media cleanup policy',async t=>{
  const f=await fixture(t),backup=await f.prepare(),location=path.join(backup.folder,'manifest.json');
  const manifest=JSON.parse(await fs.readFile(location,'utf8'));manifest.schemaVersion=1;delete manifest.deleteOnlyVideos;
  const body=Buffer.from(JSON.stringify(manifest));await fs.writeFile(location,body);
  const digest=createHash('sha256').update(body).digest('hex');
  assert.equal((await verifyCycleBackup(backup.folder,digest)).schemaVersion,1);
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,digest,'admin-uid'),/이전 형식 백업/);
  assert.equal(f.mutations.length,0);
});

test('account cleanup runs only after verified record cleanup and failure cannot finish the new cohort',async t=>{
  const f=await fixture(t),backup=await f.prepare();let attempts=0;
  const cleanup=async()=>{attempts++;assert.equal([...f.objects.keys()].filter(name=>name.startsWith('log/')).length,0);
    assert.equal(f.rows.has('video_watch_times/watch'),false);if(attempts===1)throw Error('Synthetic account cleanup failure');
    return {deletedAccounts:1,deletedRows:1,protectedAdministrators:1,institutions:['가상센터']};};
  await assert.rejects(deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid',undefined,cleanup),/Synthetic account/);
  assert.equal((await readTrainingCycle(f.db)).deletionStarted,true);assert.notEqual((await readTrainingCycle(f.db)).phase,'awaiting_roster');
  await assert.rejects(fs.access(path.join(backup.folder,'초기화완료.json')));
  await deleteVerifiedCycleRecords(f.db,f.bucket,backup.folder,backup.manifestSha256,'admin-uid',undefined,cleanup);
  const state=await readTrainingCycle(f.db);assert.equal(state.phase,'awaiting_roster');assert.equal(state.enrollmentMode,'per-institution');
  assert.deepEqual(state.expectedInstitutions,['가상센터']);assert.equal(attempts,2);
});

test('local archive HTTP endpoints enforce administrator tokens and Origin, verify content and never write records',async t=>{
  const f=await fixture(t);await f.prepare();const before=[...f.rows];
  const server=createTrainingCycleHelper({db:f.db,bucket:f.bucket,destination:f.destination,appOrigin:'http://127.0.0.1:3191',fetch:async(_url,options)=>{
    assert.equal(options.method,'GET');return options.headers.Authorization==='Bearer admin'?new Response(JSON.stringify({viewerUid:'admin-uid',state:await readTrainingCycle(f.db)})):new Response('{}',{status:403});
  }});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port,headers={Origin:'http://127.0.0.1:3191',Authorization:'Bearer admin'};
  assert.equal((await fetch(base+'/archives',{headers:{Origin:headers.Origin}})).status,401);
  assert.equal((await fetch(base+'/archives',{headers:{...headers,Authorization:'Bearer learner'}})).status,403);
  assert.equal((await fetch(base+'/archives',{headers:{...headers,Origin:'https://untrusted.test'}})).status,403);
  const {archives}=await (await fetch(base+'/archives',{headers})).json();assert.equal(archives.length,1);
  const view=await(await fetch(base+'/archive?archive='+archives[0].id+'&type=completion',{headers})).json();
  assert.equal(view.total,2);assert.ok(view.rows.some(row=>row.email==='learner@example.test'));
  assert.equal((await fetch(base+'/archive-export?archive='+archives[0].id+'&type=completion&year=2026',{headers:{...headers,Authorization:'Bearer learner'}})).status,403);
  const csvResponse=await fetch(base+'/archive-export?archive='+archives[0].id+'&type=completion&year=2026',{headers});
  assert.equal(csvResponse.status,200);const output=await csvResponse.json();assert.equal(output.records,2);assert.match(output.fileName,/^2026_.*_이수·완료로그\.csv$/);assert.ok(output.csv.startsWith('\uFEFF'));assert.ok(output.csv.includes('learner@example.test'));
  const attachment=await fetch(base+'/archive-file?archive='+archives[0].id+'&entry='+view.rows[0].attachment,{headers});
  assert.equal(attachment.status,200);assert.ok(attachment.headers.get('X-Archive-Filename'));assert.ok((await attachment.text()).includes('Email:'));
  assert.equal((await fetch(base+'/archive?archive=../&type=watch',{headers})).status,503);
  assert.deepEqual([...f.rows],before);assert.equal(f.mutations.length,0);
});