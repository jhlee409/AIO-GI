import * as privateUpload from '../lib/private-upload.ts';
import * as queuePolicy from '../lib/emt-queue-policy.ts';
import * as reportAccess from '../lib/emt-report-access.ts';
import * as errorHandler from '../lib/error-handler.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import sharp from 'sharp';
import ts from 'typescript';

const quiet = { log() {}, error() {}, warn() {}, time() {}, timeEnd() {} };
const env = { EMT_IMAGE_VALIDATION_SECRET: 'test-only-image-validation-key-not-for-production' };
function load(relative, imports, globals = {}) {
  const text = fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
  const exports = {};
  const js = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText;
  vm.runInNewContext(js, { exports, require: name => { if (name === '@/lib/error-handler') return errorHandler; assert.ok(name in imports, name); return imports[name]; },
    Buffer, process: { env }, console: quiet, Date, Set, Map, Error, SyntaxError, TypeError,
    Blob, File, FormData, Response, Request, Uint8Array, ...globals });
  return exports;
}
const policy = load('../lib/emt-image-policy.ts', {});
const checker = load('../lib/emt-image-check.ts', {
  'node:crypto': crypto, 'node:zlib': zlib, sharp, './emt-image-policy': policy,
});
const context = { uid: 'image-fixture-uid', version: 'EMT', count: 62,
  videoPath: 'Simulator_training/EMT/EMT_result/F1-Learner-EMT-123.mp4' };
const sessionId = '00000000-0000-4000-8000-000000000001';
const now = 1000000;

test('Hosting SSR deployment binds the image validation key from Secret Manager', () => {
  const config = JSON.parse(fs.readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'));
  const hosting = (Array.isArray(config.hosting) ? config.hosting : [config.hosting]).find(site => site.source === '.');
  assert.ok(hosting?.frameworksBackend?.secrets?.includes('EMT_IMAGE_VALIDATION_SECRET'));
});

async function photo(seed = 0, options = {}) {
  const width = 640, height = 480, data = Buffer.alloc(width * height * 3);
  function rect(x0, y0, w, h, colour) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const p = (y * width + x) * 3; data[p] = data[p + 1] = data[p + 2] = colour;
    }
  }
  // Synthetic fixed labels and identifiers: no patient information is used.
  rect(38, 30, 54, 14, 230); rect(38, 56, 38, 7, 230);
  rect(38, 95, 65, 8, 230); rect(38, 115, 68, 8, 230);
  rect(38, 294, 84, 10, 230); rect(38, 316, 84, 8, 230);
  rect(38, 414, 76, 9, 230); rect(38, 434, 76, 9, 230);
  // Date/time/SCV and the blinking square may change between frames.
  rect(38, 152, 40 + seed % 45, 10, 230); rect(38, 176, 30 + seed % 50, 9, 230);
  rect(38, 216, 45 + seed % 15, 9, 230); rect(130, 39, 7, 7, seed % 2 ? 255 : 70);
  for (let y = 35; y < 443; y++) for (let x = 200; x < 600; x++) {
    const p = (y * width + x) * 3;
    data[p] = (x + seed * 11) % 251; data[p + 1] = (y + seed * 13) % 253; data[p + 2] = (x + y + seed * 17) % 255;
  }
  if (options.identity) rect(100, 36, 8, 9, 255);
  if (options.device) rect(75, 294, 8, 10, 0);
  if (options.border) rect(143, 300, 15, 40, 250);
  if (options.edgeNoise) rect(38, 30, 54, 1, 130);
  return sharp(data, { raw: { width, height, channels: 3 } }).png({ compressionLevel: options.compression ?? 6 }).toBuffer();
}
let validImages;
async function fingerprints() {
  validImages ||= Promise.all(Array.from({ length: 62 }, (_, i) => photo(i).then(checker.fingerprintEmtImage)));
  return validImages;
}
function batches(images, selected = context, at = now, session = sessionId) {
  return Array.from({ length: Math.ceil(images.length / 4) }, (_, i) => checker.createEmtImageBatchReceipt(
    selected, session, i * 4, images.slice(i * 4, i * 4 + 4), at));
}
const rule = error => error?.message === policy.EMT_IMAGE_RULE_MESSAGE && error?.code === policy.EMT_IMAGE_RULE_CODE;

test('62 genuine distinct views pass despite changing time, SCV and a blinking indicator', async () => {
  const images = await fingerprints();
  const receipt = checker.finalizeEmtImageReceipts(batches(images), context, now + 1000);
  const summary = checker.verifyEmtImageSubmission(receipt, context, now + 2000);
  assert.equal(summary.count, 62); assert.equal(summary.policyId, policy.EMT_IMAGE_POLICY_ID);
  assert.equal(summary.sessionId, sessionId);
  assert.equal(JSON.stringify(summary).includes('informationBits'), false, 'Job stores no information bitmap');
});

test('EMT-L uses the same image rules with its own submission context', async () => {
  const images = (await fingerprints()).slice(0, 45), light = { ...context, version: 'EMT-L', count: 45 };
  const receipt = checker.finalizeEmtImageReceipts(batches(images, light), light, now);
  assert.equal(checker.verifyEmtImageSubmission(receipt, light, now).count, 45);
  assert.throws(() => checker.verifyEmtImageSubmission(receipt, context, now), rule);
});

test('renamed/copied photos and copies with changed clocks fail across separate batches', async () => {
  const images = [...await fingerprints()]; images[61] = images[0];
  assert.throws(() => checker.finalizeEmtImageReceipts(batches(images), context, now), rule);
  const a = await checker.fingerprintEmtImage(await photo(5, { compression: 0 }));
  const b = await checker.fingerprintEmtImage(await photo(5, { compression: 9 }));
  assert.equal(a.viewport, b.viewport, 'PNG encoding/file metadata does not conceal a copy');
});

test('a different patient identifier or device text fails with exactly the same public reason', async () => {
  for (const option of [{ identity: true }, { device: true }]) {
    const images = [...await fingerprints()]; images[45] = await checker.fingerprintEmtImage(await photo(99, option));
    assert.throws(() => checker.finalizeEmtImageReceipts(batches(images), context, now), rule);
  }
});

test('only the defined photo border/status/time areas and one-pixel glyph-edge noise are ignored', async () => {
  const a = await checker.fingerprintEmtImage(await photo(0));
  const b = await checker.fingerprintEmtImage(await photo(1, { border: true, edgeNoise: true }));
  assert.equal(checker.matchesEmtFixedInformation(a, b), true);
  assert.notEqual(a.viewport, b.viewport);
  const changed = await checker.fingerprintEmtImage(await photo(2, { identity: true }));
  assert.equal(checker.matchesEmtFixedInformation(a, changed), false);
});

test('forged, expired, cross-user, cross-video and incomplete receipts cannot authorize a job', async () => {
  const images = await fingerprints(), receipts = batches(images);
  const cert = checker.finalizeEmtImageReceipts(receipts, context, now);
  assert.throws(() => checker.verifyEmtImageSubmission(cert, { ...context, uid: 'other' }, now), rule);
  assert.throws(() => checker.verifyEmtImageSubmission(cert, { ...context, videoPath: context.videoPath + '2' }, now), rule);
  assert.throws(() => checker.verifyEmtImageSubmission(cert, context, now + 30 * 60 * 1000), rule);
  assert.throws(() => checker.verifyEmtImageSubmission('e30.invalid', context, now), rule);
  assert.throws(() => checker.verifyEmtImageSubmission(receipts[0], context, now), rule);
  assert.throws(() => checker.finalizeEmtImageReceipts(receipts.slice(1), context, now), rule);
  assert.throws(() => checker.finalizeEmtImageReceipts([...receipts, receipts[0]], context, now), rule);
  const other = [...receipts]; other[0] = checker.createEmtImageBatchReceipt(context,
    '00000000-0000-4000-8000-000000000002', 0, images.slice(0, 4), now);
  assert.throws(() => checker.finalizeEmtImageReceipts(other, context, now), rule);
  const tampered = cert.slice(0, -2) + (cert.at(-2) === 'A' ? 'B' : 'A') + cert.at(-1);
  assert.throws(() => checker.verifyEmtImageSubmission(tampered, context, now), rule);
});

test('malformed/truncated images, non-PNG transport and decompression bombs fail closed', async () => {
  await assert.rejects(checker.fingerprintEmtImage(Buffer.from('not an image')), rule);
  const png = await photo(1);
  await assert.rejects(checker.fingerprintEmtImage(png.subarray(0, 50)), rule);
  const images = [...await fingerprints()];
  images[10] = { ...images[10], informationBits: zlib.deflateRawSync(Buffer.alloc(1000000)).toString('base64url') };
  assert.throws(() => checker.finalizeEmtImageReceipts(batches(images), context, now), rule);
});

class FakeNextResponse {
  constructor(body, options = {}) { this.body = body; this.status = options.status || 200; this.headers = options.headers; }
  static json(body, options) { return new FakeNextResponse(body, options); }
}
function imageRoute(admin = false, authenticated = true) {
  return load('../app/api/emt-image-check/route.ts', {
    'next/server': { NextResponse: FakeNextResponse },
    '@/lib/api-auth': { withTrainingCycleWrite: action => action(), requireUser: async () => authenticated ? { uid: context.uid, email: 'learner@example.test' } : new FakeNextResponse({}, { status: 401 }) },
    '@/lib/auth-server': { isAdminEmail: async () => admin },
    '@/lib/emt-image-check': checker, '@/lib/emt-image-policy': policy,
  });
}

test('authenticated image API processes actual PNG pixels, limits requests and exposes no failure detail', async () => {
  const form = new FormData(); form.set('version', 'EMT'); form.set('count', '62'); form.set('start', '0');
  form.set('sessionId', sessionId); form.set('videoPath', context.videoPath);
  form.append('images', new File([await photo(0)], 'renamed.bmp', { type: 'image/png' }));
  const reply = await imageRoute().POST(new Request('https://fixture.test/api/emt-image-check', { method: 'POST', body: form }));
  assert.equal(reply.status, 200); assert.equal(typeof reply.body.receipt, 'string');
  const unauthenticated = await imageRoute(false, false).POST({}); assert.equal(unauthenticated.status, 401);
  const oversized = await imageRoute().POST({ headers: new Headers({ 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(7 * 1024 * 1024) }) });
  assert.equal(oversized.status, 422);
  assert.deepEqual(JSON.parse(JSON.stringify(oversized.body)), { success: false, analysisPassed: false,
    code: policy.EMT_IMAGE_RULE_CODE, error: policy.EMT_IMAGE_RULE_MESSAGE });
});

test('normal count limits and admin review are server-authoritative, never taken from an isAdmin body flag', async () => {
  const body = { version: 'EMT', count: 1, videoPath: context.videoPath, receipts: [], isAdmin: true };
  const r = await imageRoute().POST(new Request('https://fixture.test/api/emt-image-check', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  assert.equal(r.status, 422); assert.equal(r.body.error, policy.EMT_IMAGE_RULE_MESSAGE);
});

test('the job API requires the real server certificate and creates only one job for a replay', async () => {
  const images = await fingerprints();
  const current = Date.now();
  const cert = checker.finalizeEmtImageReceipts(batches(images, context, current), context, current);
  const jobs = new Map(), dispatched = new Set(); let calls = 0;
  const api = load('../app/api/emt-upload/route.ts', {
    '@/lib/private-upload': {
      UploadAccessError: privateUpload.UploadAccessError,
      getOwnedUpload:async(_db,id)=>({id,path:context.videoPath}),
      ensureEmtAnalysisRead:async()=> '123',
      claimPrivateUpload:async(_db,_bucket,id,_access,_scope,claim,path)=>({id,path,claim,generation:'123'}),
      cancelPrivateUpload:async()=>{},finishPrivateUpload:async()=>{},deleteUploadObject:async()=>{},
    },
    'next/server': { NextResponse: FakeNextResponse }, '@/lib/emt-image-check': checker, '@/lib/emt-image-policy': policy,
    '@/lib/api-auth': { withTrainingCycleWrite: action => action(), requireUser: async () => ({ uid: context.uid, email: 'learner@example.test' }) },
    '@/lib/auth-server': { readAdministratorDirectory:async()=>[],administratorRole:()=>null },
    '@/lib/verified-user-profile': { getVerifiedUserProfile: async () => ({ position: 'F1', name: 'Learner', hospital: 'Fixture' }) },
    '@/lib/firebase-admin': {
      getAdminStorage: () => ({ bucket: () => ({ file: () => ({ exists: async () => [true] }) }) }),
      getAdminDb: () => ({ collection: () => ({ doc: id => ({
        create: async data => { if (jobs.has(id)) throw { code: 6 }; jobs.set(id, data); },
        get: async () => ({ data: () => jobs.get(id) }), update: async () => {},
      }) }) }),
    },
    'node:crypto': crypto, '@/lib/emt-queue-policy': queuePolicy,
    '@/lib/emt-cloud-tasks': { getEmtQueueMode: () => 'cloud' },
    '@/lib/training-cycle': { readTrainingCycle: async () => ({ cycleId: 'fixture-cycle' }) },
    '@/lib/emt-job-worker': { dispatchEmtJob: async (_db,id) => {
      if (!dispatched.has(id)) { dispatched.add(id); calls++; }
    } },
    os: { tmpdir: () => '/tmp' },
  });
  const request = validation => ({ json: async () => ({ version: 'EMT', imageCount: 62, uploadId:'fixture-upload', videoPath: context.videoPath,
    userEmail: 'learner@example.test', imageValidation: validation }) });
  const bad = await api.POST(request('forged'));
  assert.equal(bad.status, 422); assert.equal(bad.body.error, policy.EMT_IMAGE_RULE_MESSAGE);
  assert.equal(jobs.size, 0); assert.equal(calls, 0);
  const good = await api.POST(request(cert)); assert.equal(good.status, 200);
  const repeated = await api.POST(request(cert)); assert.equal(repeated.status, 200);
  assert.equal(good.body.jobId, repeated.body.jobId); assert.equal(jobs.size, 1); assert.equal(calls, 1);
});

test('the processor cannot analyze a positive image count without trusted validation metadata', async () => {
  let calls = 0, saved = 0;
  const api = load('../lib/emt-processor.ts', {
    '@/lib/emt-report-access': reportAccess,
    '@/lib/private-upload': privateUpload,
    '@/lib/owned-learning-log': {writeOwnedLearningLog:async(bucket,name,_prefix,_email,buffer)=>{
        await bucket.file('log/'+name).save(buffer);return 'log/'+name;
    }},
    './training-cycle.ts': { withCycleWriteLease: (_db, action) => action() },
    '@/lib/emt-image-policy': policy,
    '@/lib/firebase-admin': { getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: async () => {} }) }) }),
      getAdminStorage: () => ({ bucket: () => ({ file: () => ({ save: async () => { saved++; } }) }) }) },
    '@/lib/emt-analysis': { analyzeVideoWithPython: async () => { calls++; }, analyzeVideoWithPythonEMTL: async () => { calls++; } },
    '@/lib/instructor-utils': {}, '@/lib/auth-server': { isAdminEmail: async () => false },
  });
  const result = await api.processEmtJob('fixture', { videoPath: context.videoPath, imageCount: 62,
    userEmail: 'learner@example.test', position: 'F1', name: 'Learner', hospital: 'Fixture', version: 'EMT' });
  assert.equal(result.analysisPassed, false); assert.equal(result.imageRulesPassed, false);
  assert.equal(result.analysisMessage, policy.EMT_IMAGE_RULE_MESSAGE); assert.equal(calls, 0); assert.equal(saved, 0);
  for (const name of ['analysisScore', 'videoDuration', 'reportUrl', 'instructors']) assert.notEqual(result[name], undefined);
});

test('client image transport completes the real batch/finalize API without uploading a video', async () => {
  const client = load('../lib/emt-image-upload.ts', { './emt-image-policy': policy }, { crypto });
  const files = await Promise.all(Array.from({ length: 62 }, async (_, i) => new File([await photo(i)], `photo-${i}.bmp`, { type: 'image/png' })));
  const calls = [], progress = [];
  const fetcher = async (url, init) => {
    calls.push(url);
    const reply = await imageRoute().POST(new Request('https://fixture.test' + url, init));
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } });
  };
  const certificate = await client.checkEmtImages(files, 'EMT', context.videoPath, fetcher, done => progress.push(done));
  assert.equal(checker.verifyEmtImageSubmission(certificate, context).count, 62);
  assert.equal(progress.at(-1), 62); assert.equal(calls.length, 17);
  assert.ok(calls.every(url => url === '/api/emt-image-check'));
  files[61] = new File([files[0]], 'copied-with-a-new-name.bmp', { type: 'image/png' });
  await assert.rejects(client.checkEmtImages(files, 'EMT', context.videoPath, fetcher, () => {}), rule);
});

test('actual submission handler displays only the rule message and never uploads/completes after image failure', async () => {
  const source = fs.readFileSync(new URL('../app/(public)/courses/[category]/page.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('page.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let declaration;
  function find(n) { if (ts.isVariableDeclaration(n) && n.name.getText(sf) === 'handleEmtUpload') declaration = n; ts.forEachChild(n, find); }
  find(sf); assert.ok(declaration);
  const code = ts.transpileModule('const ' + declaration.getText(sf) + '; exports.run=handleEmtUpload;', {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {}, updates = [], alerts = [], attempts = [];
  const globals = {
    exports, console: quiet, Error, Date, Promise,
    user: { email: 'learner@example.test' }, userProfile: { position: 'F1', name: 'Learner', hospital: 'Fixture' },
    emtVersion: 'EMT', role: 'user',
    emtUploadFiles: [new File(['fixture'], 'v.mp4', { type: 'video/mp4' }), ...Array.from({ length: 62 }, () => new File(['fixture'], 'p.bmp', { type: 'image/png' }))],
    requestPrivateUpload:async()=>({uploadId:'fixture',path:context.videoPath}),
    uploadPrivateFile:async()=>{throw new Error('Video must not upload after failed image checks');},
    cancelPrivateFile:async()=>{},
    checkEmtImages: async () => { throw new policy.EmtImageRuleViolation(); },
    authenticatedFetch: () => { throw new Error('Job request must not run'); },
    getErrorDetails: errorHandler.getErrorDetails,
    isEmtImageRuleViolation: policy.isEmtImageRuleViolation, EMT_IMAGE_RULE_MESSAGE: policy.EMT_IMAGE_RULE_MESSAGE,
    EMT_IMAGE_RULE_CODE: policy.EMT_IMAGE_RULE_CODE, EmtImageRuleViolation: policy.EmtImageRuleViolation,
    recordLearningLogAttempt: value => attempts.push(value), alert: value => alerts.push(value),
    require: name => { throw new Error('Storage import must not run: ' + name); },
  };
  function setters(n) { if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^set[A-Z]/.test(n.expression.text)) {
    const name = n.expression.text; globals[name] = (...args) => updates.push({ name, args });
  } ts.forEachChild(n, setters); }
  setters(declaration);
  vm.runInNewContext(code, globals); await exports.run();
  assert.deepEqual(alerts, [policy.EMT_IMAGE_RULE_MESSAGE]);
  assert.ok(updates.some(u => u.name === 'setEmtImageRuleFailed' && u.args[0] === true));
  assert.ok(attempts.every(a => a.completedLocally === false));
});
