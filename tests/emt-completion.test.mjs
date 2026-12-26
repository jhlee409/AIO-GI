import * as privateUpload from '../lib/private-upload.ts';
import * as ownedLogs from '../lib/owned-learning-log.ts';
import * as reportAccess from '../lib/emt-report-access.ts';
import * as errorHandler from '../lib/error-handler.ts';
import * as imagePolicy from '../lib/emt-image-policy.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(relativePath, imports) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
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
    Buffer,
    console: { log() {}, time() {}, timeEnd() {}, error() {} },
  });
  return exports;
}

const key = 'log/F1-Learner-EMT';
const email = 'learner@example.test';

test('EMT and EMT-L pass write the same completion while failing leaves the pass intact', async () => {
  const saved = new Map();
  const versions = [];
  let passed = true;
  const bucket = {
    async getFiles() { return [[]]; },
    file(path) {
      return {
        async save(contents) { saved.set(path, contents.toString('utf8')); },
        async getSignedUrl() { return ['https://fixture.test/result']; },
        async delete() { saved.delete(path); },
      };
    },
  };
  const { processEmtJob } = load('../lib/emt-processor.ts', {
    '@/lib/emt-report-access': reportAccess,
    '@/lib/private-upload': privateUpload,
    '@/lib/owned-learning-log': {writeOwnedLearningLog:async(bucket,name,_prefix,_email,buffer)=>{
        await bucket.file('log/'+name).save(buffer);return 'log/'+name;
    }},
    './training-cycle.ts': { withCycleWriteLease: (_db, action) => action() },
    '@/lib/emt-image-policy': imagePolicy,
    '@/lib/firebase-admin': {
      getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: async () => {} }) }) }),
      getAdminStorage: () => ({ bucket: () => bucket }),
    },
    '@/lib/emt-analysis': {
      async analyzeVideoWithPython() { versions.push('EMT'); return { passed, duration: 310, score: 1 }; },
      async analyzeVideoWithPythonEMTL() { versions.push('EMT-L'); return { passed, duration: 205, score: 1 }; },
      createEvaluationReport: () => 'Evaluation fixture',
    },
    '@/lib/instructor-utils': { findSimulatorResultRecipients: async () => [] },
    '@/lib/auth-server': { isAdminEmail: async () => false },
  });
  const job = {
    videoPath: 'Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.mp4',
    imageCount: 64,
    imageValidation: { policyId: imagePolicy.EMT_IMAGE_POLICY_ID, count: 64 },
    userEmail: email,
    position: 'F1',
    name: 'Learner',
    hospital: 'Fixture',
  };
  assert.equal((await processEmtJob('standard', { ...job, version: 'EMT' })).analysisPassed, true);
  assert.match(saved.get(key), /Version: EMT\nResult: Pass/);
  saved.delete(key);
  assert.equal((await processEmtJob('light', { ...job, imageCount: 45, imageValidation: { policyId: imagePolicy.EMT_IMAGE_POLICY_ID, count: 45 }, version: 'EMT-L' })).analysisPassed, true);
  assert.match(saved.get(key), /Version: EMT-L\nResult: Pass/);
  const savedPass = saved.get(key);
  passed = false;
  assert.equal((await processEmtJob('retake', { ...job, imageCount: 45, imageValidation: { policyId: imagePolicy.EMT_IMAGE_POLICY_ID, count: 45 }, version: 'EMT-L' })).analysisPassed, false);
  assert.deepEqual(versions, ['EMT', 'EMT-L', 'EMT-L']);
  assert.deepEqual([...saved.keys()].filter(path => path.startsWith('log/')), [key]);
  assert.equal(saved.get(key), savedPass);
});

test('learning review accepts a legacy EMT-L pass for the shared key and checks ownership', async () => {
  const saved = new Map();
  const POST = load('../app/api/learning/logout-status/route.ts', {
    '@/lib/owned-learning-log': ownedLogs,
    'next/server': { NextResponse: Object.assign(class {}, { json: body => body }) },
    '@/lib/api-auth': { requireUser: async () => ({ uid: 'fixture-uid', email }) },
    '@/lib/firebase-admin': {
      getAdminAuth: () => ({ verifyIdToken: async () => ({ uid: 'fixture-uid', email }) }),
      getAdminStorage: () => ({
        bucket: () => ({ file: path => ({
          exists: async () => [saved.has(path)],
          download: async () => [Buffer.from(saved.get(path))],
        }) }),
      }),
    },
    '@/lib/learning-review-status': {},
    '@/lib/egd-completion': { EGD_LOG_PREFIX: 'log_EGD_Lesion_Dx/' },
    '@/lib/egd-completion-storage': {},
  }).POST;
  const state = async (path = key) => (await POST({
    headers: new Headers({ Authorization: 'Bearer fixture-token' }),
    json: async () => ({ attempts: [{ key: path, email, label: 'EMT', kind: 'log', completedLocally: false }] }),
  })).results[0].state;

  assert.equal(await state(), 'incomplete');
  saved.set(key + '-L', 'Email: ' + email + '\nResult: Fail');
  assert.equal(await state(), 'incomplete');
  saved.set(key + '-L', 'Email: other@example.test\nResult: Pass');
  assert.equal(await state(), 'incomplete');
  saved.set(key + '-L', 'Email: ' + email + '\nResult: Pass');
  assert.equal(await state(), 'complete');
  saved.delete(key + '-L');
  saved.set(key, 'Email: ' + email + '\nVersion: EMT-L\nResult: Pass');
  assert.equal(await state(key + '-L'), 'complete');
});
