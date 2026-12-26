import { win32 } from 'node:path';
import * as uploadPolicy from '../lib/private-upload-policy.ts';
import * as queuePolicy from '../lib/emt-queue-policy.ts';
import * as privateUpload from '../lib/private-upload.ts';
import * as reportAccess from '../lib/emt-report-access.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { NextResponse } from 'next/server.js';
import * as errorHandler from '../lib/error-handler.ts';
import * as imagePolicy from '../lib/emt-image-policy.ts';
import { EMT_JOB_STALE_MS, isActiveEmtJob, parseJobTimestampMs } from '../lib/training-cycle.ts';

function loadTs(relativePath, imports = {}, extra = {}) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    Buffer,
    Date,
    URL,
    encodeURIComponent,
    console: { log() {}, error() {}, warn() {}, time() {}, timeEnd() {} },
    require(name) {
      if (name === '@/lib/error-handler') return errorHandler;
      if (Object.hasOwn(imports, name)) return imports[name];
      throw new Error('Unexpected import: ' + name);
    },
    ...extra,
  });
  return exports;
}

test('isActiveEmtJob treats orphaned pending/processing jobs older than 20 minutes as stale so cycle reset cannot deadlock', () => {
  const now = Date.parse('2026-12-26T00:30:00Z');
  assert.equal(isActiveEmtJob({ status: 'completed', updatedAt: new Date(now).toISOString() }, now), false);
  assert.equal(isActiveEmtJob({ status: 'failed', updatedAt: new Date(now).toISOString() }, now), false);
  assert.equal(isActiveEmtJob({ status: 'processing', updatedAt: new Date(now - 5 * 60 * 1000).toISOString() }, now), true);
  assert.equal(isActiveEmtJob({ status: 'processing', updatedAt: new Date(now - EMT_JOB_STALE_MS - 1000).toISOString() }, now), false);
  assert.equal(isActiveEmtJob({ status: 'pending', createdAt: { seconds: Math.floor((now - 25 * 60 * 1000) / 1000) } }, now), false);
  assert.equal(isActiveEmtJob({ status: 'processing' }, now), true);
});

test('emt-job-status automatically fails stale processing jobs older than 10 minutes instead of spinning forever', async () => {
  const updates = [];
  const staleIso = new Date(Date.now() - 12 * 60 * 1000).toISOString();
  const route = loadTs('../app/api/emt-job-status/route.ts', {
    '@/lib/emt-report-access': reportAccess,
    '@/lib/private-upload': privateUpload,
    '@/lib/owned-learning-log': {writeOwnedLearningLog:async(bucket,name,_prefix,_email,buffer)=>{
        await bucket.file('log/'+name).save(buffer);return 'log/'+name;
    }},
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireUser: async () => ({ uid: 'u1', email: 'learner@example.test' }) },
    '@/lib/training-cycle': { parseJobTimestampMs },
    '@/lib/emt-queue-policy': queuePolicy,
    '@/lib/instructor-utils': { findSimulatorResultRecipients: async () => [] },
    '@/lib/simulator-result-mail':{getResultMailStatus:async()=>({state:'not_planned'})},
    '@/lib/firebase-admin': {
      getAdminDb: () => ({
        collection: () => ({
          doc: () => ({
            get: async () => ({
              exists: true,
              data: () => ({ userEmail: 'learner@example.test', status: 'processing', updatedAt: staleIso, createdAt: staleIso }),
            }),
            update: async data => { updates.push(data); },
          }),
        }),
      }),
    },
  });

  const res = await route.GET({ url: 'http://localhost/api/emt-job-status?jobId=stale-job' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'failed');
  assert.match(body.error, /중단/);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].status, 'failed');
});

test('emt-analysis automatically fetches GCE metadata OIDC token on Cloud Run and attaches Bearer header', async () => {
  const fetchCalls = [];
  const api = loadTs('../lib/emt-analysis.ts', { sharp: {}, 'fs/promises': {} }, {
    process: {
      env: {
        K_SERVICE: 'ssramcgibulletin',
        EMT_ANALYSIS_SERVICE_URL: 'https://emt-video-analysis.example.run.app',
        FIREBASE_STORAGE_BUCKET: 'fixture-bucket',
      },
    },
    AbortController,
    setTimeout,
    clearTimeout,
    async fetch(url, options) {
      fetchCalls.push({ url, headers: options?.headers });
      if (String(url).startsWith('http://metadata.google.internal/')) {
        return { ok: true, status: 200, text: async () => 'oidc-id-token-fixture' };
      }
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({
          analysisProfileId: 'emt-roll-p95-60hz-v1',
          rollAbsRateP95MinDegPerSecond: 18.410575358114013,
          rollAbsRateP95: 20,
          score: 20 - 18.410575358114013,
          passed: true,
          duration: 310,
          message: 'PASS',
        }),
      };
    },
  });

  const result = await api.analyzeVideoWithPython('', '', 'Simulator_training/EMT/EMT_result/F1-A-EMT-1.avi');
  assert.equal(result.passed, true);
  assert.equal(fetchCalls.length, 2);
  assert.match(fetchCalls[0].url, /metadata\.google\.internal\/computeMetadata\/v1\/instance\/service-accounts\/default\/identity\?audience=/);
  assert.equal(fetchCalls[0].headers['Metadata-Flavor'], 'Google');
  assert.equal(fetchCalls[1].url, 'https://emt-video-analysis.example.run.app/analyze');
  assert.equal(fetchCalls[1].headers.Authorization, 'Bearer oidc-id-token-fixture');
});

test('emt-processor never calls makePublic on report signing failure and fails the job when completion log save fails', async () => {
  let makePublicCalls = 0;
  let failLogSave = false;
  const { processEmtJob } = loadTs('../lib/emt-processor.ts', {
    '@/lib/emt-report-access': reportAccess,
    '@/lib/private-upload': privateUpload,
    '@/lib/owned-learning-log': {writeOwnedLearningLog:async(bucket,name,_prefix,_email,buffer)=>{
        await bucket.file('log/'+name).save(buffer);return 'log/'+name;
    }},
    './training-cycle.ts': { withCycleWriteLease: (_db, action) => action() },
    '@/lib/emt-image-policy': imagePolicy,
    '@/lib/firebase-admin': {
      getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: async () => {} }) }) }),
      getAdminStorage: () => ({
        bucket: () => ({
          name: 'fixture-bucket',
          getFiles: async () => [[]],
          file: path => ({
            exists: async () => [false],
            save: async () => {
              if (failLogSave && path.startsWith('log/')) throw new Error('Storage write failed');
            },
            getSignedUrl: async () => { throw new Error('IAM signBlob unavailable'); },
            makePublic: async () => { makePublicCalls++; },
            delete: async () => {},
          }),
        }),
      }),
    },
    '@/lib/emt-analysis': {
      analyzeVideoWithPython: async () => ({
        passed: true,
        score: 2,
        duration: 310,
        message: 'PASS',
        analysisProfileId: 'emt-roll-p95-60hz-v1',
        rollAbsRateP95: 20.410575358114013,
        rollAbsRateP95MinDegPerSecond: 18.410575358114013,
      }),
      analyzeVideoWithPythonEMTL: async () => { throw new Error('unused'); },
      createEvaluationReport: () => 'report',
    },
    '@/lib/instructor-utils': { findSimulatorResultRecipients: async () => [] },
    '@/lib/auth-server': { isAdminEmail: async () => false },
  });

  const job = {
    videoPath: 'Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.avi',
    imageCount: 64,
    imageValidation: { policyId: imagePolicy.EMT_IMAGE_POLICY_ID, count: 64 },
    userEmail: 'learner@example.test',
    position: 'F1',
    name: 'Learner',
    hospital: 'AMC',
    version: 'EMT',
  };

  // Report signing failure keeps report private (never calls makePublic) while still saving completion log
  const okRes = await processEmtJob('sign-fail', job);
  assert.equal(okRes.success, true);
  assert.equal(okRes.analysisPassed, true);
  assert.match(okRes.reportUrl, /\/emt-report\?report=[a-f0-9]{64}$/);
  assert.equal(makePublicCalls, 0);

  // Completion log save failure fails the job rather than silently reporting Pass
  failLogSave = true;
  const logFailRes = await processEmtJob('log-fail', job);
  assert.equal(logFailRes.success, false);
  assert.match(logFailRes.error, /합격 완료 로그 저장에 실패/);
});

test('delete-submitted-videos preserves demo/lecture videos and passes ifGenerationMatch', async () => {
  const deleted = [];
  const route = loadTs('../app/api/admin/delete-submitted-videos/route.ts', {
    '@/lib/private-upload':privateUpload,'@/lib/private-upload-policy':uploadPolicy,
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: 'admin@example.test' }), withTrainingCycleWrite: action => action() },
    '@/lib/firebase-admin': {
      getAdminStorage: () => ({
        bucket: () => ({
          async getFiles({ prefix }) {
            if (!prefix.endsWith('/EMT_result/')) return [[]];
            return [[
              {
                name: prefix + 'F1-Learner-EMT-123.mp4',
                getMetadata: async () => [{ contentType: 'video/mp4', generation: '42', size: '100' }],
                delete: async opts => deleted.push({ name: 'F1-Learner-EMT-123.mp4', opts }),
              },
              {
                name: prefix + 'F1-Learner-demo.mp4',
                getMetadata: async () => [{ contentType: 'video/mp4', generation: '43', size: '100' }],
                delete: async opts => deleted.push({ name: 'F1-Learner-demo.mp4', opts }),
              },
            ]];
          },
        }),
      }),
    },
  });

  const res = await route.POST({ json: async () => ({ action: 'delete', users: [{ position: 'F1', name: 'Learner' }] }) });
  assert.equal(res.status, 200);
  assert.deepEqual(deleted.map(d => ({ name: d.name, opts: { ...d.opts } })), [{ name: 'F1-Learner-EMT-123.mp4', opts: { ifGenerationMatch: '42' } }]);
});

test('python-server enforces storage allowlist hooks, download byte cap, no wildcard CORS, and no make_public', () => {
  const pyApp = fs.readFileSync(new URL('../python-server/app.py', import.meta.url), 'utf8');
  assert.doesNotMatch(pyApp, /^CORS\(app\)\s*$/m);
  assert.doesNotMatch(pyApp, /blob\.make_public\(/);
  assert.match(pyApp, /def _validate_storage_target\(/);
  assert.match(pyApp, /ALLOWED_STORAGE_BUCKET/);
  assert.match(pyApp, /ALLOWED_VIDEO_PREFIX/);
  assert.match(pyApp, /MAX_VIDEO_DOWNLOAD_BYTES/);

  for (const deployFile of ['../python-server/cloudbuild.yaml', '../python-server/deploy.ps1', '../python-server/deploy.sh']) {
    const content = fs.readFileSync(new URL(deployFile, import.meta.url), 'utf8');
    assert.match(content, /ALLOWED_STORAGE_BUCKET=amcgi-bulletin\.appspot\.com/, deployFile);
    assert.match(content, /ALLOWED_VIDEO_PREFIX=Simulator_training\/EMT\/EMT_result\//, deployFile);
  }
});

test('local development authenticates both private EMT analyzers using the existing CLI login', async () => {
  const origin = 'https://emt-video-analysis-481900880726.asia-northeast3.run.app';
  const calls = [], audiences = [];
  const analysis = loadTs('../lib/emt-analysis.ts', {
    sharp: {}, 'fs/promises': {},
    './emt-local-auth.ts': { getLocalAnalysisIdentityToken: async audience => { audiences.push(audience); return 'local-developer-id-token'; } },
  }, {
    process: {env:{NODE_ENV:'development',EMT_ANALYSIS_SERVICE_URL:origin,FIREBASE_STORAGE_BUCKET:'fixture-bucket'}},
    AbortController,setTimeout,clearTimeout,
    async fetch(url, options){
      calls.push({url,headers:options.headers});
      const emtl = url.endsWith('/analyze-emtl');
      const data=emtl?{
        analysisProfileId:'emtl-turn50-60hz-v1',turn50MaxPer100Px:3.58,turn50Per100Px:2.5,
        targetAnalysisHz:60,analysisHz:60,pathStepPx:1,turnAngleDegrees:50,trackingMethod:'whole_view_similarity',
        trackedLinks:100,totalLinks:110,turn50Events:5,exposurePx:200,method:'turn50_per_100px',
        passed:true,score:1.08,duration:200,message:'PASS',
      }:{
        analysisProfileId:'emt-roll-p95-60hz-v1',rollAbsRateP95MinDegPerSecond:18.410575358114013,
        rollAbsRateP95:20,score:20-18.410575358114013,passed:true,duration:310,message:'PASS',
      };
      return {ok:true,status:200,json:async()=>data};
    },
  });
  await analysis.analyzeVideoWithPython('','','Simulator_training/EMT/EMT_result/fixture.mp4');
  await analysis.analyzeVideoWithPythonEMTL('Simulator_training/EMT/EMT_result/fixture.mp4');
  assert.deepEqual(audiences,[origin,origin]);
  assert.deepEqual(calls.map(c=>c.url),[origin+'/analyze',origin+'/analyze-emtl']);
  assert.ok(calls.every(c=>c.headers.Authorization==='Bearer local-developer-id-token'));
});

test('local developer token is never requested for a different configured analysis host', async () => {
  let requested=0;
  const analysis=loadTs('../lib/emt-analysis.ts',{
    sharp:{},'fs/promises':{},
    './emt-local-auth.ts':{getLocalAnalysisIdentityToken:async()=>{requested++;throw new Error('Unexpected local credential request');}},
  },{
    process:{env:{NODE_ENV:'development',EMT_ANALYSIS_SERVICE_URL:'https://isolated.example.test'}},
    AbortController,setTimeout,clearTimeout,
    async fetch(_url,options){
      assert.equal(options.headers.Authorization,undefined);
      return{ok:false,status:403,statusText:'Forbidden',text:async()=>'<html>Forbidden</html>'};
    },
  });
  await assert.rejects(analysis.analyzeVideoWithPythonEMTL('Simulator_training/EMT/EMT_result/fixture.mp4'),/분석 서버 인증 오류 \(HTTP 403\)/);
  assert.equal(requested,0);
});

test('local gcloud identity token is cached, scoped to the fixed service, and not invoked concurrently', async () => {
  const origin='https://emt-video-analysis-481900880726.asia-northeast3.run.app';
  const token='header.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.signature';
  let calls=0;
  const sdkBin=win32.join('C:\\Users\\fixture\\AppData\\Local','Google','Cloud SDK','google-cloud-sdk','bin');
  const provider=loadTs('../lib/emt-local-auth.ts',{
    'node:fs':{existsSync:path=>path===win32.join(sdkBin,'gcloud.cmd')},
    'node:os':{homedir:()=> 'C:\\Users\\fixture'},
    'node:path':{win32},
    'node:child_process':{execFile(application,args,options,callback){
      calls++;assert.equal(application,'cmd.exe');
      assert.deepEqual([...args],['/d','/s','/c','gcloud.cmd auth print-identity-token --quiet']);
      assert.equal(options.windowsHide,true);
      assert.equal(options.env.PATH,sdkBin+';C:\\Windows\\System32');
      assert.equal(options.env.Path,undefined);
      callback(null,token+'\n');
    }},
  },{process:{platform:'win32',env:{ComSpec:'cmd.exe',LOCALAPPDATA:'C:\\Users\\fixture\\AppData\\Local',Path:'C:\\Windows\\System32'}}});
  assert.deepEqual(await Promise.all([provider.getLocalAnalysisIdentityToken(origin),provider.getLocalAnalysisIdentityToken(origin)]),[token,token]);
  assert.equal(await provider.getLocalAnalysisIdentityToken(origin),token);
  assert.equal(calls,1);
  await assert.rejects(provider.getLocalAnalysisIdentityToken('https://other.example.test'),/허용되지 않은/);
  assert.equal(calls,1);
});

test('missing Windows gcloud PATH is repaired without changing the user environment',()=>{
  const local='C:\\Users\\fixture\\AppData\\Local';
  const sdkDir=win32.join(local,'Google','Cloud SDK','google-cloud-sdk','bin');
  const provider=loadTs('../lib/emt-local-auth.ts',{
    'node:fs':{existsSync:path=>path===win32.join(sdkDir,'gcloud.cmd')},
    'node:os':{homedir:()=> 'C:\\Users\\fixture'},'node:path':{win32},
    'node:child_process':{execFile:()=>{throw new Error('unexpected CLI invocation');}},
  },{process:{platform:'win32',env:{}}});
  const original={Path:'C:\\Windows\\System32',LOCALAPPDATA:local};
  const recovered=provider.googleCloudCliEnvironment(original,'win32');
  assert.equal(recovered.PATH,sdkDir+';'+original.Path);
  assert.equal(original.PATH,undefined);
  assert.equal(original.Path,'C:\\Windows\\System32');
  assert.equal(recovered.Path,undefined);
});
