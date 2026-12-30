import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { NextRequest, NextResponse } from 'next/server.js';
import * as automatic from '../lib/automatic-education.ts';
import * as rosterUtils from '../lib/user-roster.ts';

const year='2026';
const sheet={name:'연간 일정',isAnnualSchedule:true,notes:[],columns:[],rows:[
  ['실무','감독','대상','모듈','2월전','2월후','3월전','3월후','4월전','4월후','5월전','5월후','13월전','13월후','14월전','14월후'],
  ['', '', 'F1','EMT','','x','x'],
  ['', '', 'F1','EMT 시험','','','x'],
  ['', '', 'F1','EGD Hemostasis 강의 및 실습: Injecction','','','x'],
  ['', '', '공통','AI patient Hx taking 훈련 (10 cases)','','','','','x','x','x','x'],
  ['', '', '공통','EGD Lesion Dx. 훈련 (매월 업로드)','','','','','x','x','x','x','x','x','x','x'],
].map((values,index)=>({number:index+1,height:20,cells:values.map((text,column)=>({text,column}))}))};
const plan=automatic.buildAutomaticPlan(year,'1.04',sheet);
const people=[{email:'one@example.test',name:'Same name',position:'F1'},{email:'two@example.test',name:'Same name',position:'F1'},{email:'three@example.test',name:'F2 learner',position:'F2C'}];
const report={recipientEmails:['two@example.test','one@example.test','three@example.test','other@example.test','hanlim@example.test'],tableData:[[],[],[],['Simulator Basic Course','EMT','no','yes','yes','no','no'],['Simulator Advanced Course','Injection','63%','yes','yes'],['EGD lesion Dx F1','F1_4월','3','10',''],['EGD lesion Dx F2','F2_4월','','','10']]};
const options=(periodId,mode,moduleIds=[])=>({periodId,mode,moduleIds});
const preview=(req,counts={})=>automatic.createAutomaticPreview(plan,req,people,['teacher@example.test'],report,counts,'2026-12-18T00:00:00Z');

test('short, long, monthly and disjoint schedules derive actual dates and update with revised marks',()=>{
  const timing=(module,periodId)=>automatic.moduleTiming(plan,plan.modules[module],periodId);
  assert.deepEqual(timing(0,'2-second'),{short:false,start:'2026-02-16',progress:'2026-03-01',reminder:'2026-03-13',final:'2026-03-15'});
  assert.deepEqual(timing(2,'3-first'),{short:true,start:'2026-03-01',reminder:'2026-03-14',final:'2026-03-15'});
  assert.deepEqual(timing(4,'4-first'),{short:false,start:'2026-04-01',progress:'2026-04-15',reminder:'2026-04-28',final:'2026-04-30'});
  assert.equal(timing(4,'5-first').start,'2026-05-01');
  assert.equal(timing(4,'14-second').final,'2027-02-28');
  assert.ok(automatic.isInstitutionHospital('한림대성심병원','한림대평촌성심'));
  assert.ok(automatic.isInstitutionHospital('세브란스','신촌세브란스'));
  assert.equal(plan.modules[1].mapping,undefined);
  assert.equal(plan.modules[2].mapping.titles[0],'Injection');
  assert.deepEqual(automatic.categoryNames([plan.modules[4]],new Set(['F1'])),['EGD lesion Dx F1']);
  assert.match(plan.modules[2].note,/실습은 교육자 확인/);
  assert.throws(()=>automatic.scheduledModules(plan,options('2-second','final',['2'])),/선택/);
  assert.throws(()=>automatic.scheduledModules(plan,options('3-first','progress',['4'])),/선택/);
  const revised=structuredClone(sheet);
  revised.rows[1].cells[6].text='';
  const next=automatic.buildAutomaticPlan(year,'1.05',revised);
  assert.deepEqual(automatic.moduleTiming(next,next.modules[0],'2-second'),{short:true,start:'2026-02-16',reminder:'2026-02-27',final:'2026-02-28'});
});

test('start includes all eligible learners, progress and reminder only incomplete, educator only final on its date',()=>{
  const start=preview(options('2-second','start',['2']));
  assert.equal(start.mails.length,2);
  assert.ok(start.mails.every(m=>m.plannedDate==='2026-02-16'&&m.audience==='learner'));
  const progress=preview(options('3-first','progress',['2']));
  assert.deepEqual(progress.mails.map(m=>m.to),['two@example.test']);
  assert.equal(progress.mails[0].plannedDate,'2026-03-01');
  const reminders=preview(options('3-first','reminder',['2','4']));
  assert.deepEqual(reminders.mails.map(m=>m.plannedDate),['2026-03-13','2026-03-14']);
  assert.ok(reminders.mails.every(m=>m.audience==='learner'&&m.to==='two@example.test'));
  assert.deepEqual(reminders.summaries.map(row=>[row.eligible,row.complete,row.incomplete,row.unknown]),[[2,1,1,0],[2,1,1,0]]);
  const final=preview(options('3-first','final',['2','4']));
  assert.equal(final.mails.length,1);assert.equal(final.mails[0].rows.length,4);
  assert.equal(final.mails[0].plannedDate,'2026-03-15');assert.equal(final.mails[0].audience,'educator');
  const egd=preview(options('4-second','final',['6']),{'F1_4월':10});
  assert.deepEqual([egd.summaries[0].complete,egd.summaries[0].incomplete,egd.summaries[0].unknown],[1,1,1]);
  const padded={...report,tableData:report.tableData.map(row=>row.map(value=>typeof value==='string'?value.replace(/^F([12])_4월$/,'F$1_04월'):value))};
  const equivalent=automatic.createAutomaticPreview(plan,options('4-second','final',['6']),people,['teacher@example.test'],padded,{'F1_4월':10},'2026-12-18T00:00:00Z');
  assert.deepEqual(equivalent.summaries,egd.summaries);
  assert.match(egd.warnings[0],/개인 미이수 알림 대상에서 제외/);
  const held=preview(options('4-second','reminder',['6']));
  assert.equal(held.summaries[0].unknown,3);assert.equal(held.mails.length,0);
  for (const m of [...start.mails,...progress.mails,...reminders.mails,...final.mails]) assert.ok(m.note.includes(automatic.AUTOMATIC_MAIL_NOTICE));
});

test('administrator receives one combined report per half-month with all centers and explicit unknowns',()=>{
  const request=options('3-first','summary');
  const a=automatic.summarizeEducation(plan,request,people,report,{});
  const other=automatic.buildAutomaticPlan(year,'2.00',sheet,'세브란스');
  const b=automatic.summarizeEducation(other,request,people,report,{});
  const result=automatic.createAdministratorPreview(plan,a.period,['admin@example.test'],[
    {institution:'AMC',summaries:a.summaries},{institution:'세브란스',summaries:b.summaries},
    {institution:'한림대성심',summaries:[],note:'해당 반월 일정 확인 필요'},
  ],'2026-03-01T00:00:00Z');
  assert.equal(result.mails.length,1);
  const mail=result.mails[0];
  assert.equal(mail.plannedDate,'2026-03-15');assert.equal(mail.audience,'administrator');
  assert.deepEqual([...new Set(mail.rows.map(row=>row[0]))],['AMC','세브란스','한림대성심']);
  assert.ok(mail.rows.some(row=>row[1]==='EMT 시험'&&row[4]==='—'));
  assert.ok(mail.note.includes(automatic.AUTOMATIC_MAIL_NOTICE));
});

function loadRoute(imports){const code=ts.transpileModule(fs.readFileSync(new URL('../app/api/admin/automatic-education/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;const exports={};vm.runInNewContext(code,{exports,URL,URLSearchParams,console:{error(){}},require:name=>{assert.ok(Object.hasOwn(imports,name),name);return imports[name];}});return exports;}

test('route authenticates, scopes AMC, aggregates all centers, checks schedule revision and fails closed on report error',async()=>{
  let admin=false,phase='active',fail=false,reportCalls=0,version='1.04',otherVersion='1.01',generation='1',sendCalls=0,listCalls=0;
  const settings=Object.fromEntries(automatic.AUTOMATIC_SCOPES.map(scope=>[scope,{enabled:false,revision:scope}]));
  let lastInput, declineCalls=0, bulkCalls=0;
  const dismissed=new Map();
  const key=(context,mail)=>[context.scope,context.mode,mail.plannedDate,mail.to].join('|');
  const rows=[{병원:'AMC',이메일:'one@example.test',이름:'First',직위:'F1',활성상태:'yes',교육자:'no'},
      {병원:'AMC',이메일:'two@example.test',이름:'Second',직위:'F1',활성상태:'yes',교육자:'no'},
      {병원:'AMC',이메일:'teacher@example.test',이름:'Teacher',직위:'staff',활성상태:'yes',교육자:'yes',메일수신여부:'yes'},
      {병원:'AMC',이메일:'not-receiving@example.test',이름:'Teacher',직위:'staff',활성상태:'yes',교육자:'yes',메일수신여부:'no'},
      {병원:'AMC',이메일:'inactive@example.test',이름:'Inactive',직위:'F1',활성상태:'no',교육자:'no'},
      {병원:'세브란스병원',이메일:'other@example.test',이름:'Other',직위:'F1',활성상태:'yes',교육자:'no'},
      {병원:'세브란스병원',이메일:'other-teacher@example.test',이름:'Other',직위:'staff',활성상태:'yes',교육자:'yes',메일수신여부:'yes'},
      {병원:'한림대평촌성심',이메일:'hanlim@example.test',이름:'Hanlim',직위:'F1',활성상태:'yes',교육자:'no'},
      {병원:'한림대평촌성심',이메일:'hanlim-teacher@example.test',이름:'Hanlim',직위:'staff',활성상태:'yes',교육자:'yes',메일수신여부:'yes'}];
  const route=loadRoute({'next/server':{NextRequest,NextResponse},'@/lib/api-auth':{requireAdmin:async()=>admin?{uid:'admin'}:NextResponse.json({}, {status:403})},
      '@/lib/firebase-admin':{getAdminDb:()=>({}),getAdminStorage:()=>({bucket:()=>({})})},'@/lib/auth-server':{readAdministratorDirectory:async()=>[{email:'admin@example.test'}]},
      '@/lib/education-schedule-storage':{EducationScheduleReadError:class extends Error{},
        listEducationScheduleCatalog:async()=>{listCalls++;return [['AMC',version],['세브란스',otherVersion],['한림대성심병원','1.04']].map(([institution,version])=>({schedule:{year,institution,version},path:institution+'-'+version,generation}));},
        readEducationScheduleSheets:async()=>[sheet]},
      '@/app/api/instructor/generate-report/route':{POST:async request=>{reportCalls++;lastInput=await request.json();assert.equal(lastInput.includeRecipientEmails,true);return NextResponse.json(report,{status:fail?503:200});}},
      '@/lib/training-cycle':{readTrainingCycle:async()=>({cycleId:'initial',phase}),rosterAcademicYear:()=>2026},'@/lib/roster-auth-sync':{readRoster:async()=>({docs:rows.map(row=>({data:()=>row}))})},
      '@/lib/user-roster':rosterUtils,'@/lib/egd-completion-storage':{listPublishedEgdCatalogues:async()=>[]},'@/lib/egd-monthly-targets':{monthlyEgdTargets:async()=>({})},'@/lib/automatic-education':automatic,
      '@/lib/automatic-education-delivery':{readAutomaticSettingsByScope:async()=>settings,readAutomaticSettings:async(_db,scope='AMC')=>settings[scope],
        setAutomaticEnabled:async(_db,value,_actor,scope='AMC')=>{for(const key of scope==='all'?automatic.AUTOMATIC_SCOPES:[scope])settings[key]={...settings[key],enabled:value};return settings;},
        koreanDate:()=> '2026-03-13',
        readCycleDeliveryRecords:async()=>dismissed,
        pendingDeliveryMails:(context,mails,recorded,today)=>mails.filter(mail=>mail.plannedDate<=today&&!recorded.has(key(context,mail))),
        bulkDeclineDigest:(context,revision,date,mails)=>createHash('sha256').update(JSON.stringify([context,revision,date,mails])).digest('hex'),
        declineApprovedMailGroups:async(_db,groups)=>{bulkCalls++;let declined=0;for(const group of groups)for(const mail of group.mails){dismissed.set(key(group.context,mail),'declined');declined++;}return {declined,skipped:0,remaining:0,interrupted:false};},
        declineApprovedMails:async(_db,context,_revision,_actor,delivery)=>{declineCalls++;for(const mail of delivery.mails)dismissed.set(key(context,mail),'declined');return {declined:delivery.mails.length,skipped:0};},
        prepareDelivery:async(_db,context,mails)=>({enabled:settings[context.scope].enabled,date:'2026-03-13',mails,recordedCount:0,uncertainCount:0,settingsRevision:context.scope,approvalDigest:settings[context.scope].enabled?'a'.repeat(64):''}),
        createAutomaticMailer:()=>({send:async()=>{},close:()=>{}}),deliverApprovedMails:async()=>{sendCalls++;return {sent:1,skipped:0,uncertain:0};}}});
  const req=(body)=>new NextRequest('http://localhost/api/admin/automatic-education',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  const payload={...options('3-first','reminder',['2']),year,version,scheduleRevision:''};
  assert.equal((await route.POST(req(payload))).status,403);assert.equal(reportCalls,0);admin=true;
  payload.scheduleRevision=(await (await route.GET(req())).json()).scheduleRevision;
  assert.equal((await route.POST(req({...payload,version:'1.03'}))).status,409);assert.equal((await route.POST(req({...payload,year:'2025'}))).status,409);assert.equal(reportCalls,0);
  phase='awaiting_roster';assert.equal((await route.POST(req(payload))).status,409);phase='active';
  const response=await route.POST(req(payload));assert.equal(response.status,200);const data=await response.json();assert.equal(reportCalls,1);
  assert.deepEqual(lastInput.hospitals,['AMC']);assert.deepEqual(lastInput.positions,['F1']);assert.deepEqual(lastInput.categories,['Simulator Basic Course']);
  assert.deepEqual(data.mails.map(mail=>mail.to),['two@example.test']);
  const final=await (await route.POST(req({...payload,mode:'final'}))).json();assert.deepEqual(final.mails.map(mail=>mail.to),['teacher@example.test']);
  const beforeSummary=listCalls;const summary=await route.POST(req({...payload,mode:'summary',moduleIds:[]}));assert.equal(summary.status,200);assert.equal(listCalls-beforeSummary,2);
  assert.deepEqual(lastInput.hospitals,['AMC','세브란스병원','한림대평촌성심']);
  const combined=await summary.json();assert.deepEqual(combined.mails.map(mail=>mail.to),['admin@example.test']);
  assert.deepEqual([...new Set(combined.mails[0].rows.map(row=>row[0]))],['AMC','세브란스','한림대성심병원']);
  generation='2';assert.equal((await route.POST(req(payload))).status,409);
  payload.scheduleRevision=(await (await route.GET(req())).json()).scheduleRevision;
  otherVersion='1.02';assert.equal((await route.POST(req(payload))).status,409);
  payload.scheduleRevision=(await (await route.GET(req())).json()).scheduleRevision;
  assert.equal((await route.POST(req({...payload,action:'send',approvalDigest:'a'.repeat(64)}))).status,409);
  assert.equal(sendCalls,0);
  const patch=(value,scope='AMC')=>new NextRequest('http://localhost/api/admin/automatic-education',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:value,scope})});
  assert.equal((await route.PATCH(patch(true))).status,200);
  const confirmed=await (await route.POST(req(payload))).json();assert.equal(confirmed.delivery.enabled,true);assert.equal(sendCalls,0);
  assert.equal((await route.POST(req({...payload,action:'send',approvalDigest:'b'.repeat(64)}))).status,409);
  assert.equal(sendCalls,0);
  assert.equal((await route.POST(req({...payload,action:'send',approvalDigest:confirmed.delivery.approvalDigest}))).status,200);
  assert.equal(sendCalls,1);
  await route.PATCH(patch(false));
  assert.equal((await route.POST(req({...payload,action:'send',approvalDigest:confirmed.delivery.approvalDigest}))).status,409);
  assert.equal(sendCalls,1);
  fail=true;assert.equal((await route.POST(req(payload))).status,503);fail=false;
  for(const [scope,hospital,learner,teacher] of [['세브란스','세브란스병원','other@example.test','other-teacher@example.test'],['한림대성심병원','한림대평촌성심','hanlim@example.test','hanlim-teacher@example.test']]){
    const loaded=await (await route.GET(new NextRequest('http://localhost/api/admin/automatic-education?'+new URLSearchParams({scope})))).json();
    const body={...payload,scope,version:loaded.plan.version,scheduleRevision:loaded.scheduleRevision};
    assert.equal(loaded.plan.institution,scope);
    const before=await (await route.POST(req(body))).json();
    assert.equal(before.delivery.enabled,false);assert.deepEqual(before.mails.map(m=>m.to),[learner]);
    assert.deepEqual(lastInput.hospitals,[hospital]);
    const educator=await (await route.POST(req({...body,mode:'final'}))).json();assert.deepEqual(educator.mails.map(m=>m.to),[teacher]);
    assert.equal((await route.POST(req({...body,mode:'summary',moduleIds:[]}))).status,400);
    await route.PATCH(patch(true,scope));
    const approved=await (await route.POST(req(body))).json();assert.ok(approved.delivery.approvalDigest);
    assert.equal((await route.POST(req({...body,action:'send',approvalDigest:approved.delivery.approvalDigest}))).status,200);
    assert.equal(settings.AMC.enabled,false);
    await route.PATCH(patch(false,scope));
    assert.equal((await route.POST(req({...body,action:'send',approvalDigest:approved.delivery.approvalDigest}))).status,409);
  }
  assert.equal(sendCalls,3);
  await route.PATCH(patch(true,'all'));
  const beforeStatus=listCalls;const status=await (await route.GET(new NextRequest('http://localhost/api/admin/automatic-education?statusOnly=1'))).json();assert.equal(listCalls-beforeStatus,1);
  assert.deepEqual(status.dueModes.map(item=>item.scope),['AMC','세브란스','한림대성심병원']);
  const pendingReq=new NextRequest('http://localhost/api/admin/automatic-education?pendingOnly=1');
  const initialReports=reportCalls;
  const pending=await (await route.GET(pendingReq)).json();
  assert.equal(reportCalls-initialReports,1);
  assert.ok(automatic.AUTOMATIC_SCOPES.every(scope=>pending.groups.some(group=>group.scope===scope)));
  assert.ok(pending.groups.some(group=>group.dates.includes('2026-02-16')));
  assert.ok(pending.groups.some(group=>group.dates.includes('2026-03-13')));
  assert.ok(pending.groups.every(group=>group.dates.every(date=>date<='2026-03-13')&&group.count>0));
  const older=pending.groups.find(group=>group.scope==='AMC'&&group.mode==='start'&&group.periodId==='2-second');
  const declineBody={...payload,scope:'AMC',periodId:older.periodId,mode:older.mode,moduleIds:older.moduleIds,action:'decline',approvalDigest:'a'.repeat(64)};
  assert.equal((await route.POST(req(declineBody))).status,200);
  assert.equal(declineCalls,1);assert.equal(sendCalls,3);
  const afterDecline=await (await route.GET(pendingReq)).json();
  assert.ok(!afterDecline.groups.some(group=>group.scope==='AMC'&&group.mode==='start'&&group.periodId==='2-second'));
  assert.ok(afterDecline.groups.some(group=>group.scope==='세브란스'&&group.mode==='start'&&group.periodId==='2-second'));
  const chosen=afterDecline.groups.slice(0,2);
  const bulk={action:'bulk-decline',approvalDigests:chosen.map(group=>group.approvalDigest)};
  const chosenCount=chosen.reduce((sum,group)=>sum+group.count,0);
  admin=false;assert.equal((await route.POST(req(bulk))).status,403);admin=true;
  assert.equal((await route.POST(req({...bulk,approvalDigests:[]}))).status,400);
  assert.equal((await route.POST(req({...bulk,approvalDigests:[bulk.approvalDigests[0],bulk.approvalDigests[0]]}))).status,400);
  assert.equal((await route.POST(req({...bulk,approvalDigests:[bulk.approvalDigests[0],'f'.repeat(64)]}))).status,409);
  assert.equal(bulkCalls,0);
  const beforeBulkReports=reportCalls;
  const bulkResponse=await route.POST(req(bulk));
  assert.equal(bulkResponse.status,200);
  assert.equal((await bulkResponse.json()).result.declined,chosenCount);
  assert.equal(reportCalls-beforeBulkReports,1);
  assert.equal(bulkCalls,1);assert.equal(sendCalls,3);
  assert.equal((await route.POST(req(bulk))).status,409);
  assert.equal(bulkCalls,1);
  const remaining=await (await route.GET(pendingReq)).json();
  assert.equal(remaining.groups.length,afterDecline.groups.length-2);
  assert.ok(remaining.groups.every(group=>!bulk.approvalDigests.includes(group.approvalDigest)));
  fail=true;assert.equal((await route.GET(pendingReq)).status,503);
  assert.equal((await route.POST(req({action:'bulk-decline',approvalDigests:remaining.groups.map(group=>group.approvalDigest)}))).status,503);
  assert.equal(bulkCalls,1);fail=false;
  generation='3';
  assert.equal((await route.POST(req({action:'bulk-decline',approvalDigests:remaining.groups.map(group=>group.approvalDigest)}))).status,409);
  assert.equal(bulkCalls,1);
  const latest=await (await route.GET(pendingReq)).json();
  const all=await route.POST(req({action:'bulk-decline',approvalDigests:latest.groups.map(group=>group.approvalDigest)}));
  assert.equal(all.status,200);assert.equal(bulkCalls,2);assert.equal(sendCalls,3);
  assert.deepEqual((await (await route.GET(pendingReq)).json()).groups,[]);
  await route.PATCH(patch(false,'all'));
  const disabled=await (await route.GET(pendingReq)).json();
  assert.deepEqual(disabled.groups,[]);
  assert.ok(Object.values(settings).every(item=>!item.enabled));

});


test('Severance orientation and hemostasis continuation use actual report rows; unrelated blank target remains unassigned',()=>{
  const values=[['실무','감독','대상','모듈','3월전','3월후'],
    ['','','F1','신임 전임의 orientation 및 EMT시뮬레이터 교육','x','x'],
    ['','','F1','EGD Hemostasis 강의 및 실습: Hemoclip','x','x'],
    ['','','','EGD Hemostasis 강의 및 실습: Injecction','x','x'],
    ['','','','EGD Hemostasis 강의 및 실습: EVL','x','x'],
    ['','','','EGD Hemostasis 강의 및 실습: APC','x','x']];
  const center=automatic.buildAutomaticPlan(year,'1.02',{...sheet,rows:values.map((row,index)=>({number:index+1,height:20,cells:row.map((text,column)=>({text,column}))}))},'세브란스');
  assert.deepEqual(center.modules[0].mapping.titles,['Sim','EMT']);
  assert.equal(center.modules[2].target,'F1');assert.equal(center.modules[3].mapping.titles[0],'EVL');
  assert.equal(center.modules[4].mapping,undefined);
});


test('elapsed schedule enumerates old and current dates, while excluding future events and other scope types', () => {
  const groups=automatic.elapsedEducationModes(plan,'2026-03-13','AMC');
  assert.ok(groups.some(group=>group.periodId==='2-second'&&group.mode==='start'&&group.moduleIds.includes('2')));
  assert.ok(groups.some(group=>group.periodId==='3-first'&&group.mode==='reminder'&&group.moduleIds.join(',')==='2'));
  assert.ok(groups.every(group=>group.mode!=='summary'&&group.mode!=='final'));
  const summary=automatic.elapsedEducationModes(plan,'2026-03-13','all-centers');
  assert.deepEqual(summary,[options('2-first','summary'),options('2-second','summary')]);
  assert.deepEqual(automatic.elapsedEducationModes(plan,'2026-01-31','AMC'),[]);
});

test('explicit F2 PBL and simulator aliases use the same report criteria in all three institutions', () => {
  const values = [
    ['실무','감독','대상','모듈','4월전'],
    ['','','F2','PBL F2','x'],
    ['','','F1','Basic orientation','x'],
    ['','','F1','EMT-L','x'],
    ['','','F1','MT','x'],
    ['','','F1','PBL','x'],
  ];
  const input = {...sheet, rows: values.map((row,index)=>({number:index+1,height:20,cells:row.map((text,column)=>({text,column}))}))};
  const learners = [
    {email:'f2-pass@example.test',name:'F2 pass',position:'F2'},
    {email:'f2-missing@example.test',name:'F2 incomplete',position:'F2C'},
    {email:'f1@example.test',name:'F1',position:'F1'},
  ];
  const data = {recipientEmails: learners.map(p=>p.email), tableData:[[],[],[],
    ...Array.from({length:14},(_,i)=>['PBL F2',`PBL_F2_${String(i+1).padStart(2,'0')}`,'yes',i===13?'no':'yes','no']),
    ['Simulator Basic Course','Sim','0%','0%','79%'],
    ['Simulator Basic Course','EMT','no','no','yes'],
    ['Simulator Basic Course','MT','no','no','yes'],
  ]};
  for (const institution of ['AMC','세브란스','한림대성심병원']) {
    const center=automatic.buildAutomaticPlan(year,'1.00',input,institution);
    assert.equal(center.modules[0].mapping.category,'PBL F2');
    assert.equal(center.modules[0].mapping.titles.length,14);
    assert.equal(center.modules[4].mapping,undefined);
    const args=['teacher@example.test'], date='2026-04-15T00:00:00Z';
    const final=automatic.createAutomaticPreview(center,options('4-first','final',['2','3','4','5']),learners,args,data,{},date);
    assert.deepEqual(final.summaries.map(s=>[s.eligible,s.complete,s.incomplete,s.unknown]),[[2,1,1,0],[1,0,1,0],[1,1,0,0],[1,1,0,0]]);
    assert.ok(final.mails[0].rows.some(row=>row[0]==='F2 incomplete'&&row[3]==='미이수'&&row[4].includes('PBL_F2_14')));
    const reminder=automatic.createAutomaticPreview(center,options('4-first','reminder',['2','3','4','5']),learners,args,data,{},date);
    assert.deepEqual(reminder.mails.map(m=>m.to).sort(),['f1@example.test','f2-missing@example.test']);
    const missing={...data,tableData:data.tableData.filter(row=>row[1]!=='PBL_F2_14')};
    const held=automatic.createAutomaticPreview(center,options('4-first','reminder',['2']),learners,args,missing,{},date);
    assert.equal(held.summaries[0].unknown,2); assert.equal(held.mails.length,0);
  }
});

test('EGD variation requires A1 through T1 only; optional videos never trigger incomplete reminders', () => {
  const variationSheet={...sheet,rows:[
    ['실무','감독','대상','모듈','4월전','4월후','5월전'],
    ['','','F1','EGD variation 강의 동영상','x','x',''],
  ].map((values,index)=>({number:index+1,height:20,cells:values.map((text,column)=>({text,column}))}))};
  const variationPlan=automatic.buildAutomaticPlan(year,'1.00',variationSheet);
  const required=Array.from({length:20},(_,i)=>String.fromCharCode(65+i)+'1');
  assert.deepEqual(variationPlan.modules[0].mapping.titles,required);
  const optional=['B2','C2','D2','E2','E3','E4','F2','F3','H2','I2','J2','J3','J4','J5','N2','N3','O2','O3','P2','Q2','Q3','R2','R3','T2'];
  const roster=[
    {email:'complete@example.test',name:'Required complete',position:'F1'},
    {email:'pending@example.test',name:'Required incomplete',position:'F1'},
  ];
  const tableData=[[],[],[],...required.map(code=>['EGD variation',code,'yes',code==='H1'?'35%':'yes']),
    ...optional.map(code=>['EGD variation',code,'0%','0%'])];
  const input={tableData,recipientEmails:roster.map(person=>person.email)};
  assert.equal(tableData.length-3,44);
  for(const center of ['AMC','세브란스','한림대성심병원']){
    const currentPlan=automatic.buildAutomaticPlan(year,'1.00',variationSheet,center);
    const request=options('4-second','reminder',['2']);
    const preview=automatic.createAutomaticPreview(currentPlan,request,roster,['teacher@example.test'],input,{},'2026-04-29T00:00:00Z');
    assert.deepEqual(preview.summaries.map(entry=>[entry.eligible,entry.complete,entry.incomplete,entry.unknown]),[[2,1,1,0]]);
    assert.deepEqual(preview.mails.map(mail=>mail.to),['pending@example.test']);
    assert.match(preview.mails[0].rows[0][2],/19\/20.*H1 35%/);
    for(const code of optional) assert.ok(!preview.mails[0].rows[0][2].includes(code));
    const final=automatic.createAutomaticPreview(currentPlan,options('4-second','final',['2']),roster,['teacher@example.test'],input,{},'2026-04-30T00:00:00Z');
    assert.ok(final.mails[0].rows.some(row=>row[0]==='Required complete'&&row[3]==='이수'&&row[4]==='20/20 이수'));
  }
  const noOptional={...input,tableData:tableData.slice(0,23)};
  const preview=automatic.createAutomaticPreview(variationPlan,options('4-second','reminder',['2']),roster,['teacher@example.test'],noOptional,{},'2026-04-29T00:00:00Z');
  assert.equal(preview.summaries[0].complete,1);
  assert.equal(preview.summaries[0].unknown,0);
});
