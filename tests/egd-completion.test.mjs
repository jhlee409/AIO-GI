import * as ownedLogs from '../lib/owned-learning-log.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as egd from '../lib/egd-completion.ts';
import { f1ImageFileName } from '../lib/egd-f1-pilot.ts';

class NextResponse {
  static json(body, options) {
    return { body, status: options?.status ?? 200 };
  }
}

test('EGD completion is idempotent by photo hash, rejecting stale requests without changing history', async () => {
  const records = new Map();
  let now = '2026-12-31T14:59:59.000Z';
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return Date.parse(now); }
  }
  const imageName = '4월_sto_01';
  const key = egd.parseEgdCaseId('F1', imageName);
  const oldPath = egd.getEgdCompletionPath('uid_1', key);
  records.set(oldPath, 'Historical completion');
  let generation = '1';
  let canComplete = true;
  let sha = 'a'.repeat(64);
  let access = { uid: 'uid_1', email: 'first@example.test' };
  const file = name => ({
    async save(content, options) {
      assert.equal(options.preconditionOpts.ifGenerationMatch, 0);
      if (records.has(name)) throw Object.assign(new Error('Already exists'), { code: 412 });
      records.set(name, content.toString('utf8'));
    },
  });
  const imports = {
    'next/server': { NextResponse },
    '@/lib/firebase-admin': { getAdminStorage: () => ({ bucket: () => ({ file }) }) },
    '@/lib/api-auth': { withTrainingCycleWrite: action => action(), requireUser: async () => access },
    '@/lib/egd-completion': egd,
    '@/lib/egd-review-server': { checkEgdFile: async () => ({ canComplete }) },
    '@/lib/egd-completion-storage': {
      egdImageRevision: () => generation + ':' + imageName + '.png',
      findEgdImage: async (_bucket, level, name) => ({ name: 'EGD_Dx_training/04월/' + level + '/images/' + name + '.png' }),
    },
    '@/lib/egd-f1-pilot': { f1ImageFileName },
    '@/lib/egd-selected-image': {
      getEgdImageHash: async (_bucket, path, requested) => {
        assert.equal(path, 'EGD_Dx_training/04월/F1/images/' + imageName + '.png');
        assert.equal(requested, generation);
        return sha;
      },
    },
  };
  const source = fs.readFileSync(new URL('../app/api/log/egd-lesion-dx/route.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, Buffer, console, Date: ClockDate, require: name => imports[name] });
  const send = body => exports.POST({ json: async () => body });
  const record = (revision, content = 'Email: first@example.test') =>
    send({ level:'F1', imageName, imageRevision: revision && revision + ':' + imageName + '.png',
      imageSha256: 'f'.repeat(64), content });
  assert.equal((await record(null)).status, 409);
  assert.equal(records.size, 1);
  const first = await record('1');
  assert.equal(first.status, 200);
  assert.equal(egd.readEgdCompletionFile(first.body.path).uid, 'uid_1');
  assert.equal(egd.readEgdCompletionFile(first.body.path).imageSha256, sha);
  assert.notEqual(first.body.path, oldPath);
  assert.equal(egd.readEgdCompletionFile(first.body.path).year, undefined);
  assert.match(records.get(first.body.path), /^\uFEFFCompleted At: 2026-12-31T14:59:59.000Z/);
  generation = '2';
  assert.equal((await record('1')).status, 409);
  assert.equal((await record('2', 'Email: first@example.test\nRepeated')).body.path, first.body.path);
  assert.doesNotMatch(records.get(first.body.path), /Repeated/);
  generation = '3';
  sha = 'b'.repeat(64);
  const replaced = await record('3');
  assert.notEqual(replaced.body.path, first.body.path);
  assert.equal(egd.readEgdCompletionFile(replaced.body.path).imageSha256, sha);
  assert.equal(records.get(oldPath), 'Historical completion');
  assert.equal(records.size, 3);
  now = '2026-12-31T15:00:00.000Z';
  const newYear = await record('3');
  assert.equal(newYear.body.path, replaced.body.path);
  assert.equal(egd.readEgdCompletionFile(newYear.body.path).year, undefined);
  assert.equal((await send({ level: 'F1', imageName, imageRevision: '3:' + imageName + '.png',
    completionYear: 2026, content: 'Email: first@example.test' })).status, 200);
  assert.equal(records.get(oldPath), 'Historical completion');
  access = { uid: 'uid-2', email: 'second@example.test' };
  assert.equal((await record('3')).status, 403);
  const other = await record('3', 'Email: second@example.test');
  assert.equal(egd.readEgdCompletionFile(other.body.path).uid, 'uid-2');
  const snapshot = [...records];
  canComplete = false;
  assert.equal((await record('3', 'Email: second@example.test')).status, 403);
  assert.deepEqual([...records], snapshot);
});


test('legacy year-qualified keys stay readable without applying a calendar-year filter', () => {
  const lesion = egd.parseEgdCaseId('F2', '13월_sto_01');
  const old = egd.getEgdCompletionPath('uid_with_under', lesion, 'a'.repeat(64));
  const current = egd.getEgdCompletionPath('uid_with_under', lesion, 'a'.repeat(64), 2026);
  assert.equal(egd.readEgdCompletionFile(old).year, undefined);
  assert.equal(egd.readEgdCompletionFile(current).year, 2026);
  assert.equal(egd.readEgdCompletionFile(current).lesion.key, lesion.key);
});

test('exit verification keeps the same cycle completion after January 1 until records are explicitly reset', async () => {
  const uid = 'cycle-review', email = 'review@example.test';
  const lesion = egd.parseEgdCaseId('F2', '13월_sto_01'), sha = 'a'.repeat(64);
  const key = egd.getEgdCompletionPath(uid, lesion, sha);
  const records = new Map([[key, 'Timestamp: 2026-12-31T14:00:00Z']]);
  const imports = {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireUser: async () => ({ uid, email }) },
    '@/lib/owned-learning-log': ownedLogs,
    '@/lib/firebase-admin': {
      getAdminAuth: () => ({ verifyIdToken: async () => ({ uid, email }) }),
      getAdminStorage: () => ({ bucket: () => ({ file: path => ({ exists: async () => [records.has(path)] }) }) }),
    },
    '@/lib/learning-review-status': {}, '@/lib/egd-completion': egd,
    '@/lib/egd-completion-storage': { legacyEgdImageHash: () => sha },
  };
  const source = fs.readFileSync(new URL('../app/api/learning/logout-status/route.ts', import.meta.url), 'utf8');
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { exports, Buffer, console, require: name => imports[name] });
  const state = async () => (await exports.POST({ headers: new Headers({ Authorization: 'Bearer fixture-token' }),
    json: async () => ({ attempts: [{ kind: 'log', key, email, label: 'F2 case', completedLocally: false }] }),
  })).body.results[0].state;
  assert.equal(await state(), 'complete');
  records.clear();
  assert.equal(await state(), 'incomplete');
});
