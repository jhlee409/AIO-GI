import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import http from 'node:http';
import { Storage } from '@google-cloud/storage';
import * as uploads from '../lib/private-upload.ts';
import { requiredUploadReaders } from '../lib/runtime-identities.ts';
import { finalizeSimulatorSubmission,noteSimulatorCompletionFailure,SimulatorSourceUnavailable } from '../lib/simulator-submission.ts';
import { RESULT_MAIL_COLLECTION,resultMailId } from '../lib/simulator-result-mail.ts';
import { UPLOAD_LIMITS,UPLOAD_COLLECTION,uploadFileSpec } from '../lib/private-upload-policy.ts';

const owner={uid:'owner-one',email:'one@example.test',profile:{position:'F1',name:'동명이인',hospital:'AMC'}};
const other={uid:'owner-two',email:'two@example.test',profile:{...owner.profile}};
const teacher={uid:'teacher',email:'teacher@example.test',profile:{position:'Staff',name:'Teacher',hospital:'AMC',isInstructor:true}};
const foreign={...teacher,profile:{...teacher.profile,hospital:'세브란스'}};

function fixture(){
 const rows=new Map(),files=new Map(),sessions=new Map(),deleted=[],signed=[],aclGrants=[];
 let cycleId='one';
 const ref=path=>({path,get:async()=>({exists:rows.has(path),data:()=>rows.get(path)}),
   create:async data=>{assert.ok(!rows.has(path));rows.set(path,data);},
   delete:async()=>rows.delete(path)});
 const db={collection:path=>({doc:id=>ref(path+'/'+id),where:()=>({get:async()=>({docs:[...rows.entries()].filter(([key])=>key.startsWith(path+'/')).map(([_,data])=>({data:()=>data}))})})}),
   doc:path=>path.endsWith('/training_cycle')?{get:async()=>({exists:true,data:()=>({cycleId,phase:'active'})})}:ref(path),
   runTransaction:async fn=>fn({get:r=>r.get(),update:(r,data)=>rows.set(r.path,{...rows.get(r.path),...data}),create:(r,data)=>{assert.ok(!rows.has(r.path));rows.set(r.path,data);}})};
 const bucket={name:'fixture-bucket',file:(path,opts)=>({
   name:path,createResumableUpload:async options=>{sessions.set(path,options);return ['https://storage.googleapis.com/upload/fixture'];},
   getMetadata:async()=>{if(!files.has(path))throw{code:404};return [files.get(path)];},
   acl:{add:async options=>{assert.equal(opts.generation,Number(files.get(path).generation));assert.equal(options.generation,opts.generation);aclGrants.push({path,...options});files.get(path).acl.push({entity:options.entity,role:options.role});}},
   exists:async()=>[files.has(path)],
   delete:async options=>{assert.equal(options.ifGenerationMatch,files.get(path).generation);deleted.push(path);files.delete(path);},
   getSignedUrl:async options=>{signed.push({path,opts,options});return ['https://fixture.test/private'];}
 })};
 return {db,bucket,rows,files,sessions,deleted,signed,aclGrants,setCycle:id=>{cycleId=id;},
   complete(session,generation='42'){
    const data=sessions.get(session.path).metadata;
    files.set(session.path,{name:session.path,size:String(data.contentLength),contentType:data.contentType,generation,metadata:{...data.metadata},owner:{entity:'user-uploader@example.test'},acl:[{entity:'user-uploader@example.test',role:'OWNER'}]});
   }};
}
const issue=(f,access=owner,scope='EMT')=>uploads.issuePrivateUpload(f.db,f.bucket,access,{scope,fileName:'test.mp4',fileSize:50,fileType:'video/mp4'},'http://localhost:3000');
const denied=(error)=>error instanceof uploads.UploadAccessError && error.status===403;

test('server creates unique private resumable sessions within original EMT/MT/SHT/LHT size limits',async()=>{
 const f=fixture();
 for(const scope of ['EMT','MT','SHT','LHT']){
   const session=await issue(f,owner,scope);
   assert.ok(session.path.startsWith('Simulator_training/'+scope+'/'+scope+'_result/'));
   const cfg=f.sessions.get(session.path);
   assert.equal(cfg.preconditionOpts.ifGenerationMatch,0);
   assert.equal(cfg.predefinedAcl,'private');
   assert.equal(cfg.metadata.contentLength,50);
   assert.equal(cfg.metadata.metadata.aioOwnerUid,owner.uid);
   assert.equal(cfg.metadata.metadata.aioUploadId,session.uploadId);
   assert.equal(cfg.origin,'http://localhost:3000');
   assert.equal(uploadFileSpec(scope,'large.mp4',UPLOAD_LIMITS[scope]*1024*1024+1,'video/mp4',null),null);
 }
 const a=await issue(f),b=await issue(f,other);
 assert.notEqual(a.path,b.path);
 assert.notEqual(a.uploadId,b.uploadId);
 assert.equal(uploadFileSpec('EMT','bad/evil.mp4',20,'video/mp4',null),null);
 assert.equal(uploadFileSpec('EMT','report.pdf',20,'application/pdf',null),null);
});

test('same-name different UID cannot claim, view, or delete another learner video; exact generation and cycle required',async()=>{
 const f=fixture(),session=await issue(f);
 f.complete(session);
 await assert.rejects(uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,other,'EMT','job'),denied);
 await assert.rejects(uploads.cancelPrivateUpload(f.db,f.bucket,other,session.uploadId),denied);
 assert.equal(f.deleted.length,0);
 await assert.rejects(uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'MT','job'),denied);
 await assert.rejects(uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'EMT','job','Simulator_training/EMT/EMT_result/other.mp4'),denied);
 f.files.get(session.path).size='51';
 await assert.rejects(uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'EMT','job'),denied);
 f.complete(session);
 f.setCycle('new');
 await assert.rejects(uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'EMT','job'),denied);
 f.setCycle('one');
 const claimed=await uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'EMT','job',session.path);
 assert.equal(claimed.generation,'42');
 assert.equal(claimed.state,'processing');
 assert.equal(claimed.expiresAt,null);
 assert.equal(f.rows.get(UPLOAD_COLLECTION+'/'+session.uploadId).expiresAt,null);
 await assert.rejects(uploads.cancelPrivateUpload(f.db,f.bucket,owner,session.uploadId),e=>e.status===409);
 await assert.rejects(uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'EMT','different-job'),e=>e.status===409);
 assert.equal((await uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'EMT','job')).generation,'42');
 await uploads.finishPrivateUpload(f.db,claimed,true);
 const submitted=f.rows.get(UPLOAD_COLLECTION+'/'+session.uploadId);
 assert.equal(submitted.state,'submitted');
 assert.equal(submitted.expiresAt,null);
 assert.equal(uploads.canViewSubmittedVideo(owner,false,submitted),true);
 assert.equal(uploads.canViewSubmittedVideo(other,false,submitted),false);
 assert.equal(uploads.canViewSubmittedVideo(teacher,false,submitted),true);
 assert.equal(uploads.canViewSubmittedVideo(foreign,false,submitted),false);
 assert.equal(uploads.canViewSubmittedVideo(other,true,submitted),true);
 assert.equal(await uploads.privateVideoReadUrl(f.bucket,submitted),'https://fixture.test/private');
 assert.equal(f.signed[0].options.version,'v4');assert.equal(f.signed[0].options.queryParams.generation,'42');
 await assert.rejects(uploads.cancelPrivateUpload(f.db,f.bucket,owner,session.uploadId),e=>e.status===409);
 f.complete(session,'99'); await assert.rejects(uploads.deleteUploadObject(f.bucket,submitted),denied);
 assert.equal(f.deleted.length,0);
});
test('a failed claimed upload gets a fresh seven-day temporary expiration while a submitted receipt is permanent',async()=>{
 const f=fixture(),session=await issue(f);f.complete(session);
 const claimed=await uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'EMT','job');
 await uploads.finishPrivateUpload(f.db,claimed,false);
 const failed=f.rows.get(UPLOAD_COLLECTION+'/'+session.uploadId);
 assert.equal(failed.state,'failed');assert.ok(failed.expiresAt.getTime()>Date.now()+6*86400000);
});

test('owner can cancel only their unsubmitted upload and deletion is generation-guarded',async()=>{
 const f=fixture(),session=await issue(f);
 f.complete(session);
 await uploads.cancelPrivateUpload(f.db,f.bucket,owner,session.uploadId);
 assert.deepEqual(f.deleted,[session.path]);
 assert.equal(f.rows.get(UPLOAD_COLLECTION+'/'+session.uploadId).state,'cancelled');
 assert.ok(f.rows.get(UPLOAD_COLLECTION+'/'+session.uploadId).expiresAt.getTime()>Date.now()+6*86400000);
 await assert.rejects(uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'EMT','job'),denied);
});

test('real Storage SDK initiates a resumable upload against an isolated localhost fixture with exact metadata and precondition',async()=>{
 let seen;
 const server=http.createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  seen={url:new URL(req.url,'http://localhost'),headers:req.headers,body:JSON.parse(Buffer.concat(chunks).toString())};
  res.writeHead(200,{Location:'http://127.0.0.1:'+server.address().port+'/session/fixture'});res.end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const sdk=new Storage({projectId:'demo-private-upload',apiEndpoint:'http://127.0.0.1:'+server.address().port,useAuthWithCustomEndpoint:false});
  const f=fixture();
  const session=await uploads.issuePrivateUpload(f.db,sdk.bucket('fixture-bucket'),owner,{scope:'EMT',fileName:'test.mp4',fileSize:50,fileType:'video/mp4'},'http://localhost:3000');
  assert.match(session.uploadUrl,/\/session\/fixture$/);
  assert.equal(seen.url.searchParams.get('ifGenerationMatch'),'0');
  assert.equal(seen.url.searchParams.get('predefinedAcl'),'private');
  assert.equal(seen.headers['x-upload-content-length'],'50');
  assert.equal(seen.headers['x-upload-content-type'],'video/mp4');
  assert.equal(seen.headers.origin,'http://localhost:3000');
  assert.equal(seen.body.metadata.aioOwnerUid,owner.uid);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('browser transfer sends file bytes only to server-issued session and resumes after interrupted chunk',async()=>{
 const source=fs.readFileSync(new URL('../lib/client-private-upload.ts',import.meta.url),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}});
 const exports={},calls=[];let step=0;
 class XMLHttpRequest{
  upload={};headers={};status=0;
  open(method,url){this.url=url;this.method=method;}
  setRequestHeader(key,value){this.headers[key]=value;}
  getResponseHeader(name){return name==='Range'?this.range:null;}
  send(body){
    calls.push({url:this.url,method:this.method,range:this.headers['Content-Range'],size:body.size});
    if(step++===0){this.onerror();return;}
    if(step===2){this.status=308;this.range='bytes=0-4194303';this.onload();return;}
    if(step===3){this.status=201;this.onload();return;}
  }
 }
 vm.runInNewContext(outputText,{exports,require:()=>({}),XMLHttpRequest,Blob,Promise,Error,Number,setTimeout:fn=>fn()});
 const file=new Blob([Buffer.alloc(10*1024*1024)]);
 const url='https://storage.googleapis.com/upload/session';
 const progress=[];await exports.uploadPrivateFile({uploadUrl:url},file,p=>progress.push(p));
 assert.deepEqual(calls.map(c=>c.range),['bytes 0-8388607/10485760','bytes */10485760','bytes 4194304-10485759/10485760']);
 assert.ok(calls.every(c=>c.url===url&&c.method==='PUT'));
 assert.equal(progress.at(-1),100);
});

test('legacy video links use server log evidence; unrelated learner and educator cannot resolve an object',async()=>{
 const {listSubmittedVideos,resolveSubmittedVideo}=await import('../lib/submitted-video-access.ts');
 const path='Simulator_training/MT/MT_result/F1-동명이인-MT-123.mp4';
 const second='Simulator_training/MT/MT_result/F1-동명이인-MT-124.mp4';
 let signCount=0;
 const makeFile=name=>({name,metadata:{size:'50',timeCreated:'2026-01-01T00:00:00Z'},
    getMetadata:async()=>[{name,generation:'42',size:'50'}],
    getSignedUrl:async options=>{assert.equal(options.queryParams.generation,'42');signCount++;return ['https://fixture.test/private'];}});
 const log={name:'log/F1-동명이인-MT',metadata:{size:'180'},download:async()=>[Buffer.from(
    'Email: '+owner.email+'\nHospital: AMC\nAction: MT Video Upload\nFile Name: '+path.split('/').at(-1)+'\nVideo URL: https://firebasestorage.googleapis.com/v0/b/fixture-bucket/o/'+encodeURIComponent(path)+'?alt=media')]};
 const bucket={name:'fixture-bucket',getFiles:async({prefix})=>[prefix==='log/'?[log]:prefix==='Simulator_training/MT/MT_result/'?[makeFile(path),makeFile(second)]:[]]};
 const db={collection:()=>({get:async()=>({docs:[]}),where:()=>({get:async()=>({docs:[]})})})};
 const one=await listSubmittedVideos(db,bucket,owner,false);
 assert.equal(one.length,1);
 assert.equal((await listSubmittedVideos(db,bucket,other,false)).length,0);
 assert.equal((await listSubmittedVideos(db,bucket,teacher,false)).length,1);
 assert.equal((await listSubmittedVideos(db,bucket,foreign,false)).length,0);
 assert.equal((await listSubmittedVideos(db,bucket,foreign,true)).length,2);
 assert.equal(await resolveSubmittedVideo(db,bucket,other,false,one[0].id),null);
 assert.equal(await resolveSubmittedVideo(db,bucket,foreign,false,one[0].id),null);
 assert.equal(signCount,0);
 assert.equal((await resolveSubmittedVideo(db,bucket,teacher,false,one[0].id)).url,'https://fixture.test/private');
 assert.equal(signCount,1);
});

test('MT, SHT and LHT metadata routes earn their original completion only for an uploaded owner generation',async()=>{
 const source=fs.readFileSync(new URL('../lib/simulator-upload-handler.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 class Response{constructor(body,status){this.body=body;this.status=status;}static json(body,opts={}){return new Response(body,opts.status||200);}}
 const f=fixture();let access=owner,logs=[],failLog=false,selfOnly=false;
 const imports={'next/server':{NextResponse:Response},'@/lib/api-auth':{requireUser:async()=>access,withTrainingCycleWrite:fn=>fn()},
   '@/lib/firebase-admin':{getAdminDb:()=>f.db,getAdminStorage:()=>({bucket:()=>f.bucket})},
   '@/lib/private-upload':uploads,'@/lib/auth-server':{readAdministratorDirectory:async()=>selfOnly?[{email:access.email}]:[],administratorRole:(rows,email)=>rows.some(x=>x.email===email)?'admin':null},
   '@/lib/emt-cloud-tasks':{getEmtQueueMode:()=> 'cloud'},'@/lib/simulator-submission':{noteSimulatorCompletionFailure,SimulatorSourceUnavailable,finalizeSimulatorSubmission:async(db,bucket,id)=>finalizeSimulatorSubmission(db,bucket,id,async(_bucket,name,_prefix,_email,buffer)=>{if(failLog)throw new Error('fixture failure');const data=Object.fromEntries(buffer.toString().replace(/^\uFEFF/,'').split('\n').map(line=>{const at=line.indexOf(': ');return [line.slice(0,at),line.slice(at+2)]}));logs.push({name,data});return 'log/'+name;})}};
 const exports={};vm.runInNewContext(compiled,{exports,require:id=>imports[id],console});
 for(const type of ['MT','SHT','LHT']){
   const session=await issue(f,owner,type);
   const request=()=>({json:async()=>({uploadId:session.uploadId,userEmail:access.email,videoUrl:'https://attacker.test/foreign',fileSize:1,position:'forged',name:'forged'})});
   access=other;f.complete(session);
   assert.equal((await exports.handleSimulatorUpload(request(),type)).status,403);
   assert.equal(logs.length,2 * ['MT','SHT','LHT'].indexOf(type));
   access=owner;failLog=true;
   const pending=await exports.handleSimulatorUpload(request(),type);assert.equal(pending.status,202);assert.equal(pending.body.pending,true);assert.equal(pending.body.success,false);assert.equal(f.rows.get(UPLOAD_COLLECTION+'/'+session.uploadId).state,'processing');
   failLog=false;
   const result=await exports.handleSimulatorUpload(request(),type);
   assert.equal(result.status,200);assert.equal(result.body.videoUrl,uploads.submittedVideoLink(session.uploadId));
   const log=logs.at(-1);
   assert.equal(log.name,owner.profile.position+'-'+owner.profile.name+'-'+type);
   assert.equal(log.data.email,owner.email);assert.equal(log.data['File Name'],session.fileName);
   assert.equal(log.data.category,type==='LHT'?'Advanced course for F1':'Basic course');
   assert.equal(f.rows.get(UPLOAD_COLLECTION+'/'+session.uploadId).state,'submitted');
   assert.equal(f.rows.get(UPLOAD_COLLECTION+'/'+session.uploadId).expiresAt,null);
   selfOnly=true;
   const ownSession=await issue(f,owner,type);
   f.complete(ownSession);
   const ownResult=await exports.handleSimulatorUpload({json:async()=>({uploadId:ownSession.uploadId,userEmail:owner.email})},type);
   assert.equal(ownResult.status,200);
   assert.equal(ownResult.body.uploadId,ownSession.uploadId);
   assert.equal(ownResult.body.notification.state,'queued');
   const notification=f.rows.get(RESULT_MAIL_COLLECTION+'/'+resultMailId(type,ownSession.uploadId));
   assert.equal(notification.ownerEmail,owner.email);assert.equal(notification.selfOnly,true);
   assert.equal(f.rows.get(UPLOAD_COLLECTION+'/'+ownSession.uploadId).resultRecipientSelfOnly,true);
   selfOnly=false;
 }
});

test('durable MT/SHT/LHT claim remains recoverable without browser and creates exactly one mail after original log is committed',async()=>{
 const f=fixture();
 for(const type of ['MT','SHT','LHT']){
   const session=await issue(f,owner,type);f.complete(session);
   const details={mode:'cloud',requestedAt:new Date().toISOString(),position:owner.profile.position,name:owner.profile.name,hospital:owner.profile.hospital,selfOnly:true};
   await uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,type,'complete:'+session.uploadId,undefined,undefined,details);
   const key=UPLOAD_COLLECTION+'/'+session.uploadId;
   assert.equal(f.rows.get(key).simulatorWorkKey,'cloud:one');assert.equal(f.rows.get(key).state,'processing');
   await assert.rejects(finalizeSimulatorSubmission(f.db,f.bucket,session.uploadId,async()=>{throw Error('temporary') }));
   assert.equal(f.rows.get(key).state,'processing');assert.ok(!f.rows.has(RESULT_MAIL_COLLECTION+'/'+resultMailId(type,session.uploadId)));
   let logs=0;
   const logger=async(_b,name,_p,email,bytes)=>{logs++;assert.equal(email,owner.email);assert.match(bytes.toString(),/Video URL: https:\/\/amcgi-bulletin.web.app\/submitted-video/);return 'log/'+name;};
   const result=await finalizeSimulatorSubmission(f.db,f.bucket,session.uploadId,logger);
   assert.equal(result.notification.state,'queued');assert.equal(f.rows.get(key).state,'submitted');assert.equal(f.rows.get(key).simulatorWorkKey,null);
   const mail=f.rows.get(RESULT_MAIL_COLLECTION+'/'+resultMailId(type,session.uploadId));assert.equal(mail.selfOnly,true);assert.equal(mail.outcome,'submitted');
   await finalizeSimulatorSubmission(f.db,f.bucket,session.uploadId,logger);assert.equal(logs,1);
 }
});

test('EMT grants only its fixed analysis service reader role on the verified object generation',async()=>{
 const f=fixture(),session=await issue(f);f.complete(session);
 const record=await uploads.getOwnedUpload(f.db,session.uploadId,owner,'EMT');
 assert.equal(await uploads.ensureEmtAnalysisRead(f.bucket,record),'42');
 assert.deepEqual(f.aclGrants,requiredUploadReaders('EMT').map(entity=>({path:session.path,entity,role:'READER',generation:42})));
 assert.equal(await uploads.ensureEmtAnalysisRead(f.bucket,record),'42');
 assert.equal(f.aclGrants.length,requiredUploadReaders('EMT').length);
 assert.ok(!f.files.get(session.path).acl.some(entry=>entry.entity==='allUsers'||entry.entity==='allAuthenticatedUsers'));
 // A generation change between access grant and claim cannot be accepted.
 f.files.get(session.path).generation='43';
 await assert.rejects(uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,'EMT','job',session.path,'42'),denied);
 // A mismatched owner or broader ACL must not be granted permission.
 f.files.get(session.path).metadata.aioOwnerUid='other';
 await assert.rejects(uploads.ensureEmtAnalysisRead(f.bucket,record),denied);
 f.complete(session,'42');f.files.get(session.path).acl.push({entity:'allUsers',role:'READER'});
 await assert.rejects(uploads.ensureEmtAnalysisRead(f.bucket,record),denied);
 assert.equal(f.aclGrants.length,requiredUploadReaders('EMT').length);
 const mt=await issue(f,owner,'MT');f.complete(mt);
 const mtRecord=await uploads.getOwnedUpload(f.db,mt.uploadId,owner,'MT');
 await assert.rejects(uploads.ensureEmtAnalysisRead(f.bucket,mtRecord),denied);
});

test('local private uploads grant the production server access on verified generation for all submission scopes', async()=>{
 const scopes=['MT','SHT','LHT','content'];
 for(const scope of scopes){
   const f=fixture();
   const session=scope==='content'
      ? await uploads.issuePrivateUpload(f.db,f.bucket,owner,{scope,media:'video',fileName:'fixture.mp4',fileSize:50,fileType:'video/mp4'},'http://localhost:3000')
      : await issue(f,owner,scope);
   f.complete(session);
   const claimed=await uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,scope,'fixture');
   assert.equal(claimed.generation,'42');
   assert.deepEqual(f.aclGrants,requiredUploadReaders(scope).map(entity=>({path:session.path,entity,role:'READER',generation:42})));
   await uploads.claimPrivateUpload(f.db,f.bucket,session.uploadId,owner,scope,'fixture');
   assert.equal(f.aclGrants.length,requiredUploadReaders(scope).length);
 }
});

test('dedicated and transition profiles grant Python access only to verified EMT generations',async()=>{
 for(const profile of ['transition','separated']){
   for(const scope of ['EMT','MT','SHT','LHT','content']){
     const f=fixture();
     const session=scope==='content'
       ? await uploads.issuePrivateUpload(f.db,f.bucket,owner,{scope,media:'video',fileName:'fixture.mp4',fileSize:50,fileType:'video/mp4'},'http://localhost:3000')
       : await issue(f,owner,scope);
     f.complete(session);
     const record=await uploads.getOwnedUpload(f.db,session.uploadId,owner,scope);
     const expected=['user-aio-gi-web-runtime@amcgi-bulletin.iam.gserviceaccount.com'];
     if(profile==='transition')expected.unshift('user-481900880726-compute@developer.gserviceaccount.com');
     if(scope==='EMT')expected.push('user-aio-gi-analysis-runtime@amcgi-bulletin.iam.gserviceaccount.com');
     const metadata=f.files.get(session.path);
     assert.equal(await uploads.ensureUploadServiceRead(f.bucket,record,metadata,profile),'42');
     assert.deepEqual(f.aclGrants,expected.map(entity=>({path:session.path,entity,role:'READER',generation:42})));
     await uploads.ensureUploadServiceRead(f.bucket,record,metadata,profile);
     assert.equal(f.aclGrants.length,expected.length);
     await assert.rejects(uploads.ensureUploadServiceRead(f.bucket,{...record,generation:'43'},metadata,profile),denied);
     metadata.acl.push({entity:'allAuthenticatedUsers',role:'READER'});
     await assert.rejects(uploads.ensureUploadServiceRead(f.bucket,record,metadata,profile),denied);
     assert.equal(f.aclGrants.length,expected.length);
   }
 }
});
test('an instructor own old video from another center is excluded; learners and administrators keep their defined scopes',()=>{
 const record={ownerUid:teacher.uid,ownerEmail:teacher.email,hospital:'세브란스'};
 assert.equal(uploads.canViewSubmittedVideo(teacher,false,record),false);
 assert.equal(uploads.canViewSubmittedVideo(teacher,true,record),true);
 assert.equal(uploads.canViewSubmittedVideo(owner,false,{ownerUid:owner.uid,ownerEmail:owner.email,hospital:'세브란스'}),true);
 assert.equal(uploads.canViewSubmittedVideo(other,false,{ownerUid:owner.uid,ownerEmail:owner.email,hospital:'AMC'}),false);
});