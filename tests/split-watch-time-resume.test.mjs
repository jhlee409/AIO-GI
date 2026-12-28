import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as ownedLogs from '../lib/owned-learning-log.ts';
import * as watchTime from '../lib/report-watch-time.ts';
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
    require: name => {
      if (!(name in imports)) {
        throw new Error(`Unexpected import: ${name}`);
      }
      return imports[name];
    },
    console: { log() {}, error() {}, warn() {} },
    Buffer,
    URL,
    Date: Clock,
  });
  return moduleStub.exports;
}

const { calculateAccumulatedWatchTime } = loadTypeScript(
  '../lib/hooks/useCalculateAccumulatedWatchTime.ts',
  { '@/lib/report-watch-time': watchTime }
);

function createApiFixture() {
  const logs = new Map();
  const records = new Map();
  let now = 1_700_000_000_000;
  const profile = { position: 'F1', name: '김내시경', hospital: 'AMC' };

  class Clock extends Date {
    constructor(...args) {
      super(...(args.length === 0 ? [now] : args));
    }
    static now() {
      return now;
    }
  }
  class NextResponse {
    static json(body, options) {
      return { body, status: options?.status || 200, headers: options?.headers };
    }
  }

  const doc = key => ({
    key,
    get: async () => ({ data: () => records.get(key) }),
    update: async changes => Object.assign(records.get(key), changes),
  });

  const db = {
    collection: () => ({
      doc,
      where: (field, op, value) => ({
        get: async () => {
          const docs = [];
          for (const [id, data] of records.entries()) {
            if (op === '==' && data[field] === value) {
              docs.push({ id, data: () => data });
            }
          }
          return { docs };
        },
      }),
    }),
    runTransaction: async fn => fn({
      get: ref => ref.get(),
      set: (ref, data) => records.set(ref.key, data),
    }),
  };

  const route = loadTypeScript('../app/api/video/watch-time/route.ts', {
    '@/lib/owned-learning-log': ownedLogs,
    'next/server': { NextResponse },
    '@/lib/api-auth': {
      withTrainingCycleWrite: action => action(),
      requireUser: async () => ({ uid: 'uid-f1', email: 'learner@example.com' }),
    },
    '@/lib/verified-user-profile': { getVerifiedUserProfile: async () => profile },
    '@/lib/auth-server': { isAdminEmail: async () => false },
    '@/lib/report-watch-time': watchTime,
    '@/lib/verified-video-watch': {
      ...video,
      readTrustedVideoDuration: async () => ({ duration: 100, generation: 99 }),
    },
    '@/lib/firebase-admin': {
      getAdminDb: () => db,
      getAdminStorage: () => ({
        bucket: () => ({
          name: 'fixture-bucket',
          file: key => ({
            exists: async () => [logs.has(key)],
            download: async () => [Buffer.from(logs.get(key))],
            save: async content => { logs.set(key, content.toString('utf8')); },
          }),
        }),
      }),
    },
  }, Clock);

  const post = (path, title, category, watchedTime, extra = {}) => route.POST({
    json: async () => ({
      email: 'learner@example.com',
      position: 'F1',
      name: '김내시경',
      videoUrl: 'https://storage.googleapis.com/fixture-bucket/' + path,
      videoTitle: title,
      category,
      duration: 100,
      watchedTime,
      attemptId: 'attempt-default-01',
      action: 'update',
      ...extra,
    }),
  });

  const get = (path, title, category) => {
    const params = new URLSearchParams({
      videoUrl: 'https://storage.googleapis.com/fixture-bucket/' + path,
      videoTitle: title,
      category,
    });
    return route.GET({ url: `https://aio-gi.test/api/video/watch-time?${params.toString()}` });
  };

  return {
    logs,
    records,
    post,
    get,
    advance: secs => { now += secs * 1000; },
  };
}

test('interval union helpers merge non-overlapping segments, reject duplicates, and enforce wall-clock budget', () => {
  assert.deepEqual(
    watchTime.mergeWatchedSegments([[0, 50]], [[50, 100]], 100),
    [[0, 100]]
  );
  assert.deepEqual(
    watchTime.mergeWatchedSegments([[0, 50]], [[0, 50]], 100),
    [[0, 50]]
  );
  assert.equal(watchTime.sumWatchedSegments([[0, 50]]), 50);
  assert.equal(watchTime.sumWatchedSegments([[0, 50], [60, 95]]), 85);

  // Wall-clock budget clamps newly claimed segments to elapsed real time.
  const clamped = watchTime.clampWatchedSegmentsToBudget([[0, 10]], [[0, 90]], 100, 25);
  assert.deepEqual(clamped, [[0, 25]]);
  assert.equal(watchTime.sumWatchedSegments(clamped), 25);

  // Resume position suppresses <3s and last 5s near end.
  assert.equal(watchTime.resolveResumePosition(2, 100), 0);
  assert.equal(watchTime.resolveResumePosition(45.26, 100), 45.3);
  assert.equal(watchTime.resolveResumePosition(96, 100), 0);
  assert.equal(watchTime.resolveResumePosition(100, 100), 0);
});

test('split-session POST/GET unions distinct intervals, prevents repeat double-counting, enforces server time, and supports resume', async () => {
  const f = createApiFixture();
  const path = 'EGD_Hemostasis_training/lecture/NVUGIB_overview.mp4';
  const title = 'NVUGIB 총론 강의';
  const category = 'Advanced course for F1';

  // Session 1: watch 0..50s over 50s real time
  await f.post(path, title, category, 0, {
    attemptId: 'session-day-01',
    action: 'check',
    watchedSegments: [],
    lastPosition: 0,
  });
  f.advance(50);
  const s1 = await f.post(path, title, category, 50, {
    attemptId: 'session-day-01',
    action: 'update',
    watchedSegments: [[0, 50]],
    lastPosition: 50,
  });
  assert.equal(s1.status, 200);
  assert.equal(s1.body.thresholdReached, false);
  assert.equal(s1.body.uniqueWatchedTime, 50);
  assert.equal(f.logs.size, 0);

  // GET returns resumePosition = 50 and 50% progress
  const g1 = await f.get(path, title, category);
  assert.equal(g1.status, 200);
  assert.equal(g1.body.resumePosition, 50);
  assert.equal(g1.body.uniquePercentage, 50);
  assert.equal(g1.body.alreadyCompleted, false);

  // Accidental 0s open/close must NOT wipe saved resumePosition = 50
  f.advance(10);
  await f.post(path, title, category, 0, {
    attemptId: 'session-accidental',
    action: 'update',
    watchedSegments: [],
    lastPosition: 0,
  });
  const gAfterAccidental = await f.get(path, title, category);
  assert.equal(gAfterAccidental.body.resumePosition, 50);

  // Session 2: re-watch the SAME [0, 50] section -> still 50%, NOT 100%!
  f.advance(10);
  await f.post(path, title, category, 0, {
    attemptId: 'session-repeat-02',
    action: 'check',
    watchedSegments: [],
    lastPosition: 0,
  });
  f.advance(50);
  const s2 = await f.post(path, title, category, 50, {
    attemptId: 'session-repeat-02',
    action: 'update',
    watchedSegments: [[0, 50]],
    lastPosition: 50,
  });
  assert.equal(s2.body.thresholdReached, false);
  assert.equal(s2.body.uniqueWatchedTime, 50);
  assert.equal(f.logs.size, 0);

  // Session 3: forged instant claim [50, 100] at t=0 is clamped by wall-clock budget
  f.advance(10);
  const forged = await f.post(path, title, category, 50, {
    attemptId: 'session-day-03',
    action: 'check',
    watchedSegments: [[50, 100]],
    lastPosition: 100,
  });
  assert.equal(forged.body.thresholdReached, false);
  assert.equal(f.logs.size, 0);

  // Session 3 after 32s real playback [50, 82] -> union [0, 82] = 82% -> completes & logs!
  f.advance(32);
  const s3 = await f.post(path, title, category, 32, {
    attemptId: 'session-day-03',
    action: 'update',
    watchedSegments: [[50, 82]],
    lastPosition: 82,
  });
  assert.equal(s3.body.thresholdReached, true);
  assert.equal(s3.body.uniqueWatchedTime, 82);
  assert.equal(f.logs.size, 1);
  assert.match(f.logs.get('log/F1-김내시경-NVUGIB_overview-Completed'), /Action: Video 80% Completed/);

  // Session 4 finishes video to 100s -> GET resets resumePosition to 0 and alreadyCompleted = true
  f.advance(10);
  await f.post(path, title, category, 0, { attemptId: 'session-day-04', action: 'check', watchedSegments: [] });
  f.advance(18);
  await f.post(path, title, category, 18, {
    attemptId: 'session-day-04',
    action: 'update',
    watchedSegments: [[82, 100]],
    lastPosition: 100,
  });
  const gFinal = await f.get(path, title, category);
  assert.equal(gFinal.body.resumePosition, 0);
  assert.equal(gFinal.body.uniquePercentage, 100);
  assert.equal(gFinal.body.alreadyCompleted, true);
});

test('calculateAccumulatedWatchTime unions split segments across sessions while rejecting repeated-segment inflation and preserving legacy MAX', async () => {
  const docs = [
    // Learner A: split sessions [0, 50] + [50, 85] -> 85% -> 'yes'
    {
      email: 'split@example.com',
      videoTitle: 'Complication_Sedation',
      category: 'Advanced course for F1',
      videoUrl: 'https://storage.googleapis.com/b/Complication_Sedation.mp4',
      duration: 100,
      watchedTime: 50,
      sessionType: 'final',
      watchedSegments: [[0, 50]],
    },
    {
      email: 'split@example.com',
      videoTitle: 'Complication_Sedation',
      category: 'Advanced course for F1',
      videoUrl: 'https://storage.googleapis.com/b/Complication_Sedation.mp4',
      duration: 100,
      watchedTime: 35,
      sessionType: 'final',
      watchedSegments: [[50, 85]],
    },
    // Learner B: repeated SAME section [0, 50] + [0, 50] -> stays 50% (NOT 100%)
    {
      email: 'repeat@example.com',
      videoTitle: 'Complication_Sedation',
      category: 'Advanced course for F1',
      videoUrl: 'https://storage.googleapis.com/b/Complication_Sedation.mp4',
      duration: 100,
      watchedTime: 50,
      sessionType: 'final',
      watchedSegments: [[0, 50]],
    },
    {
      email: 'repeat@example.com',
      videoTitle: 'Complication_Sedation',
      category: 'Advanced course for F1',
      videoUrl: 'https://storage.googleapis.com/b/Complication_Sedation.mp4',
      duration: 100,
      watchedTime: 50,
      sessionType: 'final',
      watchedSegments: [[0, 50]],
    },
    // Learner C: legacy records without watchedSegments -> preserves MAX (50% + 50% = 50%, 84% = 84%)
    {
      email: 'legacy@example.com',
      videoTitle: 'Complication_Sedation',
      category: 'Advanced course for F1',
      videoUrl: 'https://storage.googleapis.com/b/Complication_Sedation.mp4',
      duration: 100,
      watchedTime: 50,
      sessionType: 'final',
    },
    {
      email: 'legacy@example.com',
      videoTitle: 'Complication_Sedation',
      category: 'Advanced course for F1',
      videoUrl: 'https://storage.googleapis.com/b/Complication_Sedation.mp4',
      duration: 100,
      watchedTime: 50,
      sessionType: 'final',
    },
    {
      email: 'legacy@example.com',
      videoTitle: 'Duodenum',
      category: 'Advanced course for F1',
      videoUrl: 'https://storage.googleapis.com/b/Duodenum.mp4',
      duration: 100,
      watchedTime: 84,
      sessionType: 'final',
    },
  ];

  const fakeDb = {
    collection: () => ({
      where: (_field, _op, batch) => ({
        get: async () => ({
          docs: docs
            .filter(item => batch.includes(item.email))
            .map((item, idx) => ({ id: `doc-${idx}`, data: () => item })),
        }),
      }),
    }),
  };

  const result = await calculateAccumulatedWatchTime([
    { email: 'split@example.com', userName: 'Split' },
    { email: 'repeat@example.com', userName: 'Repeat' },
    { email: 'legacy@example.com', userName: 'Legacy' },
  ], fakeDb);

  const splitMatch = watchTime.findWatchTimeReportMatch(result.get('split@example.com'), 'Complication_Sedation', 'Advanced course for F1');
  assert.equal(splitMatch?.watchTime.totalPercentage, 85);
  assert.equal(watchTime.formatWatchTimeReportValue(splitMatch?.watchTime.totalPercentage ?? 0), 'yes');

  const repeatMatch = watchTime.findWatchTimeReportMatch(result.get('repeat@example.com'), 'Complication_Sedation', 'Advanced course for F1');
  assert.equal(repeatMatch?.watchTime.totalPercentage, 50);
  assert.equal(watchTime.formatWatchTimeReportValue(repeatMatch?.watchTime.totalPercentage ?? 0), '50%');

  const legacyUnfinished = watchTime.findWatchTimeReportMatch(result.get('legacy@example.com'), 'Complication_Sedation', 'Advanced course for F1');
  assert.equal(legacyUnfinished?.watchTime.totalPercentage, 50);
  const legacyCompleted = watchTime.findWatchTimeReportMatch(result.get('legacy@example.com'), 'Duodenum', 'Advanced course for F1');
  assert.equal(legacyCompleted?.watchTime.totalPercentage, 84);
  assert.equal(watchTime.formatWatchTimeReportValue(legacyCompleted?.watchTime.totalPercentage ?? 0), 'yes');
});

test('save-on-logout preserves watchedSegments/lastPosition and CustomVideoPlayer wires resume playback UI', () => {
  const logoutSource = fs.readFileSync(
    new URL('../app/api/video/watch-time/save-on-logout/route.ts', import.meta.url),
    'utf8'
  );
  assert.match(logoutSource, /watchedSegments/);
  assert.match(logoutSource, /lastPosition/);

  const playerSource = fs.readFileSync(
    new URL('../components/viewers/CustomVideoPlayer.tsx', import.meta.url),
    'utf8'
  );
  assert.match(playerSource, /\/api\/video\/watch-time\?/);
  assert.match(playerSource, /처음부터 보기/);
  assert.match(playerSource, /이전 시청 위치/);
  assert.match(playerSource, /누적 시청/);
});
