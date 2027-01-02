import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as watchTimeRules from '../lib/report-watch-time.ts';

const source = fs.readFileSync(new URL('../lib/hooks/useCalculateAccumulatedWatchTime.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const moduleStub = { exports: {} };
vm.runInNewContext(compiled.outputText, {
  exports: moduleStub.exports,
  module: moduleStub,
  console,
  require(name) {
    assert.equal(name, '@/lib/report-watch-time');
    return watchTimeRules;
  },
});
const { calculateAccumulatedWatchTime } = moduleStub.exports;

test('report watch-time reads are bounded and preserve final-session percentages', async () => {
  let active = 0;
  let peak = 0;
  let reads = 0;
  const emails = Array.from({ length: 91 }, (_, index) => ({ email: `learner${index}@example.org`, userName: `Learner ${index}` }));
  const adminDb = {
    collection() {
      return {
        where(field, operator, batch) {
          assert.equal(field, 'email');
          assert.equal(operator, 'in');
          assert.ok(batch.length > 0 && batch.length <= 30);
          return {
            async get() {
              reads++;
              active++;
              peak = Math.max(peak, active);
              await new Promise(resolve => setTimeout(resolve, 2));
              active--;
              const docs = batch.includes(emails[0].email)
                ? [
                    { data: () => ({ email: emails[0].email, videoTitle: 'PEG', watchedTime: 80, duration: 100, sessionType: 'final' }) },
                    { data: () => ({ email: emails[0].email, videoTitle: 'PEG', watchedTime: 100, duration: 100, sessionType: 'checking' }) },
                  ]
                : [];
              return { docs };
            },
          };
        },
        limit() {
          throw new Error('Diagnostic collection scans must not run');
        },
      };
    },
  };

  const result = await calculateAccumulatedWatchTime(emails, adminDb);
  assert.equal(reads, Math.ceil(emails.length / 30));
  assert.ok(peak > 1 && peak <= 4, `Expected bounded parallelism, observed ${peak}`);
  assert.equal(result.get(emails[0].email).get('PEG').totalPercentage, 80);
  assert.equal(result.get(emails[1].email).size, 0);
  assert.deepEqual([...result.keys()], emails.map(item => item.email));
});


async function watchRecords(records) {
  const email = 'learner@example.org';
  const db = {
    collection: () => ({
      where: (_field, _operator, emails) => ({
        get: async () => ({ docs: records.filter(record => emails.includes(record.email ?? email))
          .map(record => ({ data: () => ({ email, ...record }) })) }),
      }),
    }),
  };
  return (await calculateAccumulatedWatchTime([{ email, userName: 'Learner' }], db)).get(email);
}

test('report aliases retain first metadata, best percentage and latest eligible timestamp', async () => {
  const first = { videoTitle: 'PEG', category: 'advanced', videoUrl: 'https://example.org/A1.mp4?token=synthetic',
    watchedTime: 20, duration: 100, lastUpdated: { toDate: () => new Date('2026-04-01T00:00:00Z') } };
  const result = await watchRecords([
    first,
    { ...first, watchedTime: 800, duration: 1000, lastUpdated: { toDate: () => new Date('2026-04-02T00:00:00Z') } },
    { ...first, watchedTime: 10, lastUpdated: { toDate: () => new Date('2026-04-03T00:00:00Z') } },
  ]);
  assert.deepEqual([...result.keys()], ['PEG', 'peg', 'advanced::PEG', 'advanced::peg', first.videoUrl,
    'A1', 'a1', 'advanced::A1', 'advanced::a1']);
  for (const value of result.values()) {
    assert.equal(value.totalPercentage, 80);
    assert.equal(value.duration, 100);
    assert.equal(value.category, 'advanced');
    assert.equal(value.videoUrl, first.videoUrl);
    assert.equal(value.lastUpdated.toISOString(), '2026-04-03T00:00:00.000Z');
    assert.equal(value.completedAt.toISOString(), '2026-04-02T00:00:00.000Z');
  }
});

test('split viewing timestamps reflect first unique completion rather than a later replay', async () => {
  const base = {videoTitle:'Split',category:'Course A',duration:100};
  const date = value => ({toDate:()=>new Date(value)});
  const result = await watchRecords([
    {...base,watchedTime:10,watchedSegments:[[5,15]],lastUpdated:date('2027-01-01T10:00:00Z')},
    {...base,watchedTime:50,watchedSegments:[[0,50]],lastUpdated:date('2026-12-29T10:00:00Z')},
    {...base,watchedTime:40,watchedSegments:[[50,90]],lastUpdated:date('2026-12-30T10:00:00Z')},
  ]);
  const actual = result.get('Split');
  assert.equal(actual.totalPercentage,90);
  assert.equal(actual.completedAt.toISOString(),'2026-12-30T10:00:00.000Z');
  assert.equal(actual.lastUpdated.toISOString(),'2027-01-01T10:00:00.000Z');
});

test('only final sessions and elapsed checkpoints contribute to report totals and timestamps', async () => {
  const base = { videoTitle: 'PEG', duration: 100 };
  const result = await watchRecords([
    { ...base, watchedTime: 30 },
    { ...base, watchedTime: 100, sessionType: 'checking', lastUpdated: { toDate: () => new Date('2026-12-01') } },
    { ...base, watchedTime: 90, sessionType: 'checking', trackingMethod: watchTimeRules.ELAPSED_PLAYBACK_TRACKING_METHOD },
    { ...base, watchedTime: 100, sessionType: 'unknown' },
    { ...base, watchedTime: 100, duration: 0 },
    { ...base, watchedTime: 100, duration: -100 },
  ]);
  assert.equal(result.get('PEG').totalPercentage, 90);
  assert.equal(result.get('PEG').lastUpdated, undefined);
});

test('general content stays in its own report namespace', async () => {
  const result = await watchRecords([{ videoTitle: 'PEG', videoUrl: 'https://example.org/A1.mp4',
    category: watchTimeRules.GENERAL_VIDEO_REPORT_CATEGORY, watchedTime: 60, duration: 100 }]);
  assert.deepEqual([...result.keys()], [watchTimeRules.GENERAL_VIDEO_REPORT_CATEGORY + '::PEG']);
  assert.equal(result.values().next().value.totalPercentage, 60);
});

test('report totals keep zero and 100 percent bounds for unusual saved numeric values', async () => {
  const result = await watchRecords([
    { videoTitle: 'negative', watchedTime: -20, duration: 100 },
    { videoTitle: 'over', watchedTime: 150, duration: 100 },
    { videoTitle: 'invalid', watchedTime: NaN, duration: 100 },
    { videoTitle: 'infinite', watchedTime: Infinity, duration: 100 },
  ]);
  assert.equal(result.get('negative').totalPercentage, 0);
  assert.equal(result.get('over').totalPercentage, 100);
  assert.equal(result.get('invalid').totalPercentage, 0);
  assert.equal(result.get('infinite').totalPercentage, 100);
});


test('report aliases remain isolated by title, category and URL within the same request', async () => {
  const result = await watchRecords([
    { videoTitle: 'PEG', category: 'simulator', videoUrl: 'https://example.org/A1.mp4', watchedTime: 20, duration: 100 },
    { videoTitle: 'PEG', category: 'advanced', videoUrl: 'https://example.org/B1.mp4', watchedTime: 80, duration: 100 },
    { videoTitle: 'PEG', category: 'advanced', videoUrl: 'https://example.org/C1.mp4', watchedTime: 50, duration: 100 },
    { videoTitle: 'Other', category: 'advanced', videoUrl: 'https://example.org/C1.mp4', watchedTime: 30, duration: 100 },
  ]);
  assert.equal(result.get('PEG').totalPercentage, 80);
  assert.equal(result.get('simulator::PEG').totalPercentage, 20);
  assert.equal(result.get('advanced::PEG').totalPercentage, 80);
  assert.equal(result.get('A1').totalPercentage, 20);
  assert.equal(result.get('B1').totalPercentage, 80);
  assert.equal(result.get('C1').totalPercentage, 50);
  assert.equal(result.get('Other').totalPercentage, 30);
});
