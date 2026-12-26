import * as privateUpload from '../lib/private-upload.ts';
import * as reportAccess from '../lib/emt-report-access.ts';
import * as errorHandler from '../lib/error-handler.ts';
import * as imagePolicy from '../lib/emt-image-policy.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(relative, imports, extra = {}) {
  const source = fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === '@/lib/error-handler') return errorHandler;
      assert.ok(Object.hasOwn(imports, name), 'Unexpected dependency: ' + name);
      return imports[name];
    },
    console: { log() {}, time() {}, timeEnd() {}, error() {}, warn() {} },
    Buffer, ...extra,
  });
  return exports;
}

function analysis(payload, status = 200) {
  const calls = [];
  const exports = load('../lib/emt-analysis.ts', { sharp: {}, 'fs/promises': {} }, {
    process: { env: { EMT_ANALYSIS_SERVICE_URL: 'https://analysis.example.test', FIREBASE_STORAGE_BUCKET: 'fixture-bucket' } },
    async fetch(url, options) {
      calls.push({ url, options, body: JSON.parse(options.body) });
      return { ok: status === 200, status, statusText: 'Fixture', json: async () => payload, text: async () => JSON.stringify(payload) };
    },
    AbortController, setTimeout, clearTimeout,
  });
  return { ...exports, calls };
}

const cutoff = 18.410575358114013;
const profile = {
  method: 'roll_abs_rate_p95', analysisProfileId: 'emt-roll-p95-60hz-v1',
  rollAbsRateP95MinDegPerSecond: cutoff, targetAnalysisHz: 60, analysisHz: 60,
  trackingMethod: 'whole_view_similarity', trackedLinks: 17019, totalLinks: 18896,
  validTrackingFraction: 17019 / 18896, quantileMethod: 'linear', includesStillPairs: true,
};

for (const [label, value, hz] of [
  ['pass', 21.179300523841192, 60], ['fail', 17.544207478174307, 30],
  ['inclusive boundary', cutoff, 60], ['zero', 0, 24],
]) {
  test(`EMT ${label} forwards the frozen P95 and native sampling without a CSV request`, async () => {
    const payload = { ...profile, analysisHz: hz, rollAbsRateP95: value,
      passed: value >= cutoff, score: value - cutoff, duration: 310, message: 'P95 result',
      detectedFrames: 17019, totalFrames: 18897 };
    const api = analysis(payload);
    const result = await api.analyzeVideoWithPython('/tmp/ignored-local.avi', '/tmp/ignored.csv', 'selected/clip.avi', '/tmp/ignored-reference.csv', false, 'EMT');
    assert.equal(result.passed, payload.passed);
    assert.equal(result.score, payload.score);
    for (const key of [...Object.keys(profile), 'rollAbsRateP95']) assert.equal(result[key], payload[key], key);
    assert.equal(result.meanG, undefined);
    assert.equal(result.stdG, undefined);
    assert.equal(api.calls[0].url, 'https://analysis.example.test/analyze');
    assert.deepEqual(api.calls[0].body, { bucketName: 'fixture-bucket', videoPath: 'selected/clip.avi', isAdmin: false });
  });
}

test('EMT rejects stale SVM, changed threshold and non-finite P95/score before accepting a verdict', async () => {
  const valid = { ...profile, rollAbsRateP95: 20, score: 20 - cutoff, passed: true, duration: 310, message: 'P95 result' };
  for (const payload of [
    { score: 1, passed: true, duration: 310, meanG: 1, stdG: 1 },
    { ...valid, rollAbsRateP95MinDegPerSecond: 0 },
    { ...valid, rollAbsRateP95: Infinity }, { ...valid, score: NaN },
    { ...valid, passed: undefined }, { ...valid, message: undefined },
    { ...valid, duration: 0 }, { ...valid, rollAbsRateP95: -1 },
  ]) {
    await assert.rejects(analysis(payload).analyzeVideoWithPython('', '', 'selected/clip.avi'), /판정 프로필/);
  }
});

test('EMT preserves server duration rejection and rejects a local video path without fetching', async () => {
  await assert.rejects(analysis({ error: '동영상의 길이가 5분에서 5분30초를 벗어납니다.' }, 400)
    .analyzeVideoWithPython('', '', 'selected/short.avi'), /동영상의 길이가/);
  const api = analysis({});
  await assert.rejects(api.analyzeVideoWithPython('', '', '/tmp/local.avi'), /Invalid video path/);
  assert.equal(api.calls.length, 0);
});

test('P95 processor result, passing report and completion log retain the current metric without invented Mean/Std G', async () => {
  const payload = { ...profile, rollAbsRateP95: cutoff, score: 0, passed: true, duration: 310,
    message: '영상 회전속도 P95 18.410575°/초 (기준 18.410575°/초 이상)\n점수 0 · PASS' };
  const saved = new Map();
  let emtRequest;
  const result = await load('../lib/emt-processor.ts', {
    '@/lib/emt-report-access': reportAccess,
    '@/lib/private-upload': privateUpload,
    '@/lib/owned-learning-log': {writeOwnedLearningLog:async(bucket,name,_prefix,_email,buffer)=>{
        await bucket.file('log/'+name).save(buffer);return 'log/'+name;
    }},
    './training-cycle.ts': { withCycleWriteLease: (_db, action) => action() },
    '@/lib/emt-image-policy': imagePolicy,
    '@/lib/emt-image-check': { verifyEmtImageSubmission: () => ({ policyId: imagePolicy.EMT_IMAGE_POLICY_ID, count: 64, sessionId: 'fixture', checkedAt: 1, digest: 'fixture' }), emtImageJobId: () => 'emt-fixture', EmtImageCheckUnavailable: class extends Error {} },
    '@/lib/firebase-admin': {
      getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: async () => {} }) }) }),
      getAdminStorage: () => ({ bucket: () => ({
        getFiles: async () => [[]],
        file: path => ({ save: async data => saved.set(path, data.toString('utf8')), getSignedUrl: async () => ['https://fixture.test/report'] }),
      }) }),
    },
    '@/lib/emt-analysis': {
      async analyzeVideoWithPython(...args) { emtRequest = args; return payload; },
      analyzeVideoWithPythonEMTL: async () => { throw new Error('Wrong endpoint'); },
      createEvaluationReport: analysis({}).createEvaluationReport,
    },
    '@/lib/instructor-utils': { findSimulatorResultRecipients: async () => [] },
    '@/lib/auth-server': { isAdminEmail: async () => false },
  }).processEmtJob('p95-fixture', {
    videoPath: 'Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.avi', imageCount: 64, imageValidation: { policyId: imagePolicy.EMT_IMAGE_POLICY_ID, count: 64 },
    userEmail: 'learner@example.test', position: 'F1', name: 'Learner', hospital: 'Fixture', version: 'EMT',
  });
  assert.equal(result.success, true);
  assert.equal(result.analysisPassed, true);
  assert.equal(result.analysisScore, 0);
  assert.equal(Object.hasOwn(result, 'meanG'), false);
  assert.equal(Object.hasOwn(result, 'stdG'), false);
  assert.equal(emtRequest[3], undefined, 'Archived CSV is not a scoring input');
  for (const key of [...Object.keys(profile), 'rollAbsRateP95']) assert.equal(result[key], payload[key], key);
  const report = saved.get('Simulator_training/EMT/EMT_result/F1-Learner-EMT_result.txt');
  assert.match(report, /영상 회전속도 P95 18\.410575°\/초/);
  assert.doesNotMatch(report, /Mean G|Std G|SVM/);
  const log = saved.get('log/F1-Learner-EMT');
  assert.match(log, /Version: EMT\nResult: Pass/);
  assert.match(log, /Analysis Profile: emt-roll-p95-60hz-v1/);
  assert.match(log, /Roll absolute rate P95: 18\.410575358114013 degrees\/second/);
  assert.doesNotMatch(log, /Mean G|Std G/);
});

test('archived SVM report values remain readable when no current analysis log is provided', () => {
  const report = analysis({}).createEvaluationReport('F1', 'Legacy', 'Fixture', 'legacy@example.test', 310, 64, 'Pass', 0.1, 2, 3, 'N/A', []);
  assert.match(report, /Mean G \(평균 이동 거리\): 2\.0000/);
  assert.match(report, /Std G \(이동 거리 표준편차\): 3\.0000/);
});

test('job completion persists P95/profile, zero and false metadata without undefined legacy fields', async () => {
  const payload = { ...profile, success: true, analysisPassed: true, analysisScore: 0,
    analysisMessage: 'P95 boundary result', videoDuration: 310, rollAbsRateP95: cutoff,
    trackedLinks: 0, totalLinks: 0, validTrackingFraction: 0, includesStillPairs: false,
    meanG: undefined, stdG: undefined, reportUrl: 'https://fixture.test/report', instructors: [] };
  let persisted;
  let complete;
  const completed = new Promise(resolve => { complete = resolve; });
  class FakeNextResponse {
    constructor(body, options = {}) { this.body = body; this.status = options.status ?? 200; }
    static json(body, options) { return new FakeNextResponse(body, options); }
  }
  function noUndefined(value) {
    assert.notEqual(value, undefined);
    if (value && typeof value === 'object') for (const item of Object.values(value)) noUndefined(item);
  }
  const api = load('../app/api/emt-upload/route.ts', {
    '@/lib/private-upload': {
      UploadAccessError: privateUpload.UploadAccessError,
      getOwnedUpload:async(_db,id)=>({id,path:'Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.avi'}),
      ensureEmtAnalysisRead:async()=> '123',
      claimPrivateUpload:async(_db,_bucket,id,_access,_scope,claim,path)=>({id,path,claim,generation:'123'}),
      cancelPrivateUpload:async()=>{},finishPrivateUpload:async()=>{},deleteUploadObject:async()=>{},
    },
    '@/lib/emt-image-policy': imagePolicy,
    '@/lib/emt-image-check': { verifyEmtImageSubmission: () => ({ policyId: imagePolicy.EMT_IMAGE_POLICY_ID, count: 64, sessionId: 'fixture', checkedAt: 1, digest: 'fixture' }), emtImageJobId: () => 'emt-fixture', EmtImageCheckUnavailable: class extends Error {} },
    'next/server': { NextResponse: FakeNextResponse },
    '@/lib/firebase-admin': {
      getAdminDb: () => ({ collection: () => ({ doc: () => ({
        set: async value => noUndefined(value),
        create: async value => noUndefined(value),
        update: async value => { noUndefined(value); persisted = value; complete(); },
      }) }) }),
      getAdminStorage: () => ({ bucket: () => ({ file: () => ({ exists: async () => [true] }) }) }),
    },
    '@/lib/emt-processor': { processEmtJob: async () => payload },
    '@/lib/auth-server': { isAdminEmail: async () => false },
    '@/lib/api-auth': { withTrainingCycleWrite: action => action(), requireUser: async () => ({ uid: 'fixture-uid', email: 'learner@example.test' }) },
    '@/lib/verified-user-profile': { getVerifiedUserProfile: async () => ({ position: 'F1', name: 'Learner', hospital: 'Fixture' }) },
    os: { tmpdir: () => '/tmp' },
  });
  const response = await api.POST({ json: async () => ({
    videoPath: 'Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.avi',
    imageCount: 64, uploadId:'fixture-upload', userEmail: 'learner@example.test', version: 'EMT',
  }) });
  assert.equal(response.status, 200);
  await completed;
  assert.equal(persisted.status, 'completed');
  assert.equal(persisted.result.analysisScore, 0);
  assert.equal(Object.hasOwn(persisted.result, 'meanG'), false);
  assert.equal(Object.hasOwn(persisted.result, 'stdG'), false);
  for (const key of [...Object.keys(profile), 'rollAbsRateP95']) assert.equal(persisted.result[key], payload[key], key);
});
