import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';
import * as policy from '../lib/egd-review-policy.ts';
import * as metadata from '../lib/egd-review-metadata.ts';
import { egdMonthBounds, resolveMonthlyTarget, monthlyEgdTargets } from '../lib/egd-monthly-targets.ts';
import { listPublishedEgdCatalogues } from '../lib/egd-completion-storage.ts';

const clock = date => new Date(date + 'T12:00:00+09:00');
const period = (date, state={rosterYear:2026,phase:'active'}) => policy.egdCalendar(state,clock(date));
const f1 = policy.egdViewerFor('F1',false);
const f2 = policy.egdViewerFor('F2D',false);
const teacher = policy.egdViewerFor('staff',true);

test('monthly cutoff uses the Korean timezone and previous months never generate completion', () => {
    const december = policy.egdCalendar({rosterYear:2026,phase:'active'},new Date('2026-12-31T14:59:59Z'));
    const january = policy.egdCalendar({rosterYear:2026,phase:'active'},new Date('2026-12-31T15:00:00Z'));
    assert.equal(december.current,12);
    assert.equal(january.current,13);
    assert.deepEqual(policy.egdAccess(f1,december,'F1',12,2026),{mode:'current',canComplete:true});
    assert.deepEqual(policy.egdAccess(f1,january,'F1',12,2026),{mode:'review',canComplete:false});
    assert.equal(policy.egdAccess(f1,december,'F1',13,2026),null);
    assert.equal(policy.egdAccess(f1,january,'F2',12,2026),null);
    assert.deepEqual(policy.egdAccess(f2,january,'F1',14,2026),{mode:'review',canComplete:false});
    assert.deepEqual(policy.egdAccess(teacher,january,'F1',14,2026),{mode:'review',canComplete:false});
    assert.deepEqual(policy.egdAccess(f2,january,'F1',13,2026),{mode:'review',canComplete:false});
    assert.deepEqual(policy.egdAccess(f2,january,'F1',14,2025),{mode:'review',canComplete:false});
    assert.deepEqual(policy.egdAccess(f2,january,'F2',13,2026),{mode:'current',canComplete:true});
    assert.deepEqual(policy.egdAccess(teacher,january,'F2',13,2026),{mode:'current',canComplete:false});
});

test('March 31 starts April credit; staff inspect all postings and F2 references stay complete', () => {
    const reset = {rosterYear:2027,archivedRosterYear:2026,phase:'active'};
    for (const [timestamp, visible] of [
        ['2027-02-28T12:00:00+09:00',false], ['2027-03-30T23:59:59+09:00',false],
        ['2027-03-31T00:00:00+09:00',true], ['2027-03-31T23:59:59+09:00',true],
        ['2027-04-01T00:00:00+09:00',true],
    ]) {
        const date=policy.egdCalendar(reset,new Date(timestamp));
        assert.equal(date.current,4);
        assert.equal(date.opening,visible?'in-session':'waiting');
        for(const viewer of [f1,f2]) {
            assert.equal(policy.egdAccess(viewer,date,viewer.level,14,2026),null);
            assert.equal(policy.egdAccess(viewer,date,viewer.level,4,2026),null);
            assert.equal(policy.egdAccess(viewer,date,viewer.level,5,2027),null);
            assert.deepEqual(policy.egdAccess(viewer,date,viewer.level,4,2027),visible?{mode:'current',canComplete:true}:null);
        }
        for(const viewer of [f2,teacher]) for(let month=4;month<=14;month++) {
            for(const year of [2026,2027,2028]) assert.deepEqual(policy.egdAccess(viewer,date,'F1',month,year),{mode:'review',canComplete:false});
        }
        assert.deepEqual(policy.egdAccess(teacher,date,'F2',14,2026),{mode:'review',canComplete:false});
        assert.deepEqual(policy.egdAccess(teacher,date,'F2',5,2028),{mode:'review',canComplete:false});
    }
    assert.equal(policy.egdAccess(f1,period('2027-03-31',{...reset,phase:'awaiting_roster'}),'F1',4,2027).canComplete,false);
});

test('a closed monthly target is never changed by later catalogue replacement', () => {
    const bounds = egdMonthBounds(2026,12);
    const open = resolveMonthlyTarget(undefined,{count:11,publishedAt:bounds.start,closed:false},bounds,bounds.end-1);
    assert.deepEqual(open,{count:11,publishedAt:bounds.start,closed:false});
    const frozen = resolveMonthlyTarget(open,{count:17,publishedAt:bounds.end+1,closed:false},bounds,bounds.end+100);
    assert.deepEqual(frozen,{count:11,publishedAt:bounds.start,closed:true});
    assert.deepEqual(resolveMonthlyTarget(frozen,{count:8,publishedAt:bounds.start+1,closed:false},bounds,bounds.end+1000),frozen);
    assert.equal(resolveMonthlyTarget(undefined,{count:17,publishedAt:bounds.end+1,closed:false},bounds,bounds.end+100),undefined);
    assert.equal(egdMonthBounds(2026,14).end,Date.parse('2027-03-01T00:00:00+09:00'));
});

test('mapping metadata decodes original filename and rejects path traversal or absent publication year', () => {
    const original = 'duo_normal-NBI_02_L0.png';
    assert.equal(metadata.originalEgdName({metadata:{egd_original_name_b64:Buffer.from(original).toString('base64')}}),original);
    assert.equal(metadata.originalEgdName({metadata:{egd_original_name_b64:Buffer.from('../secret.png').toString('base64')}}),null);
    assert.equal(metadata.publicationYear({metadata:{egd_academic_year:'2026'}}),2026);
    assert.equal(metadata.publicationYear({timeCreated:'2027-01-20T00:00:00Z'}),2026);
    assert.equal(metadata.publicationYear({}),null);
});

function syntheticCatalogue(date,cycle,position,admin=false,teacher=false,aprilPosted=true) {
    const files = [];
    const add = (year,month,level,code,original) => {
        const prefix = `EGD_Dx_training/${String(month).padStart(2,'0')}월/${level}/`;
        files.push({name:prefix+'images/'+code+'.png',metadata:{generation:'1',metadata:{egd_academic_year:String(year),egd_original_name_b64:Buffer.from(original).toString('base64')}}});
        for(const number of [1,2]) files.push({name:prefix+'instructions/'+code+'_'+number+'.docx'});
    };
    add(2026,12,'F1','12월_duo_01','duo_old_01_L0.png');
    add(2026,13,'F1','13월_sto_01','sto_latest_01_L1.png');
    add(2026,14,'F1','14월_eso_01','eso_review_01_L1.png');
    add(2026,12,'F2','12월_eso_01','eso_previous_01_L2.png');
    add(2026,13,'F2','13월_duo_01','duo_current_01_L3.png');
    add(2026,14,'F2','14월_sto_01','sto_future_01_L3.png');
    if (aprilPosted) {
        add(2027,4,'F1','4월_duo_01','duo_april_01_L0.png');
        add(2027,4,'F2','4월_sto_01','sto_april_01_L2.png');
    }
    add(2027,5,'F1','5월_duo_01','duo_may_01_L0.png');
    add(2027,5,'F2','5월_sto_01','sto_may_01_L2.png');
    const db = {collection:()=>({where:()=>({limit:()=>({get:async()=>({empty:false,docs:[{data:()=>({position,instructor:teacher?'yes':'no'})}]})})})})};
    const imports = {
        '@/lib/firebase-admin':{getAdminDb:()=>db},
        '@/lib/auth-server':{isAdminEmail:async()=>admin},
        './training-cycle.ts':{readTrainingCycle:async()=>cycle},
        './egd-review-policy.ts':{...policy,egdCalendar:state=>policy.egdCalendar(state,clock(date))},
        './egd-review-metadata.ts':metadata,
        './egd-monthly-targets.ts':{monthlyEgdTargets:async()=>({}),egdMonthBounds},
        './egd-completion-storage.ts':{listPublishedEgdCatalogues}
    };
    const source=fs.readFileSync(new URL('../lib/egd-review-server.ts',import.meta.url),'utf8');
    const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const exports={};
    vm.runInNewContext(code,{exports,require:name=>{assert.ok(imports[name],name);return imports[name];}});
    const reads=[];
    const bucket={getFiles:async({prefix})=>{reads.push(prefix);return [files.filter(file=>file.name.startsWith(prefix))];}};
    return {reads,catalogue:level=>exports.reviewCatalogue({uid:'test',email:'test@example.test'},bucket,level),
        check:(level,code,year)=>exports.checkEgdFile({uid:'test',email:'test@example.test'},level,code,{getMetadata:async()=>[{metadata:{egd_academic_year:String(year)}}]})};
}
test('catalogue groups disclose no current diagnosis, use original names for review and enforce direct access', async () => {
    const state={rosterYear:2026,phase:'active',cycleId:'synthetic'};
    const first=syntheticCatalogue('2027-01-10',state,'F1');
    const current=await first.catalogue();
    assert.equal(current.defaultGroup,'F1-13');
    assert.equal(current.groups.length,10);
    assert.equal(current.groups.find(group=>group.id==='F1-4').cases.length,0);
    assert.ok(!current.groups.some(group=>group.month>13));
    assert.equal(current.groups[0].cases[0].originalName,null);
    assert.equal(current.groups[1].cases[0].originalName,'duo_old_01_L0.png');
    assert.equal(await first.check('F1','14월_eso_01',2026),null);
    assert.equal(await first.check('F2','12월_eso_01',2026),null);
    const secondFixture = syntheticCatalogue('2027-01-10',state,'F2');
    const second = await secondFixture.catalogue();
    assert.equal(secondFixture.reads.length,1);
    assert.equal(second.defaultGroup,'F2-13');
    assert.ok(second.groups.some(group=>group.id==='F1-14'&&group.mode==='review'));
    assert.ok(second.groups.some(group=>group.id==='F1-13'&&group.mode==='review'));
    assert.ok(!second.groups.some(group=>group.id==='F2-14'));
    const seniorCurrent = await syntheticCatalogue('2027-01-10',state,'staff',true).catalogue();
    assert.ok(seniorCurrent.groups.some(group=>group.level==='F2'&&group.month===14));
    assert.equal(seniorCurrent.groups.filter(group=>group.level==='F1').length,11);
    const reset={rosterYear:2027,archivedRosterYear:2026,phase:'awaiting_roster',cycleId:'new'};
    const after=await syntheticCatalogue('2027-02-28',reset,'F1').catalogue();
    assert.equal(after.defaultGroup,'');
    assert.equal(after.opening,'waiting');
    assert.deepEqual(Array.from(after.groups,group=>group.id),[]);
    const senior=await syntheticCatalogue('2027-02-28',reset,'staff',false,true).catalogue();
    assert.equal(senior.defaultGroup,'F2-4');
    assert.equal(senior.groups.length,22);
});


test('staff course entry defaults to its current educational month while every month stays selectable', async () => {
    const scenarios = [
        ['2026-12-30',2026,12],
        ['2027-01-01',2026,13],
        ['2027-02-01',2026,14],
        ['2027-03-15',2027,4],
        ['2027-03-31',2027,4],
    ];
    for (const [admin,instructor] of [[true,false],[false,true]]) {
        for (const [date,rosterYear,currentMonth] of scenarios) {
            const fixture=syntheticCatalogue(date,{rosterYear,phase:'active'},'staff',admin,instructor);
            for (const level of ['F1','F2']) {
                const data=await fixture.catalogue(level);
                const message=(admin?'admin':'instructor')+' '+level+' '+date;
                assert.equal(data.defaultGroup,level+'-'+currentMonth,message);
                assert.equal(data.groups[0].id,data.defaultGroup,message+' first option');
                assert.equal(data.canComplete,false,message+' cannot create completion');
                assert.equal(data.canBrowseAll,true);
                for (const visibleLevel of level==='F1'?['F1']:['F2','F1']) {
                    assert.deepEqual(Array.from(data.groups.filter(group=>group.level===visibleLevel),group=>group.month).sort((a,b)=>a-b),
                        [4,5,6,7,8,9,10,11,12,13,14],message+' all months');
                }
            }
        }
    }
});

test('January staff and learner course views render the current code, review names and role-specific month options', async () => {
    const require=createRequire(import.meta.url);
    const source=fs.readFileSync(new URL('../app/(public)/courses/[category]/components/EgdCaseIndex.tsx',import.meta.url),'utf8');
    const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
    const imports={
        'react':React,'react/jsx-runtime':require('react/jsx-runtime'),'next/image':()=>null,
        'lucide-react':require('lucide-react'),'@/lib/client-authenticated-fetch':{},
        '@/lib/egd-review-policy':policy,
    };
    const exports={};
    vm.runInNewContext(output,{exports,require:name=>{assert.ok(imports[name],name);return imports[name];}});
    const render=(Component,props)=>renderToStaticMarkup(React.createElement(Component,props));
    const state={rosterYear:2026,phase:'active',cycleId:'synthetic'};
    const codes={F1:'13월_sto_01',F2:'13월_duo_01'};
    const names={F1:'sto_latest_01_L1.png',F2:'duo_current_01_L3.png'};
    const previousNames={F1:'duo_old_01_L0.png',F2:'eso_previous_01_L2.png'};
    for(const [position,admin,instructor,levels] of [
        ['F1',false,false,['F1']],['F2',false,false,['F2']],
        ['staff',true,false,['F1','F2']],['staff',false,true,['F1','F2']],
    ]) {
        const privileged=admin||instructor;
        const fixture=syntheticCatalogue('2027-01-01',state,position,admin,instructor);
        for(const level of levels) {
            const catalogue=await fixture.catalogue(level);
            const current=catalogue.groups.find(group=>group.id===level+'-13');
            const previous=catalogue.groups.find(group=>group.id===level+'-12');
            assert.equal(catalogue.defaultGroup,current.id);
            assert.equal(catalogue.canComplete,!privileged);
            assert.equal(current.mode,'current');
            assert.equal(current.cases[0].originalName,null);
            assert.equal(policy.egdCaseDisplayName(current,current.cases[0]),codes[level]);
            assert.equal(policy.filterEgdGroupCases(current,names[level]).length,0);
            assert.equal(policy.filterEgdGroupCases(current,'13월').length,1);
            const picker=render(exports.EgdMonthPicker,{catalogue,selected:current.id,disabled:false,onSelect(){}});
            assert.match(picker,/<option value="F[12]-13" selected="">현재 13월<\/option>/);
            assert.equal(picker.includes('value="'+level+'-14"'),privileged);
            const index=group=>render(exports.default,{group,query:'',busy:false,canComplete:catalogue.canComplete,onQuery(){},onOpen(){}});
            const currentHtml=index(current);
            assert.ok(currentHtml.includes(codes[level]));
            assert.ok(currentHtml.includes('증례 코드 검색'));
            assert.ok(!currentHtml.includes(names[level]));
            assert.equal(currentHtml.includes('수료 실적 제외'),privileged);
            assert.ok(index(previous).includes(previousNames[level]));
            assert.ok(index(previous).includes('정식 파일명 검색'));
            assert.equal(!!await fixture.check(level,level==='F1'?'14월_eso_01':'14월_sto_01',2026),privileged);
            if(level==='F2') {
                const reference=catalogue.groups.find(group=>group.id==='F1-13');
                assert.equal(reference.mode,'review');
                assert.ok(index(reference).includes(names.F1));
                assert.match(picker,/<option value="F1-14">F1 14월<\/option>/);
            }
        }
    }
    const reference=await syntheticCatalogue('2027-01-01',state,'F2').catalogue('F1');
    assert.ok(reference.groups.every(group=>group.mode==='review'));
    assert.equal(reference.canComplete,false);
    assert.equal(reference.groups.find(group=>group.id==='F1-13').cases[0].originalName,names.F1);
});

test('staff current-month entry stays empty when unpublished instead of showing a future month', async () => {
    for (const [admin,instructor] of [[true,false],[false,true]]) {
        const fixture=syntheticCatalogue('2027-04-01',{rosterYear:2027,phase:'active'},'staff',admin,instructor,false);
        for (const level of ['F1','F2']) {
            const data=await fixture.catalogue(level);
            assert.equal(data.defaultGroup,level+'-4');
            assert.equal(data.groups.find(group=>group.id===data.defaultGroup).cases.length,0);
            assert.ok(data.groups.find(group=>group.id===level+'-5').cases.length>0);
            assert.equal(data.canComplete,false);
        }
    }
});

test('all four roles follow March opening; staff keep both complete libraries during annual blanking', async () => {
    const cycle={rosterYear:2027,archivedRosterYear:2026,phase:'active',cycleId:'new'};
    for(const [position,admin,teacher,level] of [['F1',false,false,'F1'],['F2D',false,false,'F2'],['staff',true,false,'F2'],['staff',false,true,'F2']]) {
        const privileged=admin||teacher;
        for(const date of ['2027-03-30','2027-03-31','2027-04-01']) {
            const started=date!=='2027-03-30';
            const fixture=syntheticCatalogue(date,cycle,position,admin,teacher);
            const data=await fixture.catalogue();
            assert.equal(data.canComplete,started&&!privileged);
            const own=data.groups.filter(group=>group.level===level);
            assert.equal(own.length,privileged?11:started?1:0);
            if(started) assert.equal(data.defaultGroup,level+'-4');
            if(level==='F1'&&!started) assert.equal(data.defaultGroup,'');
            if(level==='F2') assert.equal(data.groups.filter(group=>group.level==='F1').length,11);
            assert.equal((await fixture.check(level,level==='F1'?'4월_duo_01':'4월_sto_01',2027))?.canComplete??false,started&&!privileged);
            assert.equal(!!await fixture.check(level,'14월_sto_01',2026),privileged);
            assert.equal(!!await fixture.check(level,'5월_sto_01',2027),privileged);
            const missing=await syntheticCatalogue(date,cycle,position,admin,teacher,false).catalogue();
            assert.equal(missing.groups.filter(group=>group.level===level&&group.month===4).flatMap(group=>group.cases).length,0);
        }
    }
});

test('the F1 course and F2 reference view enforce the same authenticated permissions', async () => {
    const state={rosterYear:2026,phase:'active',cycleId:'scope'};
    const normal=syntheticCatalogue('2027-01-10',state,'F1');
    const first=await normal.catalogue('F1');
    assert.equal(first.defaultGroup,'F1-13');assert.equal(first.canComplete,true);
    assert.ok(first.groups.every(group=>group.level==='F1'&&group.month<=13));
    assert.equal(await normal.catalogue('F2'),null);
    for(const [position,admin,teacher] of [['F2D',false,false],['staff',true,false],['staff',false,true]]) {
        const fixture=syntheticCatalogue('2027-01-10',state,position,admin,teacher);
        const f1course=await fixture.catalogue('F1');
        assert.equal(f1course.courseLevel,'F1');assert.equal(f1course.canComplete,false);
        assert.equal(f1course.groups.length,11);
        assert.ok(f1course.groups.every(group=>group.level==='F1'&&group.mode===((admin||teacher)&&group.month===13?'current':'review')));
        assert.equal((await fixture.check('F1','14월_eso_01',2026)).canComplete,false);
        const f2course=await fixture.catalogue('F2');
        assert.equal(f2course.defaultGroup,'F2-13');
        assert.equal(f2course.groups.filter(group=>group.level==='F1').length,11);
        assert.equal(!!await fixture.check('F2','14월_sto_01',2026),admin||teacher);
        assert.equal(f2course.canComplete,!admin&&!teacher);
    }
    const reset={rosterYear:2027,archivedRosterYear:2026,phase:'active',cycleId:'new'};
    for(const date of ['2027-03-30','2027-03-31','2027-04-01']) {
        const fixture=syntheticCatalogue(date,reset,'staff',true);
        const data=await fixture.catalogue('F1');
        assert.equal(data.groups.length,11);assert.equal(data.canComplete,false);
        assert.equal((await fixture.catalogue('F2')).groups.length,22);
    }
});

test('EGD catalogue API forwards explicit authorized course selection and rejects invalid or F1 to F2 selection', async () => {
    const source=fs.readFileSync(new URL('../app/api/egd-dx-images/route.ts',import.meta.url),'utf8');
    const exports={};
    const access={uid:'test',email:'test@example.test'}, fixture=syntheticCatalogue('2027-01-10',{rosterYear:2026,phase:'active'},'F1');
    const calls=[];
    class NextResponse { static json(body,options){return {body,status:options?.status??200};} }
    const imports={
        'next/server':{NextResponse}, '@/lib/api-auth':{requireUser:async()=>access},
        '@/lib/firebase-admin':{getAdminStorage:()=>({bucket:()=>({})})},
        '@/lib/egd-review-server':{reviewCatalogue:async(_user,_bucket,level)=>{calls.push(level);return fixture.catalogue(level);}},
    };
    vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
        {exports,console,require:name=>{assert.ok(imports[name],name);return imports[name];}});
    const get=query=>exports.GET({nextUrl:new URL('http://localhost/?'+query)});
    assert.equal((await get('version=F1')).body.courseLevel,'F1');
    assert.equal((await get('version=F2')).status,403);
    assert.equal((await get('version=invalid')).status,400);
    assert.equal((await get('')).body.courseLevel,'F1');
    assert.deepEqual(calls,['F1','F2',undefined]);
});

test('March 31 creates the April denominator and April 1 reuses it', async () => {
    const cycle={rosterYear:2027,phase:'active',cycleId:'new'};
    const rows=new Map(),db={doc:path=>path,runTransaction:async action=>action({
        get:async path=>({exists:path==='admin_jobs/training_cycle'||rows.has(path),data:()=>path==='admin_jobs/training_cycle'?cycle:rows.get(path)}),set:(path,value)=>rows.set(path,value)})};
    const catalogues=[{level:'F1',cases:[{stem:'4월_duo_01',file:{metadata:{timeCreated:'2027-03-30T01:00:00Z',metadata:{egd_academic_year:'2027'}}}}]}];
    assert.deepEqual(await monthlyEgdTargets(db,cycle,catalogues,{now:()=>clock('2027-03-30').getTime()}),{});
    assert.equal(rows.size,0);
    for(const date of ['2027-03-31','2027-04-01']) {
        assert.deepEqual(await monthlyEgdTargets(db,cycle,catalogues,{now:()=>clock(date).getTime()}),{'F1_4월':1});
        assert.equal(rows.size,1);
    }
    assert.equal(egdMonthBounds(2027,4).start,Date.parse('2027-03-31T00:00:00+09:00'));
});

test('stored monthly target survives late replacement and a new training cycle cannot overwrite it', async () => {
    const cycle = {cycleId:'year-2026',rosterYear:2026,phase:'active',label:'test'};
    let current = cycle;
    let now = Date.parse('2026-12-25T12:00:00+09:00');
    const rows = new Map();
    const db = {doc:path=>path,runTransaction:async action=>action({
      get:async path=>({exists:path==='admin_jobs/training_cycle'||rows.has(path),
        data:()=>path==='admin_jobs/training_cycle'?current:rows.get(path)}),
      set:(path,value)=>rows.set(path,value)
    })};
    const entries = (count,date,year=2026) => [{level:'F1',cases:Array.from({length:count},(_,i)=>({
      stem:'12월_duo_'+String(i+1).padStart(2,'0'),
      file:{metadata:{timeCreated:date,metadata:{egd_academic_year:String(year),egd_batch_count:String(count),egd_sync_job:'fixture-'+(i%2)}}}
    }))}];
    assert.deepEqual(await monthlyEgdTargets(db,cycle,entries(11,'2026-12-01T00:00:00Z'),{onlyCurrent:true,now:()=>now}),{'F1_12월':11});
    now=Date.parse('2027-01-05T12:00:00+09:00');
    assert.deepEqual(await monthlyEgdTargets(db,cycle,entries(17,'2027-01-02T00:00:00Z'),{now:()=>now}),{'F1_12월':11});
    assert.equal(rows.get('admin_jobs/egd_monthly_targets/cycles/year-2026/periods/F1_12').closed,true);
    current={...cycle,cycleId:'year-2027',rosterYear:2027,archivedRosterYear:2026};
    assert.deepEqual(await monthlyEgdTargets(db,cycle,entries(5,'2026-12-31T00:00:00Z'),{now:()=>now}),{});
    assert.equal(rows.get('admin_jobs/egd_monthly_targets/cycles/year-2026/periods/F1_12').count,11);
});

test('direct Firebase client writes to EGD scores and content and reads of future content are blocked in trial rules', () => {
    const rules=fs.readFileSync(new URL('../storage.rules',import.meta.url),'utf8');
    for(const prefix of ['EGD_Dx_training','log_EGD_Lesion_Dx','log','secret']) {
      assert.ok(rules.includes('match /'+prefix+'/{allPaths=**}'));
    }
    assert.ok(!rules.includes('match /{top}/{allPaths=**}'));
    assert.ok(rules.includes('match /{allPaths=**}'));
    assert.ok((rules.match(/allow read, write: if false;/g)||[]).length >= 5);
});

test('review search matches case-insensitive organ and diagnosis substrings in original names only', () => {
    const cases = [
        {code:'12월_sto_01',originalName:'sto_malignancy-adenoca_05_EGC-I-m_L1.png'},
        {code:'12월_duo_02',originalName:'duo_normal-NBI_02_L0.png'},
        {code:'12월_sto_03',originalName:null},
    ];
    assert.deepEqual(policy.filterEgdReviewCases(cases,'STO egc'),[cases[0]]);
    assert.deepEqual(policy.filterEgdReviewCases(cases,'adenoca'),[cases[0]]);
    assert.deepEqual(policy.filterEgdReviewCases(cases,'duo nbi'),[cases[1]]);
    assert.deepEqual(policy.filterEgdReviewCases(cases,'12월'),[]);
    assert.deepEqual(policy.filterEgdReviewCases(cases,''),cases);
});

test('EGD month display uses two digits and 13/14 without alternate labels',()=>{
    assert.deepEqual([4,9,10,13,14].map(policy.egdMonthLabel),['04월','09월','10월','13월','14월']);
});

test('current thumbnail labels and search use only the case code; review uses original filenames', () => {
    const cases = [
        {code:'4월_sto_01', originalName:'sto_malignancy-adenoca_05_EGC-I-m_L1.png'},
        {code:'4월_duo_02', originalName:'duo_normal-NBI_02_L0.png'},
    ];
    for (const level of ['F1', 'F2']) {
        const current = {id:level+'-4', level, month:4, mode:'current', cases};
        const review = {...current, mode:'review'};
        assert.equal(policy.egdCaseDisplayName(current, cases[0]),'04월_sto_01');
        assert.equal(policy.egdCaseDisplayName(review, cases[0]),cases[0].originalName);
        assert.deepEqual(policy.filterEgdGroupCases(current,'04월 sto'),[cases[0]]);
        assert.deepEqual(policy.filterEgdGroupCases(current,'adenoca'),[]);
        assert.deepEqual(policy.filterEgdGroupCases(review,'adenoca'),[cases[0]]);
        assert.deepEqual(policy.filterEgdGroupCases(review,'04월'),[]);
    }
});
