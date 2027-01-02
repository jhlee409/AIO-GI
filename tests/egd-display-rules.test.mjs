import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createRequire } from 'node:module';
import * as policy from '../lib/egd-review-policy.ts';
import * as metadata from '../lib/egd-review-metadata.ts';
import * as completion from '../lib/egd-completion.ts';
import * as paths from '../lib/egd-f1-pilot.ts';
import { egdMonthBounds } from '../lib/egd-monthly-targets.ts';
const require=createRequire(import.meta.url);
const {NextRequest,NextResponse}=require('next/server');
function load(name,imports,extra={}) {
    const source=fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
    const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,jsx:ts.JsxEmit.React}}).outputText;
    const exports={};
    vm.runInNewContext(output,{exports,Buffer,console,URL,require:id=>{assert.ok(Object.hasOwn(imports,id),id);return imports[id];},...extra});
    return exports;
}

test('annual learner blanking happens at the KST February end without modifying or resetting the cycle',()=>{
    for(const year of [2027,2028]) {
        const cycle=Object.freeze({rosterYear:year-1,phase:'active',cycleId:'existing-records'});
        const before=JSON.stringify(cycle);
        const cutoff=Date.parse(`${year}-03-01T00:00:00+09:00`);
        const last=policy.egdCalendar(cycle,new Date(cutoff-1));
        const blank=policy.egdCalendar(cycle,new Date(cutoff));
        assert.equal(last.current,14);assert.equal(last.year,year-1);
        assert.equal(blank.opening,'waiting');assert.equal(blank.year,year);assert.equal(blank.active,false);
        for(const level of ['F1','F2']) for(let month=4;month<=14;month++) {
            assert.equal(policy.egdAccess(policy.egdViewerFor(level,false),blank,level,month,year-1),null);
            assert.equal(policy.egdAccess(policy.egdViewerFor(level,false),blank,level,month,year),null);
        }
        for(let month=4;month<=14;month++) {
            assert.equal(policy.egdAccess(policy.egdViewerFor('F2',false),blank,'F1',month,year).mode,'review');
            for(const level of ['F1','F2']) assert.equal(policy.egdAccess(policy.egdViewerFor('',true),blank,level,month,year-1).canComplete,false);
        }
        assert.equal(JSON.stringify(cycle),before);
    }
});

test('monthly server refresh boundaries include leap February and March 31; a stale active cycle cannot write April',()=>{
    for(const [time,next] of [
        ['2026-12-31T23:59:59+09:00','2027-01-01T00:00:00+09:00'],
        ['2028-02-28T23:59:59+09:00','2028-03-01T00:00:00+09:00'],
        ['2027-03-01T00:00:00+09:00','2027-03-31T00:00:00+09:00'],
        ['2027-03-31T00:00:00+09:00','2027-04-01T00:00:00+09:00'],
    ]) assert.equal(policy.egdNextBoundary(new Date(time)),Date.parse(next));
    const waiting=policy.egdCalendar({rosterYear:2026,phase:'active'},new Date('2027-03-31T00:00:00+09:00'));
    assert.equal(waiting.year,2027);assert.equal(waiting.current,4);assert.equal(waiting.active,false);
    assert.equal(policy.egdAccess(policy.egdViewerFor('F1',false),waiting,'F1',4,2027).canComplete,false);
});

function endpoints({when,level='F1',privileged=false,month=4,publishedYear=2027,rosterYear=2027}) {
    const cycle={rosterYear,phase:'active',cycleId:'synthetic'};
    const user={uid:'synthetic',email:'synthetic@example.test',profile:{position:level,isInstructor:privileged}};
    const code=String(month).padStart(2,'0')+'월_sto_01',revision='1:'+code+'.png';
    const counters={signed:0,download:0,annotation:0,save:0};
    const image={name:`EGD_Dx_training/${String(month).padStart(2,'0')}월/${level}/images/${code}.png`,metadata:{generation:'1'},
        getMetadata:async()=>[{metadata:{egd_academic_year:String(publishedYear)}}],
        getSignedUrl:async options=>{counters.signed++;counters.expires=options.expires;return ['/synthetic-photo.png'];}};
    const review=load('lib/egd-review-server.ts',{
        '@/lib/firebase-admin':{getAdminDb:()=>({})},'@/lib/auth-server':{isAdminEmail:async()=>false},
        './training-cycle.ts':{readTrainingCycle:async()=>cycle},'./egd-review-policy.ts':{...policy,egdCalendar:cycle=>policy.egdCalendar(cycle,new Date(when))},
        './egd-review-metadata.ts':metadata,'./egd-monthly-targets.ts':{egdMonthBounds},'./egd-completion-storage.ts':{},
    });
    const bucket={file:name=>({name,exists:async()=>[true],getMetadata:async()=>[{generation:'1',size:'8'}],
        download:async()=>{counters.download++;return[Buffer.from('synthetic')];},save:async()=>{counters.save++;counters.savedName=name;}})};
    class ClockDate extends Date { constructor(...args){super(...(args.length?args:[when]));} static now(){return Date.parse(when);} }
    const common={
        'next/server':{NextResponse},'@/lib/api-auth':{requireUser:async()=>user,requireAdmin:async()=>NextResponse.json({}, {status:403}),withTrainingCycleWrite:async action=>action()},
        '@/lib/firebase-admin':{getAdminStorage:()=>({bucket:()=>bucket}),getAdminDb:()=>({})},
        '@/lib/egd-review-server':review,'@/lib/egd-completion':completion,'@/lib/egd-f1-pilot':paths,
        '@/lib/egd-completion-storage':{findEgdImage:async()=>image,egdImageRevision:()=>revision},
        '@/lib/egd-selected-image':{getEgdImageHash:async()=> 'a'.repeat(64),extractSelectedImageAnnotation:async()=>({annotation:null})},
        '@/lib/egd-rich-document-server':{ egdDocxIndentationOptions: () => ({}),htmlToRichContent:()=>[],safeRasterDataUrl:()=>null},
        '@/lib/egd-answer-marker-server':{prepareAnswerMarkers:async buffer=>({buffer,markers:new Map()})},
        '@/lib/egd-annotation-store':{AnnotationConflict:class extends Error{},loadF1Annotation:async()=>{counters.annotation++;return{record:null};}},
        sharp:()=>{throw Error('No thumbnail needed');},
        mammoth:{extractRawText:async()=>({value:'synthetic text',messages:[]}),convertToHtml:async()=>({value:'<p>synthetic</p>',messages:[]}),images:{imgElement:fn=>fn}},
    };
    const api={image:load('app/api/egd-dx-image-url/route.ts',common,{Date:ClockDate}),
        document:load('app/api/egd-dx-docx-content/route.ts',common,{Date:ClockDate}),
        marker:load('app/api/egd-dx-f1-pilot/route.ts',common,{Date:ClockDate}),
        completion:load('app/api/log/egd-lesion-dx/route.ts',common,{Date:ClockDate})};
    const request=version=>new NextRequest('http://localhost/?'+new URLSearchParams({version,imageName:code,imageRevision:revision,fileNumber:'1'}));
    return {api,counters,request,user,code,revision};
}

test('image, document, marker and completion endpoints all deny own cases during annual waiting with no payload/write',async()=>{
    const f=endpoints({when:'2027-03-15T12:00:00+09:00'});
    for(const key of ['image','document','marker']) assert.equal((await f.api[key].GET(f.request('F1'))).status,403,key);
    assert.equal((await f.api.completion.POST({json:async()=>({level:'F1',imageName:f.code,imageRevision:f.revision,content:'Email: '+f.user.email})})).status,403);
    assert.deepEqual(f.counters,{signed:0,download:0,annotation:0,save:0});
});

test('staff can inspect March future cases through image, document and marker APIs but cannot receive credit',async()=>{
    const f=endpoints({when:'2027-03-15T12:00:00+09:00',month:14,privileged:true,publishedYear:2028});
    for(const key of ['image','document','marker']) assert.equal((await f.api[key].GET(f.request('F1'))).status,200,key);
    assert.equal((await f.api.completion.POST({json:async()=>({level:'F1',imageName:f.code,imageRevision:f.revision,content:'Email: '+f.user.email})})).status,403);
    assert.equal(f.counters.save,0);
});

test('March 31 completion is accepted only for an active new cycle and stored under April report period',async()=>{
    const f=endpoints({when:'2027-03-31T00:00:00+09:00'});
    const response=await f.api.completion.POST({json:async()=>({level:'F1',imageName:f.code,imageRevision:f.revision,content:'Email: '+f.user.email})});
    assert.equal(response.status,200);assert.equal(f.counters.save,1);
    const parsed=completion.readEgdCompletionFile(f.counters.savedName);
    assert.equal(parsed.lesion.period,'F1_4월');assert.equal(parsed.lesion.level,'F1');
});

test('issued image URLs stop at the server monthly boundary and no new URL is issued after annual blanking',async()=>{
    const before=endpoints({when:'2027-02-28T23:59:59+09:00',month:14,rosterYear:2026,publishedYear:2026});
    assert.equal((await before.api.image.GET(before.request('F1'))).status,200);
    assert.equal(before.counters.expires,Date.parse('2027-03-01T00:00:00+09:00'));
    const after=endpoints({when:'2027-03-01T00:00:00+09:00',month:14,rosterYear:2026,publishedYear:2026});
    assert.equal((await after.api.image.GET(after.request('F1'))).status,403);assert.equal(after.counters.signed,0);
});


test('standalone photo routes select the same authenticated course level for F1, F2 and its legacy advanced URL',async()=>{
    for(const [category,expected] of [['advanced-f1','F1'],['advanced-f2','F2'],['advanced','F2']]) {
        const effects=[],requests=[];
        const page=load('app/(public)/courses/[category]/egd-lesion-dx/[imageName]/page.tsx',{
            react:{createElement:()=>null,useState:()=>[null,()=>{}],useEffect:effect=>effects.push(effect)},
            'next/image':()=>null,'next/navigation':{useParams:()=>({category,imageName:'04월_sto_01'}),useRouter:()=>({push:()=>{}})},
            'lucide-react':{X:()=>null},'@/lib/client-authenticated-fetch':{authenticatedFetch:async url=>{requests.push(new URL(url,'http://localhost'));return{ok:true,json:async()=>({url:'/synthetic.png'})};}},
            '@/lib/error-handler':{getErrorDetails:error=>({message:error.message})},
        },{AbortController,window:{setInterval:()=>0,clearInterval(){},clearTimeout(){},addEventListener(){},removeEventListener(){}},document:{visibilityState:'visible',addEventListener(){},removeEventListener(){}}});
        page.default();const cleanup=effects[0]();await Promise.resolve();await Promise.resolve();
        assert.equal(requests.length,1);assert.equal(requests[0].searchParams.get('version'),expected);
        cleanup();
    }
});
