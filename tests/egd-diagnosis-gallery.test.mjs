import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import * as completion from '../lib/egd-completion.ts';
import {createRequire} from 'node:module';
import * as gallery from '../lib/egd-diagnosis-gallery.ts';
import * as policy from '../lib/egd-review-policy.ts';
import * as metadata from '../lib/egd-review-metadata.ts';
import * as storage from '../lib/egd-completion-storage.ts';
const require=createRequire(import.meta.url);
const {NextRequest,NextResponse}=require('next/server');
function moduleAt(name,mocks,extraSource=''){
    const source=fs.readFileSync(new URL('../'+name,import.meta.url),'utf8')+extraSource;
    const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true,jsx:ts.JsxEmit.ReactJSX}});
    const mod={exports:{}};
    vm.runInNewContext(compiled.outputText,{module:mod,exports:mod.exports,URL,URLSearchParams,Buffer,console,
        require(id){assert.ok(Object.hasOwn(mocks,id),'Unexpected dependency: '+id);return mocks[id];}});
    return mod.exports;
}
function published(level,month,year,original='sto_Ulcer_001_antrum_L2.png',number=1,complete=true){
    const stem=String(month).padStart(2,'0')+'월_sto_'+String(number).padStart(2,'0');
    const root=`EGD_Dx_training/${String(month).padStart(2,'0')}월/${level}/`;
    const meta={generation:String(100+number),metadata:{egd_academic_year:String(year),egd_original_name_b64:Buffer.from(original).toString('base64')}};
    return [{name:root+'images/'+stem+'.png',metadata:meta},{name:root+'instructions/'+stem+'_1.docx',metadata:meta},
        ...(complete?[{name:root+'instructions/'+stem+'_2.docx',metadata:meta}]:[])];
}
function catalogue(viewer,period,files){
    let reads=0;
    const context={viewer:Object.freeze({...viewer}),period,cycle:{phase:'active'}};
    const before=JSON.stringify(context);
    const api=moduleAt('lib/egd-diagnosis-gallery-server.ts',{
        './egd-review-server.ts':{egdContext:async()=>context},'./egd-review-policy.ts':policy,
        './egd-review-metadata.ts':metadata,'./egd-completion-storage.ts':storage,'./egd-diagnosis-gallery.ts':gallery,'./egd-completion.ts':completion,
    });
    return {load:async level=>{
        const result=await api.diagnosisGalleryCatalogue({email:'synthetic@example.test'}, {name:'synthetic',getFiles:async()=>{reads++;return [files];}}, level);
        assert.equal(JSON.stringify(context),before,'Authenticated viewer/role was modified');return result;
    },reads:()=>reads};
}
const december=policy.egdCalendar({phase:'active',rosterYear:2026},new Date('2026-12-15T03:00:00Z'));

test('gallery filename projection preserves the manager optional-detail and legacy nc contracts',()=>{
    assert.deepEqual(gallery.galleryCaseFields('sto_Ulcer_001_antrum-posterior_L2.png'),{organ:'sto',diagnosis:'Ulcer',detail:'antrum-posterior',difficulty:'L2'});
    assert.equal(gallery.galleryCaseFields('eso_VARIX_09_L0.PNG').difficulty,'L0');
    assert.equal(gallery.galleryCaseFields('duo_Erosion_012_nc_L1.png').detail,'');
    for(const name of ['../sto_Ulcer_001_L1.png','sto_Ulcer_000_L1.png','bad.png','sto_Ulcer_001_L7.png'])assert.equal(gallery.galleryCaseFields(name).organ,'');
});
test('gallery filters combine organ, diagnosis, detail and multiword Korean or filename searches',()=>{
    const cases=[{id:'a',code:'12월_sto_01',level:'F1',month:12,originalName:'sto_Ulcer_001_antrum-posterior_L2.png',imageRevision:'1:a',...gallery.galleryCaseFields('sto_Ulcer_001_antrum-posterior_L2.png')},
        {id:'b',code:'12월_eso_02',level:'F2',month:12,originalName:'eso_VARIX_002_L1.png',imageRevision:'1:b',...gallery.galleryCaseFields('eso_VARIX_002_L1.png')}];
    assert.equal(gallery.filterGalleryCases(cases,{...gallery.emptyGalleryFilters(),organ:'sto',diagnosis:'Ulcer',detail:'antrum',query:'위 L2 F1'}).length,1);
    assert.equal(gallery.filterGalleryCases(cases,{...gallery.emptyGalleryFilters(),detail:'__none__'})[0].id,'b');
    assert.equal(gallery.filterGalleryCases(cases,{...gallery.emptyGalleryFilters(),query:'not-present'}).length,0);
    assert.equal(gallery.galleryDetailMatches('antrum,posterior','posterior'),true);
    assert.equal(gallery.galleryDetailMatches('antrum','an'),false);
});
test('difficulty sorting retains education order as tie-breaker and unknown grades last without mutating input',()=>{
    const item=(id,level,month,difficulty)=>Object.freeze({id,level,month,difficulty,code:month+'월_sto_01',originalName:id,organ:'',diagnosis:'',detail:'',imageRevision:'1:'+id});
    const cases=Object.freeze([item('unknown','F1',5,''),item('high','F2',4,'L3'),item('low','F1',12,'L0'),item('mid','F1',11,'L2')]);
    assert.deepEqual(gallery.filterGalleryCases(cases,{...gallery.emptyGalleryFilters(),sort:'난이도 내림차순'}).map(x=>x.id),['high','mid','low','unknown']);
    assert.deepEqual(cases.map(x=>x.id),['unknown','high','low','mid']);
});
test('dependent diagnosis/detail choices use only the selected organ and diagnosis',()=>{
    const values=['sto_Ulcer_001_antrum_L2.png','sto_Polyp_002_L1.png','eso_Varix_003_distal_L2.png'].map((name,index)=>({id:String(index),code:String(index),level:'F1',month:12,originalName:name,imageRevision:'1:'+index,...gallery.galleryCaseFields(name)}));
    const choices=gallery.galleryChoices(values,{...gallery.emptyGalleryFilters(),organ:'sto',diagnosis:'Polyp'});
    assert.deepEqual(choices.diagnoses,['Polyp','Ulcer']);assert.deepEqual(choices.details,[]);assert.equal(choices.hasEmptyDetail,true);
});
test('F1 gallery preserves allowed months/year, excludes F2 and incomplete pairs, with one read-only listing',async()=>{
    const files=[...published('F1',11,2026),...published('F1',12,2026),...published('F1',13,2026),...published('F1',10,2025),...published('F2',12,2026),...published('F1',12,2026,'sto_Polyp_002_L1.png',2,false)];
    const source=catalogue(policy.egdViewerFor('F1',false),december,files);const result=await source.load('F1');
    assert.deepEqual(Array.from(result,x=>x.month),[11,12]);assert.equal(source.reads(),1);assert.equal(result[0].diagnosis,'Ulcer');
});
test('F1 gallery cannot request F2 even by changing the course query and makes no Storage call',async()=>{
    const source=catalogue(policy.egdViewerFor('F1',false),december,published('F2',12,2026));
    assert.equal(await source.load('F2'),null);assert.equal(source.reads(),0);
});
test('F2 references keep all permitted F1 postings while own future months remain hidden',async()=>{
    const files=[...published('F2',12,2026),...published('F2',13,2026),...published('F1',14,2026),...published('F1',4,2025)];
    const source=catalogue(policy.egdViewerFor('F2',false),december,files);const result=await source.load('F2');
    assert.equal(result.length,3);assert.equal(result.some(x=>x.level==='F2'&&x.month===13),false);assert.equal(source.reads(),1);
});
test('F2 F1-course gallery keeps the complete reference access without replacing the authenticated viewer',async()=>{
    const source=catalogue(policy.egdViewerFor('F2',false),december,[...published('F1',12,2026),...published('F1',13,2026),...published('F1',11,2025)]);
    const result=await source.load('F1');assert.deepEqual(Array.from(result,x=>x.month),[11,12,13]);
});
test('gallery follows March opening/reset boundaries without recording monthly targets or completion',async()=>{
    const files=[...published('F1',4,2027),...published('F1',14,2026)];
    for(const [date,count] of [['2027-03-30T14:59:59Z',0],['2027-03-30T15:00:00Z',1]]){
        const period=policy.egdCalendar({phase:'active',rosterYear:2027},new Date(date));
        const source=catalogue(policy.egdViewerFor('F1',false),period,files);assert.equal((await source.load('F1')).length,count);
    }
});
test('January rollover conceals current diagnosis in all course galleries and preserves independent F1 reviews',async()=>{
    const files=[];
    for(const level of ['F1','F2']) {
        files.push(...published(level,12,2026,'sto_Previous_001_reviewsite_L1.png'));
        files.push(...published(level,13,2026,'sto_CurrentSecret_001_secretsite_L3.png'));
        files.push(...published(level,14,2026,'sto_Future_001_futuresite_L2.png'));
    }
    const cycle={phase:'active',rosterYear:2026};
    const jan=policy.egdCalendar(cycle,new Date('2026-12-31T15:00:00Z'));
    for(const [viewer,course] of [
        [policy.egdViewerFor('F1',false),'F1'],[policy.egdViewerFor('F2',false),'F2'],
        [policy.egdViewerFor('',true),'F1'],[policy.egdViewerFor('',true),'F2'],
    ]) {
        const result=await catalogue(viewer,jan,files).load(course);
        const own=result.filter(entry=>entry.level===course);
        const current=own.find(entry=>entry.month===13), previous=own.find(entry=>entry.month===12);
        assert.equal(current.mode,'current');
        assert.equal(current.originalName,'13월_sto_01');
        assert.equal(current.organ,'sto');
        assert.equal(current.diagnosis,'');assert.equal(current.detail,'');assert.equal(current.difficulty,'');
        assert.doesNotMatch(JSON.stringify(current),/CurrentSecret|secretsite|L3/);
        assert.equal(previous.mode,'review');assert.equal(previous.originalName,'sto_Previous_001_reviewsite_L1.png');
        assert.equal(own.some(entry=>entry.month===14),viewer.privileged);
        if(viewer.privileged) assert.equal(own.find(entry=>entry.month===14).originalName,'sto_Future_001_futuresite_L2.png');
        const filters=gallery.emptyGalleryFilters();
        assert.ok(gallery.filterGalleryCases(own,{...filters,query:'13월 sto'}).includes(current));
        assert.equal(gallery.filterGalleryCases(own,{...filters,query:'CurrentSecret'}).length,0);
        assert.equal(gallery.filterGalleryCases(own,{...filters,query:'secretsite'}).length,0);
        assert.equal(gallery.filterGalleryCases(own,{...filters,diagnosis:'CurrentSecret'}).length,0);
        assert.equal(gallery.filterGalleryCases(own,{...filters,detail:'__none__'}).length,0);
        const choices=gallery.galleryChoices(own,filters);
        assert.ok(!choices.diagnoses.includes('CurrentSecret'));assert.ok(!choices.details.includes('secretsite'));
        assert.equal(choices.hasEmptyDetail,false);
        if(course==='F2') {
            const reference=result.find(entry=>entry.level==='F1'&&entry.month===13);
            assert.equal(reference.mode,'review');assert.equal(reference.diagnosis,'CurrentSecret');
            assert.ok(result.some(entry=>entry.level==='F1'&&entry.month===14));
        }
    }
    const reference=await catalogue(policy.egdViewerFor('F2',false),jan,files).load('F1');
    assert.ok(reference.every(entry=>entry.mode==='review'&&entry.diagnosis));
    const f1=policy.egdViewerFor('F1',false);
    const before=await catalogue(f1,policy.egdCalendar(cycle,new Date('2026-12-31T14:59:59Z')),files).load('F1');
    assert.equal(before[0].originalName,'12월_sto_01');
    const feb=await catalogue(f1,policy.egdCalendar(cycle,new Date('2027-01-31T15:00:00Z')),files).load('F1');
    assert.equal(feb.find(entry=>entry.month===13).originalName,'sto_CurrentSecret_001_secretsite_L3.png');
    assert.equal(feb.find(entry=>entry.month===14).originalName,'14월_sto_01');
});

test('actual gallery and compare cards use current code, suppress automatic answer preview, and use code for enlargement/detail headings',async()=>{
    const files=[...published('F1',12,2026,'sto_Previous_001_reviewsite_L1.png'),...published('F1',13,2026,'sto_CurrentSecret_001_secretsite_L3.png')];
    const jan=policy.egdCalendar({phase:'active',rosterYear:2026},new Date('2027-01-01T00:00:00+09:00'));
    const cases=await catalogue(policy.egdViewerFor('F1',false),jan,files).load('F1');
    const current=cases.find(entry=>entry.mode==='current'), previous=cases.find(entry=>entry.mode==='review');
    const ui=moduleAt('app/(public)/courses/[category]/components/EgdDiagnosisGallery.tsx',{
        'react':React,'react/jsx-runtime':require('react/jsx-runtime'),'react-dom':require('react-dom'),
        'next/image':()=>null,'lucide-react':require('lucide-react'),'@/lib/client-authenticated-fetch':{},
        '@/lib/egd-diagnosis-gallery':gallery,'./EgdSelectedImageViewer':()=>null,'./EgdRichDocument':()=>null,
    },'\nexport { GalleryStrip, GalleryDetail, PhotoPreview };');
    const render=(Component,props)=>renderToStaticMarkup(React.createElement(Component,props));
    const strip=(entries,answers,label)=>render(ui.GalleryStrip,{cases:entries,label,answers,scale:100,epoch:0,onOpen(){},onZoom(){}});
    for(const [label,answers] of [['위쪽',true],['위쪽',false],['아래쪽',false]]){
        const currentHtml=strip([current],answers,label);
        assert.match(currentHtml,/13월_sto_01/);
        assert.doesNotMatch(currentHtml,/CurrentSecret|secretsite|답변 미리보기/);
        const mixedHtml=strip(cases,answers,label);
        assert.match(mixedHtml,/sto_Previous_001_reviewsite_L1.png/);
        assert.equal(mixedHtml.includes('aria-label="답변 미리보기"'),answers);
    }
    for(const entry of [current,previous]){
        const detail=render(ui.GalleryDetail,{entry,imageShare:50,onImageShare(){},onClose(){}});
        const preview=render(ui.PhotoPreview,{entry,scale:100,onClose(){}});
        assert.ok(detail.includes(entry.originalName));assert.ok(preview.includes(entry.originalName));
        assert.doesNotMatch(detail+preview,/CurrentSecret|secretsite/);
    }
});

test('gallery route authenticates first, rejects invalid levels, and exports GET only',async()=>{
    let authenticated=false,reads=0;
    const route=moduleAt('app/api/egd-diagnosis-gallery/route.ts',{
        '@/lib/egd-review-policy':policy,
        'next/server':{NextResponse},'@/lib/api-auth':{requireUser:async()=>authenticated?{email:'synthetic@example.test'}:NextResponse.json({error:'login'},{status:401})},
        '@/lib/firebase-admin':{getAdminStorage:()=>{reads++;return{bucket:()=>({})};}},
        '@/lib/egd-diagnosis-gallery-server':{diagnosisGalleryCatalogue:async()=>[]},
    });
    assert.deepEqual(Object.keys(route),['GET']);
    assert.equal((await route.GET(new NextRequest('http://localhost/api/egd-diagnosis-gallery?version=F2'))).status,401);assert.equal(reads,0);
    authenticated=true;assert.equal((await route.GET(new NextRequest('http://localhost/api/egd-diagnosis-gallery?version=F3'))).status,400);assert.equal(reads,0);
    const response=await route.GET(new NextRequest('http://localhost/api/egd-diagnosis-gallery?version=F1'));
    assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.equal(reads,1);
});
test('stale gallery image generation is rejected before thumbnail download or URL issuance',async()=>{
    const file={name:'EGD_Dx_training/12월/F1/images/12월_sto_01.png',metadata:{generation:'22'}};
    const route=moduleAt('app/api/egd-dx-image-url/route.ts',{
        'next/server':{NextResponse},'@/lib/api-auth':{requireUser:async()=>({email:'synthetic@example.test'})},
        '@/lib/firebase-admin':{getAdminStorage:()=>({bucket:()=>({})})},sharp:()=>{throw Error('Must not decode stale image')},
        '@/lib/egd-review-server':{checkEgdFile:async()=>({mode:'review',canComplete:false})},
        '@/lib/egd-completion':{parseEgdCaseId:()=>({})},'@/lib/egd-completion-storage':{findEgdImage:async()=>file,egdImageRevision:storage.egdImageRevision},
        '@/lib/egd-selected-image':{getEgdImageHash:()=>{throw Error('Must not stream stale image')}},
    });
    const query=new URLSearchParams({version:'F1',imageName:'12월_sto_01',expectedRevision:'21:12월_sto_01.png',thumbnail:'1'});
    const response=await route.GET(new NextRequest('http://localhost/api/egd-dx-image-url?'+query));assert.equal(response.status,409);
});
test('stale gallery document image generation is rejected before DOCX or annotation reads',async()=>{
    const route=moduleAt('app/api/egd-dx-docx-content/route.ts',{
        'next/server':{NextResponse},'@/lib/api-auth':{requireUser:async()=>({email:'synthetic@example.test'})},
        '@/lib/firebase-admin':{getAdminStorage:()=>({bucket:()=>({file:()=>{throw Error('Must not open stale document')}})})},
        '@/lib/egd-rich-document-server':{},'@/lib/egd-selected-image':{},'@/lib/egd-answer-marker-server':{},mammoth:{},
        '@/lib/egd-completion-storage':{findEgdImage:async()=>({name:'12월_sto_01.png',metadata:{generation:'22'}}),egdImageRevision:storage.egdImageRevision},
        '@/lib/egd-review-server':{checkEgdFile:async()=>({mode:'review',canComplete:false})},'@/lib/egd-f1-pilot':{},
    });
    const query=new URLSearchParams({version:'F1',imageName:'12월_sto_01',fileNumber:'2',expectedRevision:'21:12월_sto_01.png'});
    assert.equal((await route.GET(new NextRequest('http://localhost/api/egd-dx-docx-content?'+query))).status,409);
});
