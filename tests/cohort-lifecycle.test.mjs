import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import ts from 'typescript';
import {Timestamp} from 'firebase-admin/firestore';
import * as userRoster from '../lib/user-roster.ts';
import {cleanRosterFields} from '../lib/roster-history.ts';
import {activateRegisteredCohort,cohortLearningPeriod,rosterAcademicYear,withCycleWriteLease} from '../lib/training-cycle.ts';
import {egdAccess,egdCalendar,egdViewerFor} from '../lib/egd-review-policy.ts';
import {isInstitutionHospital} from '../lib/institution-match.ts';
import {prepareCycleBackup} from '../lib/training-cycle-backup.ts';
import {listCycleArchives,readCycleArchive,readArchiveAttachment} from '../lib/training-cycle-archive.ts';
import {filterSubmittedVideos} from '../lib/submitted-video-filters.ts';
function load(file,imports) {
    const source=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'),exports={};
    const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    vm.runInNewContext(code,{exports,Buffer,console,URL,Date,require:name=>{assert.ok(Object.hasOwn(imports,name),'Unexpected import '+name);return imports[name];}});
    return exports;
}
const admins=[{email:'admin-a@example.test'},{email:'admin-b@example.test'}];
function accountsFixture() {
    const rows=new Map([
        ['users/a',{email:admins[0].email,name:'관리자 A'}],['users/b',{email:admins[1].email,name:'관리자 B'}],
        ['users/l',{email:'learner@example.test',name:'가상 학습자',hospital:'가상센터',password:'never archive'}],
        ['users/t',{email:'teacher@example.test',name:'가상 교육자',instructor:'yes'}],['patients/legacy',{email:'old@example.test'}],
    ]);
    const users=new Map(['a','b','l','t','anonymous'].map((uid,i)=>[uid,{uid,email:[admins[0].email,admins[1].email,'learner@example.test','teacher@example.test',undefined][i],metadata:{creationTime:'original-'+uid}}]));
    const deleted=[],revoked=[];let failUid='';
    const doc=(p)=>({id:p.split('/')[1],ref:{path:p,delete:async options=>{assert.equal(options.lastUpdateTime.seconds,1);rows.delete(p);}},updateTime:{seconds:1,nanoseconds:2},data:()=>rows.get(p)});
    const db={collection:name=>({get:async()=>({docs:[...rows.keys()].filter(x=>x.startsWith(name+'/')).map(doc)})})};
    const auth={listUsers:async()=>({users:[...users.values()]}),getUser:async uid=>users.get(uid),
        revokeRefreshTokens:async uid=>revoked.push(uid),deleteUser:async uid=>{if(uid===failUid)throw Error('synthetic failure');deleted.push(uid);users.delete(uid);}};
    const api=load('lib/training-cycle-accounts.ts',{
        'firebase-admin/firestore':{Timestamp},'./administrator-directory.ts':{readAdministratorDirectory:async()=>admins},
        './roster-sync-lease.ts':{withRosterSyncLease:async(_db,action)=>action(async()=>{})},'./roster-history.ts':{cleanRosterFields},'./user-roster.ts':userRoster,
    });
    return {db,auth,api,rows,users,deleted,revoked,fail:uid=>{failUid=uid;}};
}
test('reset captures identity-only backup, then removes every non-admin including educators and anonymous Auth',async()=>{
    const f=accountsFixture();Object.assign(f.rows.get('users/l'),{합류일:'2027-05-01',_rosterAddedAt:'2027-05-03T00:00:00Z'});const plan=await f.api.captureResetAccountPlan(f.db,f.auth);
    const joining=plan.rows.find(row=>row.path==='users/l').joining;assert.equal(joining.manualDate,'2027-05-01');assert.equal(joining.registeredAt,'2027-05-03T00:00:00.000Z');assert.equal(joining.source,'declared');assert.equal(plan.rows.find(row=>row.path==='users/l').fields._rosterAddedAt,undefined);
    assert.ok(!JSON.stringify(plan).includes('never archive'));assert.equal(plan.rows.length,5);
    let owned=0;const result=await f.api.purgeResetAccounts(f.db,f.auth,plan,async()=>owned++);
    assert.equal(result.deletedAccounts,3);assert.equal(result.deletedRows,3);assert.equal(owned,7);
    assert.deepEqual([...f.users.keys()],['a','b']);assert.deepEqual([...f.rows.keys()],['users/a','users/b']);
    assert.deepEqual(f.deleted,f.revoked);
});
test('account cleanup fails closed on new users, protects administrators, and resumes partial deletion',async()=>{
    const f=accountsFixture(),plan=await f.api.captureResetAccountPlan(f.db,f.auth);
    f.users.set('new',{uid:'new',email:'new@example.test',metadata:{creationTime:'new'}});
    await assert.rejects(()=>f.api.purgeResetAccounts(f.db,f.auth,plan,async()=>{}),/백업 후 인증/);assert.equal(f.deleted.length,0);
    f.users.delete('new');f.fail('t');
    await assert.rejects(()=>f.api.purgeResetAccounts(f.db,f.auth,plan,async()=>{}),/synthetic failure/);
    assert.ok(f.users.has('a')&&f.users.has('b'));f.fail('');
    await f.api.purgeResetAccounts(f.db,f.auth,plan,async()=>{});
    assert.deepEqual([...f.users.keys()],['a','b']);assert.equal(f.rows.size,2);
});
test('current reset ownership is checked before any account deletion',async()=>{
    const f=accountsFixture(),plan=await f.api.captureResetAccountPlan(f.db,f.auth);
    await assert.rejects(()=>f.api.purgeResetAccounts(f.db,f.auth,plan,async()=>{throw Error('owner changed');}),/owner changed/);
    assert.equal(f.deleted.length,0);assert.equal(f.rows.size,5);
});
test('a registered institution starts the new cohort, legacy/paused/empty cohorts do not auto-start',async()=>{
    for(const [phase,mode,ready,expected] of [['awaiting_roster','per-institution',1,'active'],['awaiting_roster','per-institution',0,'awaiting_roster'],['awaiting_roster',undefined,1,'awaiting_roster'],['failed','per-institution',1,'failed']]) {
        const state={phase,enrollmentMode:mode};
        const db={doc:()=>({}),runTransaction:async fn=>fn({get:async()=>({data:()=>state}),update:(_r,value)=>Object.assign(state,value)})};
        await activateRegisteredCohort(db,ready);assert.equal(state.phase,expected);
    }
});
test('February new-cohort general learning is writable, EGD waits until March31 and credits April, F2 F1 references remain complete',async()=>{
    const state={cycleId:'new',phase:'active',rosterYear:2027,openedAt:'2027-02-15T09:00:00+09:00',enrollmentMode:'per-institution'};
    let writes=0;const ref={delete:async()=>{},update:async()=>{}};
    const db={doc:()=>({}),collection:()=>({doc:()=>ref}),runTransaction:async fn=>fn({get:async()=>({exists:true,data:()=>state}),create(){}})};
    await withCycleWriteLease(db,async()=>writes++);assert.equal(writes,1);
    for(const at of ['2027-02-20T10:00:00+09:00','2027-03-30T23:59:59+09:00']) {
        assert.equal(cohortLearningPeriod(state,new Date(at)).preLearning,true);
        const period=egdCalendar(state,new Date(at));
        assert.equal(egdAccess(egdViewerFor('F1',false),period,'F1',4,2027),null);
        assert.equal(egdAccess(egdViewerFor('F2',false),period,'F2',4,2027),null);
        for(let month=4;month<=14;month++)assert.equal(egdAccess(egdViewerFor('F2',false),period,'F1',month,2026).canComplete,false);
    }
    const at=new Date('2027-03-31T00:00:00+09:00');
    assert.equal(cohortLearningPeriod(state,at).preLearning,false);const period=egdCalendar(state,at);
    assert.equal(period.current,4);assert.equal(egdAccess(egdViewerFor('F1',false),period,'F1',4,2027).canComplete,true);
});
function enrollmentFixture() {
    const cycle={cycleId:'new-cohort',phase:'awaiting_roster',rosterYear:2027,enrollmentMode:'per-institution',expectedInstitutions:['AMC','세브란스병원','한림대성심병원']};
    const docs=new Map(),rows=[{email:'one@example.test',hospital:'서울아산병원',_rosterAddedCycle:cycle.cycleId}];
    docs.set('admin_jobs/training_enrollment/cycles/'+cycle.cycleId,{enabled:true,institutions:cycle.expectedInstitutions,noLearners:['한림대성심병원']});
    const snap=p=>({exists:docs.has(p),data:()=>docs.get(p)});
    const ref=p=>({path:p,delete:async()=>docs.delete(p),get:async()=>snap(p),set:async value=>docs.set(p,value),update:async value=>docs.set(p,{...docs.get(p),...value})});
    const db={doc:ref,collection:name=>({get:async()=>({docs:name==='users'?rows.map(row=>({data:()=>row})):[]})}),
        runTransaction:async fn=>fn({get:async r=>snap(r.path),create:(r,data)=>{assert.ok(!docs.has(r.path));docs.set(r.path,data);}})};
    const auth={listUsers:async()=>({users:[{email:'one@example.test'}]})};
    const api=load('lib/training-enrollment.ts',{'node:crypto':crypto,'./training-cycle.ts':{readTrainingCycle:async()=>cycle,rosterAcademicYear},
        './auth-server.ts':{readAdministratorDirectory:async()=>admins},'./user-roster.ts':userRoster,'./institution-match.ts':{isInstitutionHospital}});
    return {api,db,auth,docs,cycle};
}
test('enrollment deadlines use KST, institution aliases, successful Auth registration and no-learners exceptions',async()=>{
    const f=enrollmentFixture();
    const early=await f.api.enrollmentPreview(f.db,f.auth,new Date('2027-02-21T08:59:59+09:00'));assert.equal(early.due,false);
    const due=await f.api.enrollmentPreview(f.db,f.auth,new Date('2027-02-21T09:00:00+09:00'));
    assert.equal(due.due,true);assert.deepEqual(Array.from(due.missing),['세브란스병원']);
    assert.equal(due.institutions[0].registered,1);
    await assert.rejects(()=>f.api.saveEnrollmentSettings(f.db,{enabled:true,institutions:['AMC'],noLearners:['unknown']}),/참여 기관/);
});
test('reminders send only once per cohort/admin and SMTP uncertainty is not automatically retried',async()=>{
    const f=enrollmentFixture(),out=[];
    const now=new Date('2027-02-21T09:00:00+09:00');
    await f.api.deliverEnrollmentReminder(f.db,f.auth,async(to,subject,text)=>out.push({to,subject,text}),now);
    await f.api.deliverEnrollmentReminder(f.db,f.auth,async()=>{throw Error('duplicate');},now);
    assert.equal(out.length,2);assert.ok(out.every(x=>x.text.includes('세브란스병원')&&!x.text.includes('one@example.test')));
    const g=enrollmentFixture();let attempts=0;
    await g.api.deliverEnrollmentReminder(g.db,g.auth,async()=>{attempts++;throw Error('SMTP uncertain');},now);
    await g.api.deliverEnrollmentReminder(g.db,g.auth,async()=>{attempts++;},now);
    assert.equal(attempts,2);assert.ok([...g.docs.values()].some(x=>x.state==='uncertain'));
});
test('disabled registration reminders and finished cohorts never send mail',async()=>{
    const f=enrollmentFixture();const now=new Date('2027-02-22T09:00:00+09:00');
    f.docs.get('admin_jobs/training_enrollment/cycles/'+f.cycle.cycleId).enabled=false;
    await f.api.deliverEnrollmentReminder(f.db,f.auth,async()=>assert.fail('mail forbidden'),now);
    f.docs.get('admin_jobs/training_enrollment/cycles/'+f.cycle.cycleId).enabled=true;f.cycle.phase='failed';
    await f.api.deliverEnrollmentReminder(f.db,f.auth,async()=>assert.fail('old cycle forbidden'),now);
});
test('verified local archives support multiple PC paths, read-only views, filters, attachments and reject corruption/traversal',async()=>{
    const temporary=await fsp.mkdtemp(path.join(os.tmpdir(),'aio-cohort-archive-'));
    try {
        const text=Buffer.from('Email: learner@example.test\nName: 가상 학습자\nHospital: 가상센터\nDate: 2027-02-14\nAction: EMT\nResult: PASS\nVideo URL: https://example.test/private?token=secret');
        const file={name:'log/EMT-sample.txt',metadata:{generation:'1',size:String(text.length),contentType:'text/plain'},download:async()=>[text]};
        const bucket={name:'synthetic',getFiles:async({prefix})=>[[file].filter(x=>x.name.startsWith(prefix))],file:()=>file};
        const db={collection:()=>({get:async()=>({docs:[]})})};
        const report={tableData:[['기관','가상센터'],['직위','F1'],['이름','가상 학습자'],['기초 강의','yes']]};
        const backup=await prepareCycleBackup(db,bucket,temporary,{cycleId:'old',resetId:'reset',label:'가상 교육주기'},report,{learners:[{email:'learner@example.test',name:'가상 학습자',hospital:'가상센터'}]});
        const archives=await listCycleArchives(temporary);assert.equal(archives.length,1);
        const view=await readCycleArchive(temporary,archives[0].id,'completion',0,'가상센터','learner');
        assert.equal(view.total,1);assert.ok(!view.rows[0].details.includes('token=secret'));
        const attachment=await readArchiveAttachment(temporary,archives[0].id,view.rows[0].attachment);assert.equal(attachment.body.toString(),text.toString());
        assert.equal((await readCycleArchive(temporary,archives[0].id,'report')).table.length,4);
        await assert.rejects(()=>readCycleArchive(temporary,'../escape','completion'),/백업 선택/);
        const copied=path.join(temporary,'다른PC');await fsp.mkdir(copied);await fsp.cp(backup.folder,path.join(copied,path.basename(backup.folder)),{recursive:true});
        const onOtherPc=await listCycleArchives(copied);assert.equal((await readCycleArchive(copied,onOtherPc[0].id,'completion')).total,1);
        await fsp.appendFile(path.join(backup.folder,'전체리포트.json'),'tamper');
        await assert.rejects(()=>readCycleArchive(temporary,archives[0].id,'completion'),/integrity/);
    } finally {
        assert.ok(path.resolve(temporary).startsWith(path.resolve(os.tmpdir())+path.sep));
        assert.ok(path.basename(temporary).startsWith('aio-cohort-archive-'));
        await fsp.rm(temporary,{recursive:true,force:true});
    }
});
test('submitted-video filters narrow already-authorized results and never expand a role scope',()=>{
    const rows=[{hospital:'AMC',name:'가상1',ownerEmail:'one@example.test'},{hospital:'세브란스',name:'가상2',ownerEmail:'two@example.test'}];
    assert.equal(filterSubmittedVideos(rows,'서울아산병원','').length,1);
    assert.equal(filterSubmittedVideos(rows,'','two@example.test')[0].name,'가상2');
    assert.equal(filterSubmittedVideos(rows.slice(0,1),'세브란스','').length,0);
});