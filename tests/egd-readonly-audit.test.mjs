import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as policy from '../lib/egd-review-policy.ts';
import * as metadata from '../lib/egd-review-metadata.ts';
import { courseConfig } from '../app/(public)/courses/[category]/config/courseConfig.ts';
function load(name,imports,extra={}) {
 const source=fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
 const exports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,console,URL,URLSearchParams,Request,Response,Headers,...extra,require:id=>{assert.ok(Object.hasOwn(imports,id),id);return imports[id];}});return exports;
}
function client(search) {
 const calls=[],authCalls=[];
 const api=load('lib/client-authenticated-fetch.ts',{'@/lib/firebase-client':{auth:{authStateReady:async()=>authCalls.push('ready'),currentUser:{getIdToken:async()=>{authCalls.push('token');return 'synthetic-id-token';}}}}},
 {window:{location:{search,origin:'http://localhost'}},fetch:async(input,init)=>{calls.push({input,init});return new Response('{}');}});
 return {api,calls,authCalls};
}
test('read-only audit blocks every write method before authentication or network, including Request objects',async()=>{
 const f=client('?readOnly=1');
 for(const method of ['POST','PUT','PATCH','DELETE'])assert.equal((await f.api.authenticatedFetch('/api/log/create',{method})).status,403);
 assert.equal((await f.api.authenticatedFetch(new Request('http://localhost/api/log/create',{method:'POST'}))).status,403);
 assert.equal(f.calls.length,0);assert.equal(f.authCalls.length,0);
});
test('read-only audit preserves authenticated GETs and ordinary development still sends writes normally',async()=>{
 const read=client('?readOnly=1');assert.equal((await read.api.authenticatedFetch('/api/egd-dx-images?readOnly=1')).status,200);assert.equal(read.calls.length,1);
 assert.equal(read.calls[0].init.headers.get('Authorization'),'Bearer synthetic-id-token');
 for(const search of ['', '?readOnly=0']){const normal=client(search);await normal.api.authenticatedFetch('/api/log/create',{method:'POST',body:'{}'});assert.equal(normal.calls.length,1);assert.equal(normal.calls[0].init.method,'POST');}
});
test('read-only catalogue preserves real viewer restrictions but never registers monthly targets',async()=>{
 let writes=0;
 const cycle={rosterYear:2026,phase:'active',cycleId:'synthetic'};
 const api=load('lib/egd-review-server.ts',{
 '@/lib/firebase-admin':{getAdminDb:()=>({})},'@/lib/auth-server':{isAdminEmail:async()=>false},
 './training-cycle.ts':{readTrainingCycle:async()=>cycle},'./egd-review-policy.ts':{...policy,egdCalendar:state=>policy.egdCalendar(state,new Date('2026-12-30T00:00:00+09:00'))},
 './egd-review-metadata.ts':metadata,'./egd-monthly-targets.ts':{monthlyEgdTargets:async()=>{writes++;return{};}},
 './egd-completion-storage.ts':{listPublishedEgdCatalogues:async()=>[{level:'F1',cases:[]}]},
 });
 const user={email:'synthetic@example.test',profile:{position:'F1',isInstructor:false}};
 const inspect=await api.reviewCatalogue(user,{},'F1',{readOnly:true});assert.equal(inspect.canComplete,false);assert.equal(writes,0);
 assert.equal(await api.reviewCatalogue(user,{},'F2',{readOnly:true}),null);assert.equal(writes,0);
 const normal=await api.reviewCatalogue(user,{},'F1');assert.equal(normal.canComplete,true);assert.equal(writes,1);
 assert.deepEqual(Array.from(inspect.groups,x=>x.id),Array.from(normal.groups,x=>x.id));
});
test('catalogue API forwards only explicit readOnly=1 while retaining normal authentication',async()=>{
 let mode;
 const route=load('app/api/egd-dx-images/route.ts',{
 'next/server':{NextResponse:class {static json(body,opts){return{body,status:opts?.status??200};}}},
 '@/lib/api-auth':{requireUser:async()=>({email:'synthetic@example.test'})},'@/lib/firebase-admin':{getAdminStorage:()=>({bucket:()=>({})})},
 '@/lib/egd-review-server':{reviewCatalogue:async(_user,_bucket,_level,options)=>{mode=options.readOnly;return{groups:[],defaultGroup:''};}},
 });
 for(const [query,expected]of[['readOnly=1',true],['readOnly=0',false],['',false]]){assert.equal((await route.GET({nextUrl:new URL('http://localhost/?'+query)})).status,200);assert.equal(mode,expected);}
});


test('inspection allows only the existing same-origin identity verification POST, with no cross-origin exception',async()=>{
 const f=client('?readOnly=1');assert.equal((await f.api.authenticatedFetch('/api/user/verify',{method:'POST',body:'{}'})).status,200);
 assert.equal((await f.api.authenticatedFetch('https://example.invalid/api/user/verify',{method:'POST'})).status,403);
 assert.equal(f.calls.length,1);
});
test('tracked learning transport is blocked before storing attempts or sending any requests',async()=>{
 let calls=0;
 const api=load('lib/learning-session.ts',{'./report-watch-time.ts':{hasMetVideoWatchThreshold:()=>{throw Error('No record inspection');}}}, {window:{location:{search:'?readOnly=1'}},fetch:async()=>{calls++;throw Error('Must not send');}});
 assert.equal((await api.trackedLearningFetch('/api/log/egd-lesion-dx',{method:'POST',body:'{}'})).status,403);assert.equal(calls,0);
});
test('public course unload and visibility handlers cannot send watch-time writes during inspection',async()=>{
 const effects=[],events=new Map();let writes=0;
 const win={location:{search:'?readOnly=1'},addEventListener:(name,fn)=>events.set('w:'+name,fn),removeEventListener(){}};
 const document={visibilityState:'hidden',addEventListener:(name,fn)=>events.set('d:'+name,fn),removeEventListener(){}};
 const response=()=>Promise.resolve(new Response('{}',{headers:{'Content-Type':'application/json'}}));
 const page=load('app/(public)/layout.tsx',{
  react:{useEffect:fn=>effects.push(fn),useState:value=>[value,()=>{}]},'react/jsx-runtime':{jsx:()=>null,jsxs:()=>null},
  'next/link':{default:()=>null},'next/navigation':{useRouter:()=>({push(){}})},'lucide-react':{},
  '@/components/AuthProvider':{useAuth:()=>({user:{email:'synthetic@example.test'},role:'user',loading:false})},
  '@/lib/client-authenticated-fetch':{authenticatedFetch:response,getCachedIdToken:()=>null},'@/lib/client-user-info':{fetchSharedUserInfo:response},
 },{window:win,document,navigator:{sendBeacon:()=>{writes++;return true;}},fetch:()=>{writes++;return response();}});
 page.default({children:null});for(const effect of effects)effect();
 events.get('w:beforeunload')();events.get('w:pagehide')({persisted:false});events.get('d:visibilitychange')();
 await Promise.resolve();assert.equal(writes,0);
});


test('read-only sign-in opens an existing F1/F2 course menu without creating a session or saving email settings',async()=>{
 for(const course of ['F1','F2']) {
  const values=['fixture@example.test','synthetic-password','',false,true],requests=[];let index=0,submit,target;
  const jsx=(type,props)=>{if(type==='form')submit=props.onSubmit;return null;};
  const page=load('app/login/page.tsx',{
   react:{useState:()=>[values[index++],()=>{}],useEffect(){}},'react/jsx-runtime':{jsx,jsxs:jsx},'react-dom':{preload(){}},
   'next/navigation':{useRouter:()=>({push:url=>target=url})},'lucide-react':{},
   'firebase/auth':{signInWithEmailAndPassword:async()=>{},signOut:async()=>{}},'@/lib/firebase-client':{auth:{}},
   '@/lib/client-authenticated-fetch':{authenticatedFetch:async url=>{requests.push(url);assert.equal(url,'/api/user/verify');return new Response('{"success":true}');}},
   '@/lib/error-handler':{getErrorDetails:error=>({message:error.message})},
  },{window:{location:{search:'?readOnly=1&course='+course}},localStorage:{setItem(){throw Error('Preserve saved email');},removeItem(){throw Error('Preserve saved email');}}});
  page.default();await submit({preventDefault(){}});
  assert.deepEqual(requests,['/api/user/verify']);
  const url=new URL(target,'http://localhost');const category=url.pathname.split('/').pop();
  const config=courseConfig[category];const items=config.sections?config.sections.flatMap(section=>section.items):config.items;
  assert.ok(items.some(item=>item.id===url.searchParams.get('selectedItem')));
  assert.equal(url.searchParams.get('readOnly'),'1');assert.equal(category,course==='F1'?'advanced-f1':'advanced');
 }
});
