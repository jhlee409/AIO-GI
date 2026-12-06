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
