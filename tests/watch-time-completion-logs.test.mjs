import * as ownedLogs from '../lib/owned-learning-log.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as video from '../lib/verified-video-watch.ts';

function loadTypeScript(path, imports = {}, Clock = Date) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const moduleStub = { exports: {} };
  vm.runInNewContext(compiled.outputText, {
    exports: moduleStub.exports,
    module: moduleStub,
    require: name => imports[name],
    console: { log() {}, error() {} },
    Buffer,
    Date: Clock,
  });
  return moduleStub.exports;
}

const watchTime = loadTypeScript('../lib/report-watch-time.ts');


function fixture() {
  const logs = new Map(), records = new Map();
  let now = 1000, profile = { position: 'F2', name: 'Learner', hospital: 'AMC' }, admin = false;
  let documentReads = 0, durationReads = 0, onDuration = null;
  class Clock extends Date { static now() { return now; } }
  class NextResponse { static json(body, options) { return { body, status: options?.status || 200 }; } }
  const doc = key => ({
    key, get: async () => { documentReads++; return { data: () => records.get(key) }; },
    update: async changes => Object.assign(records.get(key), changes),
  });
  const db = {
    collection: () => ({ doc }),
    runTransaction: async fn => fn({ get: ref => ref.get(), set: (ref, data) => records.set(ref.key, data) }),
  };
  const route = loadTypeScript('../app/api/video/watch-time/route.ts', {
    '@/lib/owned-learning-log': ownedLogs,
    'next/server': { NextResponse },
    '@/lib/api-auth': { withTrainingCycleWrite: action => action(), requireUser: async () => ({ uid: 'uid', email: 'learner@example.com' }) },
    '@/lib/verified-user-profile': { getVerifiedUserProfile: async () => profile },
    '@/lib/auth-server': { isAdminEmail: async () => admin },
    '@/lib/report-watch-time': watchTime,
    '@/lib/verified-video-watch': { ...video, readTrustedVideoDuration: async () => {
      durationReads++; return onDuration ? onDuration() : { duration: 100, generation: 42 };
    } },
    '@/lib/firebase-admin': { getAdminDb: () => db, getAdminStorage: () => ({ bucket: () => ({
      name: 'fixture-bucket', file: key => ({
        exists: async () => [logs.has(key)], download: async () => [Buffer.from(logs.get(key))], save: async content => { logs.set(key, content.toString('utf8')); },
      }),
    }) }) },
  }, Clock);
  const post = (path, title, category, watchedTime, extra = {}) => route.POST({ json: async () => ({
    email: 'learner@example.com', position: 'F1', name: 'Victim',
    videoUrl: 'https://storage.googleapis.com/fixture-bucket/' + path,
    videoTitle: title, category, duration: 100, watchedTime, attemptId: 'fixture-attempt', action: 'update', ...extra,
  }) });
  return { logs, records, post, advance: secs => { now += secs * 1000; }, profile: p => { profile = p; }, admin: a => { admin = a; },
    reads: () => ({ documentReads, durationReads }), duringDuration: fn => { onDuration = fn; } };
}

test('NVUGIB and EUS logs require 80 percent of the trusted duration and elapsed server time', async () => {
  const f = fixture();
  for (const [path, title, item, category] of [
    ['EGD_Hemostasis_training/lecture/NVUGIB_overview.mp4', 'NVUGIB 총론 강의', 'NVUGIB_overview', 'Advanced course for F1'],
    ['EGD_Hemostasis_training/lecture/Fundamentals_of_NVUGIB_Management.mp4', '내과전공의를 위한 NVUGIB Mx의 기초', 'NVUGIB_Mx_basics_for_residents', 'Advanced course for F1'],
    ...['EUS_basic', 'EUS_SET', 'EUS_case'].map(item => ['Lectures/' + item + '.mp4', item, item, 'Advanced course for F2']),
  ]) {
    const forged = await f.post(path, title, category, 99, { duration: 1 });
    assert.equal(forged.body.thresholdReached, false);
    assert.equal(forged.body.duration, 100);
    f.advance(78);
    assert.equal((await f.post(path, title, category, 79.99)).body.thresholdReached, false);
    assert.equal((await f.post(path, title, category, 80)).body.thresholdReached, true);
    const key = 'log/F2-Learner-' + item + '-Completed';
    assert.match(f.logs.get(key), /Action: Video 80% Completed/);
    const before = f.logs.get(key);
    await f.post(path, title, category, 1);
    assert.equal(f.logs.get(key), before);
  }
  assert.equal(f.records.size, 5);
  assert.equal(f.logs.size, 5);
});
test('ordinary course video creates its own log, rejects unrelated title and external video, and preserves admin review', async () => {
  const f = fixture();
  const path = 'Simulator_training/Sim/simulation_center_orientation.mp4', title = 'SIM Orientation', category = 'basic';
  assert.equal((await f.post(path, 'EMT', category, 80)).status, 403);
  assert.equal((await f.post(path, title, category, 80, { videoUrl: 'https://example.test/fake.mp4' })).status, 403);
  await f.post(path, title, category, 0);
  f.advance(80);
  const result = await f.post(path, title, category, 80);
  assert.equal(result.status, 200);
  assert.match(f.logs.get('log/F2-Learner-SIM Orientation'), /Watched Time: 80 seconds/);
  assert.equal([...f.records.values()][0].logCreated, true);
  f.profile(null);
  assert.equal((await f.post(path, title, category, 80)).status, 403);
  f.admin(true);
  assert.equal((await f.post(path, title, category, 80)).body.reviewOnly, true);
  assert.equal(f.logs.size, 1);
});
test('server reads MP4 movie duration with bounded byte ranges', async () => {
  const header = Buffer.alloc(20);
  header.writeUInt32BE(1000, 12); header.writeUInt32BE(100000, 16);
  const box = (type, data) => { const h = Buffer.alloc(8); h.writeUInt32BE(data.length + 8, 0); h.write(type, 4); return Buffer.concat([h, data]); };
  const bytes = Buffer.concat([box('mdat', Buffer.alloc(512)), box('moov', box('mvhd', header))]);
  const ranges = [];
  const duration = await video.readMp4Duration(async (start, length) => { ranges.push([start,length]); return bytes.subarray(start,start+length); }, bytes.length);
  assert.equal(duration, 100);
  assert.ok(ranges.every(([, length]) => length <= 40));
  assert.equal(await video.readMp4Duration(async (start, length) => Buffer.alloc(length), 40), null);
});

test('verified watch checkpoints use one document read and reuse server duration evidence', async () => {
  const f = fixture(), storagePath = 'Simulator_training/Sim/simulation_center_orientation.mp4';
  assert.equal((await f.post(storagePath, 'SIM Orientation', 'basic', 0)).status, 200);
  assert.deepEqual(f.reads(), { documentReads: 2, durationReads: 1 });
  f.advance(30);
  assert.equal((await f.post(storagePath, 'SIM Orientation', 'basic', 30)).body.watchedTime, 30);
  assert.deepEqual(f.reads(), { documentReads: 3, durationReads: 1 });
  f.advance(50);
  assert.equal((await f.post(storagePath, 'SIM Orientation', 'basic', 80)).body.thresholdReached, true);
  assert.deepEqual(f.reads(), { documentReads: 4, durationReads: 1 });
  assert.equal(f.logs.size, 1);
});

test('a concurrent first checkpoint keeps the previously committed generation and duration', async () => {
  const f = fixture(), storagePath = 'Simulator_training/Sim/simulation_center_orientation.mp4';
  const key = video.watchAttemptDocumentId('uid', 'fixture-attempt', storagePath);
  f.duringDuration(() => {
    f.records.set(key, { evidenceVersion: 1, duration: 200, generation: 43, firstAt: 1000, watchedTime: 0 });
    return { duration: 100, generation: 42 };
  });
  const response = await f.post(storagePath, 'SIM Orientation', 'basic', 0);
  assert.equal(response.status, 200);
  assert.equal(response.body.duration, 200);
  assert.equal(f.records.get(key).generation, 43);
  assert.equal(f.logs.size, 0);
});

test('missing trusted movie duration rejects the checkpoint without writing evidence', async () => {
  const f = fixture(); f.duringDuration(() => null);
  const response = await f.post('Simulator_training/Sim/simulation_center_orientation.mp4', 'SIM Orientation', 'basic', 90);
  assert.equal(response.status, 503); assert.equal(f.records.size, 0); assert.equal(f.logs.size, 0);
});
