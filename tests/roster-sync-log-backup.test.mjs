import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as crypto from 'node:crypto';
import * as cycle from '../lib/training-cycle.ts';
import * as leases from '../lib/roster-sync-lease.ts';
import * as firestore from 'firebase-admin/firestore';
import JSZip from 'jszip';
import * as roster from '../lib/user-roster.ts';
import * as lesions from '../lib/egd-completion.ts';
import * as learners from '../lib/report-learners.ts';

function load(relative, imports, globals = {}) {
  const source = fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, Buffer, Date, Uint8Array, AbortSignal, console: { error() {} },
    require: name => imports[name], ...globals,
  });
  return exports;
}

const sync = load('../lib/roster-auth-sync.ts', {
  'node:crypto': crypto, './user-roster.ts': roster, './report-learners.ts': learners, './training-cycle.ts': cycle, './roster-sync-lease.ts': leases,
  './administrator-directory.ts': { readAdministratorDirectory: async () => [{ email: 'jhlee409@gmail.com' }, { email: 'appointed@example.test' }] },
});
const archives = load('../lib/log-archive.ts', {
  'node:crypto': crypto, 'firebase-admin/firestore': firestore, jszip: JSZip,
  './egd-completion.ts': lesions, './report-learners.ts': learners, './user-roster.ts': roster,
});

function syncFixture() {
  const learnerRows = new Map([
    ['keep', { 이메일: 'KEEP@example.test', 비밀번호: 'existing-credential', 이름: 'Existing' }],
    ['add', { 이메일: 'new@example.test', 비밀번호: 'new-credential', 이름: 'New' }],
    ['retry', { 이메일: 'retry@example.test', 비밀번호: 'corrected-credential', 이름: 'Retry' }],
  ]);
  const accounts = new Map([
    ['keep-uid', { uid: 'keep-uid', email: 'keep@example.test', displayName: 'Existing', disabled: false }],
    ['orphan-uid', { uid: 'orphan-uid', email: 'old@example.test', disabled: false }],
    ['protected-uid', { uid: 'protected-uid', email: 'jhlee409@gmail.com', disabled: false }],
    ['appointed-uid', { uid: 'appointed-uid', email: 'appointed@example.test', disabled: false }],
  ]);
  const writes = [];
  let shouldFail = true;
  let failIdentityBackup = false;
  let lease = {};
  const retired = new Map();
  const snapshot = value => ({ exists: Boolean(value), data: () => value, get: key => value?.[key] });
  const row = id => ({ id, exists: learnerRows.has(id), data: () => learnerRows.get(id), updateTime: 'original-revision',
    ref: { update: async value => Object.assign(learnerRows.get(id), value) } });
  const db = {
    doc: path => ({ path }),
    collection: name => ({
      get: async () => ({ empty: name !== 'users' || !learnerRows.size, docs: name === 'users' ? [...learnerRows.keys()].map(row) : [] }),
      doc: id => ({ id }),
    }),
    getAll: async (...refs) => refs.map(ref => ref.path ? snapshot(retired.get(ref.path)) : row(ref.id)),
    runTransaction: fn => fn({
      get: async ref => snapshot(ref.path === 'admin_jobs/roster_auth_sync' ? lease : retired.get(ref.path)),
      set: (_ref, value) => { lease = value; },
      create: (ref, value) => {
        if (failIdentityBackup) throw new Error('Synthetic backup failure');
        writes.push({ operation: 'preserve', uid: value.uid });
        retired.set(ref.path, value);
      },
      delete: () => { lease = {}; },
    }),
  };
  const auth = {
    listUsers: async () => ({ users: [...accounts.values()].map(account => ({ ...account })) }),
    getUser: async uid => {
      if (!accounts.has(uid)) throw Object.assign(new Error('missing'), { code: 'auth/user-not-found' });
      return accounts.get(uid);
    },
    getUsers: async ids => ({ users: Array.from(ids, ({ uid }) => accounts.get(uid)).filter(Boolean) }),
    deleteUser: async uid => {
      assert.ok(retired.has('retired_auth_identities/uid-' + encodeURIComponent(uid)));
      writes.push({ operation: 'delete', uid });
      accounts.delete(uid);
    },
    async getUserByEmail(email) {
      const account = [...accounts.values()].find(row => row.email.toLowerCase() === email.toLowerCase());
      if (!account) throw Object.assign(new Error('missing'), { code: 'auth/user-not-found' });
      return account;
    },
    async createUser(values) {
      writes.push({ operation: 'create', email: values.email });
      if (values.email === 'retry@example.test' && shouldFail) throw new Error('private values cannot appear in failure results');
      const uid = 'created-' + values.email;
      accounts.set(uid, { uid, ...values });
    },
    async updateUser(uid, values) {
      writes.push({ operation: 'update', uid, values });
      Object.assign(accounts.get(uid), values);
    },
  };
  return {
    db, auth, accounts, learnerRows, writes, retired, allowRetry: () => { shouldFail = false; },
    failBackup: () => { failIdentityBackup = true; },
  };
}

test('roster mirroring creates and disables by email, preserves UID, and retries only failed IDs', async () => {
  const { db, auth, learnerRows, writes, accounts, allowRetry } = syncFixture();
  const first = await sync.reconcileRosterAuth(db, auth, { mode: 'mirror' });
  assert.equal(first.success, 1);
  assert.equal(first.disabledOutsideRoster, 1);
  assert.equal(accounts.get('orphan-uid').disabled, true);
  assert.equal(accounts.get('protected-uid').disabled, false);
  assert.equal(accounts.get('appointed-uid').disabled, false);
  assert.ok(!writes.some(entry => entry.uid === 'keep-uid'));
  assert.deepEqual(Array.from(first.failedRows, row => row.id), ['retry']);
  assert.doesNotMatch(JSON.stringify(first), /corrected-credential|private values/);

  const start = writes.length;
  allowRetry();
  const retry = await sync.reconcileRosterAuth(db, auth, { mode: 'selected', collection: first.collection,
    userIds: Array.from(first.failedRows, row => row.id) });
  assert.equal(retry.success, 1);
  assert.equal(retry.failed, 0);
  assert.deepEqual(writes.slice(start).map(entry => entry.email), ['retry@example.test']);
  learnerRows.get('keep').authPasswordPending = true;
  learnerRows.get('keep').비밀번호 = 'new-admin-approved-credential';
  const edited = await sync.reconcileRosterAuth(db, auth, { mode: 'mirror' });
  assert.equal(edited.updated, 1);
  assert.equal(accounts.get('keep-uid').password, 'new-admin-approved-credential');
  assert.equal(learnerRows.get('keep').authPasswordPending, false);
});

test('an empty roster does not deactivate existing login accounts', async () => {
  const fixture = syncFixture();
  fixture.learnerRows.clear();
  await assert.rejects(sync.reconcileRosterAuth(fixture.db, fixture.auth, { mode: 'mirror' }), sync.RosterMirrorEmpty);
  assert.equal(fixture.writes.length, 0);
});

test('manual mirroring deletes removed and previously disabled Auth users after saving their original owners', async () => {
  const { db, auth, learnerRows, accounts, retired, writes, allowRetry } = syncFixture();
  allowRetry();
  await sync.reconcileRosterAuth(db, auth, { mode: 'mirror' });
  learnerRows.delete('add');
  assert.equal([...accounts.values()].find(account => account.email === 'new@example.test').disabled, false);
  const request = { mode: 'mirror-delete', collection: 'users', userIds: [...learnerRows.keys()] };
  const result = await sync.reconcileRosterAuth(db, auth, request);
  assert.equal(result.deletedOutsideRoster, 2);
  assert.equal(result.outsideRosterFailures, 0);
  assert.ok(!accounts.has('orphan-uid') && !accounts.has('created-new@example.test'));
  assert.ok(accounts.has('keep-uid') && accounts.has('protected-uid'));
  assert.deepEqual(Array.from(retired.values(), record => record.email), ['old@example.test', 'new@example.test']);
  assert.deepEqual(writes.filter(entry => entry.uid === 'orphan-uid').map(entry => entry.operation), ['update', 'preserve', 'delete']);
  assert.equal((await sync.reconcileRosterAuth(db, auth, request)).deletedOutsideRoster, 0);

  const uid = 'orphan-uid';
  const resolve = () => learners.getReportAccountIds(db, auth, [uid]);
  assert.equal((await resolve()).get(uid), 'old@example.test');
  accounts.set(uid, { uid, email: 'a-different-account@example.test', disabled: false });
  assert.equal((await resolve()).get(uid), 'a-different-account@example.test');
});

test('manual mirroring preserves Auth accounts when the displayed roster is stale or owner backup fails', async () => {
  const { db, auth, learnerRows, accounts, writes, allowRetry, failBackup } = syncFixture();
  allowRetry();
  const stale = await sync.reconcileRosterAuth(db, auth, { mode: 'mirror-delete', collection: 'users', userIds: ['keep'] });
  assert.equal(stale.rosterChanged, true);
  assert.equal(stale.deletedOutsideRoster, 0);

  learnerRows.get('add').이메일 = 'wrong-format';
  const current = { mode: 'mirror-delete', collection: 'users', userIds: [...learnerRows.keys()] };
  const invalid = await sync.reconcileRosterAuth(db, auth, current);
  assert.equal(invalid.invalidRosterEmail, true);
  assert.equal(invalid.deletedOutsideRoster, 0);

  learnerRows.get('add').이메일 = 'new@example.test';
  failBackup();
  const failed = await sync.reconcileRosterAuth(db, auth, current);
  assert.equal(failed.outsideRosterFailures, 1);
  assert.equal(failed.deletedOutsideRoster, 0);
  assert.ok(accounts.has('orphan-uid'));
  assert.ok(!writes.some(entry => entry.operation === 'delete'));
});

test('manual mirroring accepts a confirmed empty roster and protects appointed administrators', async () => {
  const { db, auth, learnerRows, accounts } = syncFixture();
  learnerRows.clear();
  const result = await sync.reconcileRosterAuth(db, auth, { mode: 'mirror-delete', collection: 'users', userIds: [] });
  assert.equal(result.deletedOutsideRoster, 2);
  assert.deepEqual([...accounts.keys()], ['protected-uid', 'appointed-uid']);
});

function backupFixture({ corrupt = false, concurrent = false } = {}) {
  const source = new Map([
    ['log/lesson.txt', { body: Buffer.from('Email: learner@example.test\nResult: Pass'), generation: '11' }],
    ['log_EGD_Lesion_Dx/F1-learner-F1_12월_case01', { body: Buffer.from('EGD source'), generation: '22' }],
    ['Simulator_training/media.mp4', { body: Buffer.from('untouched'), generation: '33' }],
  ]);
  const backups = new Map();
  const remove = [];
  const events = [];
  const version = new firestore.Timestamp(1700000000, 4321);
  const make = (collection, id, data) => ({ id, updateTime: version, createTime: version, data: () => data, get: key => data[key],
    ref: { path: collection + '/' + id, parent: { id: collection }, async delete(options) {
      assert.ok(options.lastUpdateTime.isEqual(version));
      remove.push(collection + '/' + id);
    } } });
  const docs = {
    users: [make('users', 'one', { name: 'Same', email: 'learner@example.test' }),
      make('users', 'two', { name: 'Same', email: 'another@example.test' })],
    patients: [],
    video_watch_times: [make('video_watch_times', 'watch-1', { email: 'learner@example.test', lastUpdated: version })],
    emtJobs: [make('emtJobs', 'light-1', { version: 'EMT-L', userEmail: 'learner@example.test', result: { analysisPassed: true } }),
      make('emtJobs', 'in-progress-1', { version: 'EMT-L', userEmail: 'learner@example.test', status: 'processing' }),
      make('emtJobs', 'standard-1', { version: 'EMT', userEmail: 'learner@example.test' })],
  };
  const database = {
    collection(collection) {
      let filtered = docs[collection];
      return {
        where(field, operation, value) {
          if (operation === '==') filtered = filtered.filter(doc => doc.data()[field] === value);
          else if (operation === 'in') filtered = filtered.filter(doc => value.includes(doc.data()[field]));
          else throw new Error('Unexpected query');
          return this;
        },
        get: async () => ({ docs: filtered }),
      };
    },
  };
  const bucket = {
    name: 'fake-bucket',
    file(name, options = {}) {
      return {
        name,
        async download() {
          if (backups.has(name)) {
            events.push('read-back:' + name);
            if (corrupt && name.includes('log_EGD_Lesion_Dx')) return [Buffer.from('corrupted ZIP')];
            return [backups.get(name)];
          }
          const file = source.get(name);
          assert.equal(options.generation, file.generation);
          return [file.body];
        },
        async save(content, options) {
          assert.equal(options.preconditionOpts.ifGenerationMatch, 0);
          backups.set(name, content);
          if (concurrent && name.includes('log_EGD_Lesion_Dx')) source.get('log/lesson.txt').generation = '99';
        },
        async delete(options) {
          assert.equal(events.length, 2);
          const current = source.get(name);
          if (options.ifGenerationMatch !== current.generation) throw Object.assign(new Error('rev changed'), { code: 412 });
          remove.push(name);
          source.delete(name);
        },
      };
    },
    async getFiles({ prefix }) {
      return [[...source].filter(([name]) => name.startsWith(prefix)).map(([name, file]) => ({
        name, metadata: { generation: file.generation, size: file.body.length },
      }))];
    },
  };
  return { bucket, database, backups, remove, source };
}

test('writes two verified ZIPs and archives watch history and only EMT-L before deleting matching revisions', async () => {
  const { bucket, database, backups, remove, source } = backupFixture({ concurrent: true });
  const result = await archives.backupAndDeleteLogs(database, bucket, {}, { all: true }, new Date('2026-12-06T07:00:00Z'));
  assert.equal(backups.size, 2);
  assert.equal(result.archives.length, 2);
  assert.ok(result.archives.every(archive => archive.path.startsWith('이전_log/') && archive.path.includes('2026-12-06')));
  assert.equal(result.changedOrMissing, 1);
  assert.equal(result.deleted.log, 0);
  assert.ok(source.has('log/lesson.txt') && source.has('Simulator_training/media.mp4'));
  const general = await JSZip.loadAsync(backups.get(result.archives[0].path), { checkCRC32: true });
  const egd = await JSZip.loadAsync(backups.get(result.archives[1].path), { checkCRC32: true });
  assert.match(await general.file('log/lesson.txt').async('string'), /Result: Pass/);
  assert.equal(await egd.file('log_EGD_Lesion_Dx/F1-learner-F1_12월_case01').async('string'), 'EGD source');
  const watch = JSON.parse(await general.file('firestore/video_watch_times/watch-1.json').async('string'));
  assert.equal(watch.data.mapValue.lastUpdated.timestampValue.nanoseconds, 4321);
  assert.ok(general.file('firestore/emtJobs/light-1.json'));
  assert.ok(general.file('firestore/emtJobs/in-progress-1.json'));
  assert.equal(result.emtLInProgressRetained, 1);
  assert.equal(general.file('firestore/emtJobs/standard-1.json'), null);
  assert.deepEqual(remove.sort(), ['emtJobs/light-1', 'log_EGD_Lesion_Dx/F1-learner-F1_12월_case01', 'video_watch_times/watch-1']);
});

test('selected cleanup preserves ambiguous legacy names and other accounts', async () => {
  const fixture = backupFixture();
  fixture.source.set('log/F1-Same-legacy', { body: Buffer.from('No recorded email'), generation: '44' });
  fixture.source.set('log/F1-Same-other', { body: Buffer.from('Email: another@example.test'), generation: '45' });
  const result = await archives.backupAndDeleteLogs(fixture.database, fixture.bucket, {}, {
    all: false, users: [{ name: 'Same', position: 'F1', email: 'learner@example.test' }], extraPositions: [],
  });
  assert.equal(result.deleted.log, 1);
  assert.ok(fixture.source.has('log/F1-Same-legacy'));
  assert.ok(fixture.source.has('log/F1-Same-other'));
});

test('a failed backup read-back leaves every original record intact', async () => {
  const fixture = backupFixture({ corrupt: true });
  await assert.rejects(archives.backupAndDeleteLogs(fixture.database, fixture.bucket, {}, { all: true }), /differs from the backup/);
  assert.deepEqual(fixture.remove, []);
  assert.equal(fixture.source.size, 3);
});

test('backup wrapper refuses a folder readable with an app sign-in', async () => {
  const checked = load('../lib/log-archive.ts', {
    'node:crypto': crypto, 'firebase-admin/firestore': firestore, jszip: JSZip,
    './egd-completion.ts': lesions, './report-learners.ts': learners, './user-roster.ts': roster,
  }, { fetch: async () => ({ status: 200 }) });
  let saved = 0;
  let cleaned = 0;
  const bucket = { name: 'test-bucket', file: name => ({
    name, save: async () => { saved++; }, delete: async () => { cleaned++; },
  }) };
  await assert.rejects(checked.requirePrivateLogArchive(bucket, 'synthetic-token'), checked.UnsafeBackupAccess);
  assert.equal(saved, 1);
  assert.equal(cleaned, 1);
});
