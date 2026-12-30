import * as privateUpload from '../lib/private-upload.ts';
import * as automaticCleanup from '../lib/automatic-cleanup.ts';
import * as reportAccess from '../lib/emt-report-access.ts';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { NextRequest, NextResponse } from 'next/server.js';
import * as errorHandler from '../lib/error-handler.ts';
import * as imagePolicy from '../lib/emt-image-policy.ts';
import { HEMOSTASIS_CASE_VIDEO_TITLES } from '../lib/report-watch-time.ts';
import { NVUGIB_OVERVIEW_LECTURES } from '../lib/nvugib-materials.ts';

function loadTs(relativePath, imports = {}, extraGlobals = {}) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    Buffer,
    URL,
    Date,
    Intl,
    console: { log() {}, info() {}, error() {}, warn() {}, time() {}, timeEnd() {} },
    require(name) {
      if (name === '@/lib/error-handler') return errorHandler;
      if (Object.hasOwn(imports, name)) return imports[name];
      throw new Error('Unexpected import: ' + name);
    },
    ...extraGlobals,
  });
  return exports;
}

test('EMT & EMT-L strip trailing slashes on Cloud Run URL and EMT-L validates strict profile & retains tracking fields', async () => {
  const calls = [];
  let payload = {
    method: 'turn50_per_100px',
    analysisProfileId: 'emtl-turn50-60hz-v1',
    targetAnalysisHz: 60,
    analysisHz: 60,
    pathStepPx: 1,
    turnAngleDegrees: 50,
    trackingMethod: 'whole_view_similarity',
    trackedLinks: 11200,
    totalLinks: 12000,
    turn50MaxPer100Px: 3.58,
    turn50Per100Px: 2.5,
    turn50Events: 80,
    exposurePx: 3200,
    passed: true,
    score: 1.08,
    duration: 200,
    message: 'EMT-L pass',
  };
  const api = loadTs('../lib/emt-analysis.ts', { sharp: {}, 'fs/promises': {} }, {
    process: { env: { EMT_ANALYSIS_SERVICE_URL: 'https://analysis.example.test///', FIREBASE_STORAGE_BUCKET: 'fixture-bucket' } },
    async fetch(url, options) {
      calls.push({ url, body: JSON.parse(options.body) });
      return { ok: true, status: 200, statusText: 'OK', json: async () => payload, text: async () => JSON.stringify(payload) };
    },
    AbortController,
    setTimeout,
    clearTimeout,
  });

  const ok = await api.analyzeVideoWithPythonEMTL('Simulator_training/EMT/EMT_result/F1-A-EMT-1.avi');
  assert.equal(calls[0].url, 'https://analysis.example.test/analyze-emtl');
  assert.equal(ok.method, 'turn50_per_100px');
  assert.equal(ok.trackedLinks, 11200);
  assert.equal(ok.totalLinks, 12000);

  for (const bad of [
    { score: 1, passed: true, duration: 200, message: 'legacy svm' },
    { ...payload, analysisProfileId: 'stale-profile' },
    { ...payload, turn50MaxPer100Px: 99 },
    { ...payload, turn50Per100Px: -1 },
    { ...payload, turn50Per100Px: NaN },
    { ...payload, score: Infinity },
    { ...payload, duration: 0 },
    { ...payload, passed: 'true' },
    { ...payload, message: null },
  ]) {
    payload = bad;
    await assert.rejects(
      api.analyzeVideoWithPythonEMTL('Simulator_training/EMT/EMT_result/F1-A-EMT-1.avi'),
      /EMT-L 분석 서버의 판정 프로필/,
    );
  }
});

test('EMT-L passing completion log records turn50 metrics instead of legacy Mean/Std G zeros', async () => {
  const saved = new Map();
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
          getFiles: async () => [[]],
          file: path => ({
            save: async data => saved.set(path, data.toString('utf8')),
            getSignedUrl: async () => ['https://fixture.test/report'],
          }),
        }),
      }),
    },
    '@/lib/emt-analysis': {
      analyzeVideoWithPython: async () => { throw new Error('Wrong endpoint'); },
      analyzeVideoWithPythonEMTL: async () => ({
        passed: true,
        score: 1.08,
        duration: 200,
        meanG: 0,
        stdG: 0,
        message: 'EMT-L pass',
        analysisProfileId: 'emtl-turn50-60hz-v1',
        analysisHz: 60,
        turn50Per100Px: 2.5,
        turn50MaxPer100Px: 3.58,
        turn50Events: 80,
        exposurePx: 3200,
      }),
      createEvaluationReport: () => 'Evaluation fixture',
    },
    '@/lib/instructor-utils': { findSimulatorResultRecipients: async () => [] },
    '@/lib/auth-server': { isAdminEmail: async () => false },
  });

  const result = await processEmtJob('emtl-log-fixture', {
    videoPath: 'Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.avi',
    imageCount: 45,
    imageValidation: { policyId: imagePolicy.EMT_IMAGE_POLICY_ID, count: 45 },
    userEmail: 'learner@example.test',
    position: 'F1',
    name: 'Learner',
    hospital: 'Fixture',
    version: 'EMT-L',
  });
  assert.equal(result.success, true);
  assert.equal(result.analysisPassed, true);
  const log = saved.get('log/F1-Learner-EMT');
  assert.match(log, /Analysis Profile: emtl-turn50-60hz-v1/);
  assert.match(log, /Turn 50 frequency: 2\.5 turns\/100px/);
  assert.match(log, /Maximum turn 50 frequency: 3\.58 turns\/100px/);
  assert.doesNotMatch(log, /Mean G|Std G/);
});

test('EGD DOCX and NVUGIB routes enforce pre-download size limit via getMetadata without downloading oversized files', async () => {
  let egdDownloads = 0;
  let egdPinnedGeneration = null;
  const egdRoute = loadTs('../app/api/egd-dx-docx-content/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireUser: async () => ({ uid: 'u1', email: 'u@example.test' }) },
    '@/lib/firebase-admin': {
      getAdminStorage: () => ({
        bucket: () => ({
          file: (path, options) => ({
            name: path,
            metadata: {}, // Mirrors real GCS SDK where exists() leaves metadata empty
            exists: async () => [true],
            getMetadata: async () => [{ size: String(33 * 1024 * 1024), generation: '777' }],
            download: async () => { egdDownloads++; egdPinnedGeneration = options?.generation ?? null; return [Buffer.from('')]; },
          }),
        }),
      }),
    },
    '@/lib/egd-rich-document-server': { htmlToRichContent: () => [], safeRasterDataUrl: v => v },
    '@/lib/egd-selected-image': { extractSelectedImageAnnotation: async () => ({ annotation: null }), verifySelectedImageAnnotation: async () => true },
    '@/lib/egd-answer-marker-server': { prepareAnswerMarkers: async () => null },
    mammoth: { default: { extractRawText: async () => ({ value: '' }), convertToHtml: async () => ({ value: '' }), images: { imgElement: h => h } } },
    '@/lib/egd-completion-storage': { findEgdImage: async () => ({ name: 'EGD_Dx_training/04월/F1/images/04월_duo_01.png' }) },
    '@/lib/egd-review-server': { checkEgdFile: async () => ({ mode: 'current', canComplete: true }) },
    '@/lib/egd-f1-pilot': { egdStoragePath: (_v, kind, name) => `EGD_Dx_training/04월/F1/${kind}/${name}` },
  });
  const egdRes = await egdRoute.GET(new NextRequest('http://localhost/api/egd-dx-docx-content?imageName=04%EC%9B%94_duo_01&fileNumber=1&version=F1'));
  assert.equal(egdRes.status, 413);
  assert.equal(egdDownloads, 0);
  assert.equal(egdPinnedGeneration, null);

  let nvugibDownloads = 0;
  const nvugibRoute = loadTs('../app/api/nvugib-case/route.ts', {
    'next/server': { NextResponse },
    mammoth: { default: { images: { imgElement: h => h }, convertToHtml: async () => ({ value: '' }) } },
    '@/lib/api-auth': { requireUser: async () => ({ uid: 'u1', email: 'u@example.test' }) },
    '@/lib/firebase-admin': {
      getAdminStorage: () => ({
        bucket: () => ({
          file: () => ({
            metadata: {},
            exists: async () => [true],
            getMetadata: async () => [{ size: String(33 * 1024 * 1024) }],
            download: async () => { nvugibDownloads++; return [Buffer.from('')]; },
            getSignedUrl: async () => ['https://signed.example.test/video'],
          }),
        }),
      }),
    },
    '@/lib/report-watch-time': { HEMOSTASIS_CASE_VIDEO_TITLES },
    '@/lib/nvugib-materials': { NVUGIB_OVERVIEW_LECTURES },
    '@/lib/egd-rich-document-server': { htmlToRichContent: () => [], safeRasterDataUrl: v => v },
  });
  const nvugibRes = await nvugibRoute.GET(new NextRequest('http://localhost/api/nvugib-case?case=ESD_ulcer_01'));
  assert.equal(nvugibRes.status, 413);
  assert.equal(nvugibDownloads, 0);
});

test('firebase-admin Cloud Run init passes databaseURL, respects FIREBASE_STORAGE_BUCKET, and recovers from transient init failure', () => {
  const initConfigs = [];
  let failOnce = true;
  const apps = [];
  const fakeApp = { name: '[DEFAULT]' };
  const adminMod = loadTs('../lib/firebase-admin.ts', {
    'firebase-admin/app': {
      getApps: () => apps,
      cert: c => c,
      initializeApp: cfg => {
        initConfigs.push(cfg);
        if (failOnce) {
          failOnce = false;
          throw new Error('Transient ADC error');
        }
        apps.push(fakeApp);
        return fakeApp;
      },
    },
    'firebase-admin/auth': { getAuth: () => ({ kind: 'auth' }) },
    'firebase-admin/storage': { getStorage: () => ({ kind: 'storage' }) },
    'firebase-admin/firestore': { getFirestore: () => ({ kind: 'db' }) },
    'firebase-admin/database': { getDatabase: app => ({ kind: 'rtdb', app }) },
  }, {
    process: {
      env: {
        K_SERVICE: 'ssramcgibulletin',
        GCLOUD_PROJECT: 'amcgi-bulletin',
        FIREBASE_STORAGE_BUCKET: 'preferred-bucket.appspot.com',
        NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'fallback-bucket.appspot.com',
        FIREBASE_DATABASE_URL: 'https://amcgi-bulletin-default-rtdb.asia-southeast1.firebasedatabase.app',
      },
    },
  });

  assert.throws(() => adminMod.getAdminDb(), /Transient ADC error/);
  assert.deepEqual(adminMod.getAdminDb(), { kind: 'db' });
  assert.deepEqual(adminMod.getAdminRealtimeDb(), { kind: 'rtdb', app: fakeApp });
  assert.equal(initConfigs.length, 2);
  assert.deepEqual({ ...initConfigs[1] }, {
    projectId: 'amcgi-bulletin',
    storageBucket: 'preferred-bucket.appspot.com',
    databaseURL: 'https://amcgi-bulletin-default-rtdb.asia-southeast1.firebasedatabase.app',
  });
});

test('cleanup-emt-visualization checks token before touching Storage and reuses listed metadata timeCreated', async () => {
  let storageCalls = 0;
  let getMetadataCalls = 0;
  const deleted = [];
  const oldIso = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();
  const route = loadTs('../app/api/cleanup-emt-visualization/route.ts', {
    'node:crypto': crypto,
    'next/server': { NextResponse },
    '@/lib/api-auth': { withTrainingCycleWrite: action => action() },
    '@/lib/automatic-cleanup': automaticCleanup,
    '@/lib/cleanup-scheduler-auth': { verifyCleanupSchedulerCaller: async () => false },
    '@/lib/operations-health': {recordOperationsHealth:async()=>{}},
    '@/lib/firebase-admin': {
      getAdminStorage: () => {
        storageCalls++;
        return {
          bucket: () => ({
            getFiles: async () => [[{
              name: 'Simulator_training/EMT/EMT_visualization/frame_1.jpg',
              metadata: { timeCreated: oldIso, generation: '42' },
              getMetadata: async () => { getMetadataCalls++; return [{ timeCreated: oldIso, generation: '42' }]; },
            }]],
            file: () => ({ delete: async options => { assert.equal(options.ifGenerationMatch, '42'); deleted.push('frame_1.jpg'); } }),
          }),
        };
      },
    },
  }, {
    process: { env: { CLEANUP_SECRET_TOKEN: 'super-secret-cleanup-token' } },
  });

  const denied = await route.GET(new NextRequest('http://localhost/api/cleanup-emt-visualization', {
    headers: { authorization: 'Bearer wrong-token' },
  }));
  assert.equal(denied.status, 401);
  assert.equal(storageCalls, 0);

  const ok = await route.GET(new NextRequest('http://localhost/api/cleanup-emt-visualization', {
    headers: { authorization: 'Bearer super-secret-cleanup-token' },
  }));
  assert.equal(ok.status, 200);
  assert.equal(storageCalls, 1);
  assert.equal(getMetadataCalls, 0);
  assert.deepEqual(deleted, ['frame_1.jpg']);
});

test('deliverApprovedMails aborts remaining unclaimed mails on systemic SMTP auth/connection failure', async () => {
  const rows = new Map();
  const snapshot = path => ({ id: path.split('/').at(-1), exists: rows.has(path), data: () => rows.get(path), get: key => rows.get(path)?.[key] });
  const db = {
    doc: path => ({ path, get: async () => snapshot(path) }),
    getAll: async (...refs) => refs.map(ref => snapshot(ref.path)),
    runTransaction: async fn => fn({
      get: async ref => snapshot(ref.path),
      getAll: async (...refs) => refs.map(ref => snapshot(ref.path)),
      set: (ref, data) => rows.set(ref.path, data),
      create: (ref, data) => { assert.ok(!rows.has(ref.path)); rows.set(ref.path, data); },
    }),
    batch: () => ({
      update: (ref, data) => rows.set(ref.path, { ...rows.get(ref.path), ...data }),
      commit: async () => {},
    }),
  };
  const deliveryMod = loadTs('../lib/automatic-education-delivery.ts', {
    'node:crypto': crypto,
    nodemailer: { createTransport: () => { throw new Error('no real smtp'); } },
    './automatic-education': { AUTOMATIC_SCOPES: ['AMC', '세브란스', '한림대성심병원', 'all-centers'] },
    './email-content': { asPlainTextHtml: v => v },
    './operations-health': {emitOperationsEvent:()=>{}},
    './training-cycle': { CYCLE_STATE_PATH: 'admin_jobs/training_cycle' },
    './auth-server': {
      readAdministratorDirectory: async () => [{ email: 'admin@example.test' }],
      administratorRole: (entries, value) => entries.some(e => e.email === value) ? 'admin' : null,
    },
  });

  const ctx = { cycleId: 'initial', year: '2026', scheduleRevision: '1.04', periodId: '12-second', mode: 'reminder' };
  const actor = { uid: 'admin-1', email: 'admin@example.test' };
  const settings = await deliveryMod.setAutomaticEnabled(db, true, actor.uid);
  const mails = ['a@example.test', 'b@example.test', 'c@example.test'].map(to => ({
    audience: 'learner', to, plannedDate: '2026-12-20', subject: 'Test', intro: '안내',
    columns: ['모듈'], rows: [['EMT']], note: 'note',
  }));
  const preview = await deliveryMod.prepareDelivery(db, ctx, mails, '2026-12-26');
  let attempts = 0;
  const res = await deliveryMod.deliverApprovedMails(db, ctx, settings.AMC.revision, actor, preview, async () => {
    attempts++;
    throw Object.assign(new Error('Invalid login'), { code: 'EAUTH' });
  });
  assert.equal(attempts, 1);
  assert.equal(res.uncertain, 1);
  assert.equal(res.skipped, 2);
  assert.equal(res.sent, 0);
  const retryPreview = await deliveryMod.prepareDelivery(db, ctx, mails, '2026-12-26');
  assert.equal(retryPreview.mails.length, 2, 'Unclaimed remaining mails stay deliverable once SMTP recovers');
});

test('emt-upload does not leak server stack traces on 500 and matches idempotency email case-insensitively', async () => {
  const uploadSource = fs.readFileSync(new URL('../app/api/emt-upload/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(uploadSource, /details:\s*errorDetails\.stack/);
  assert.match(uploadSource, /String\(existing\.userEmail \|\| ''\)\.trim\(\)\.toLowerCase\(\) === access\.email\.trim\(\)\.toLowerCase\(\)/);
});

test('Phase 1 client and python-server safety invariants remain intact', () => {
  const coursePage = fs.readFileSync(new URL('../app/(public)/courses/[category]/page.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(coursePage, /\bsetTimeout\(poll,\s*1000\)/);
  assert.match(coursePage, /await new Promise\(\(resolve\) => setTimeout\(resolve,\s*pollInterval\)\);[\s\S]*?await poll\(\);/);

  const instructorPage = fs.readFileSync(new URL('../app/(public)/instructor/page.tsx', import.meta.url), 'utf8');
  const reportTable = fs.readFileSync(new URL('../lib/instructor-report-table.ts', import.meta.url), 'utf8');
  assert.match(reportTable, /const escapeReportHtml = /);
  assert.match(reportTable, /<th style="\$\{style\}">\$\{escapeReportHtml\(v\)\}<\/th>/);
  assert.match(reportTable, /<td style="\$\{style\}">\$\{escapeReportHtml\(v\)\}<\/td>/);
  assert.match(instructorPage, /생성일: \$\{escapeReportHtml\(generatedAt\.toLocaleString\('ko-KR'\)\)\}/);

  const authProvider = fs.readFileSync(new URL('../components/AuthProvider.tsx', import.meta.url), 'utf8');
  assert.match(authProvider, /consecutiveRoleFailures/);
  assert.match(authProvider, /response\.status === 401 \|\| response\.status === 403/);

  const dockerfile = fs.readFileSync(new URL('../python-server/Dockerfile', import.meta.url), 'utf8');
  assert.match(dockerfile, /"--workers",\s*"1"/);

  const deploySh = fs.readFileSync(new URL('../python-server/deploy.sh', import.meta.url), 'utf8');
  assert.match(deploySh, /^#!\/bin\/bash\r?\nset -euo pipefail/m);

  const pyApp = fs.readFileSync(new URL('../python-server/app.py', import.meta.url), 'utf8');
  assert.match(pyApp, /def _safe_temp_video_path\(/);
  assert.match(pyApp, /def _tracking_workers\(/);
  assert.match(pyApp, /if data\.get\("isAdmin"\) is not True:/);
});
