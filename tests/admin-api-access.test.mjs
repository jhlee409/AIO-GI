import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as crypto from 'node:crypto';
import * as userRoster from '../lib/user-roster.ts';

const superAdmin = 'jhlee409@gmail.com';
const isSuperAdminEmail = email => email?.toLowerCase() === superAdmin;

function loadRoute(path, imports) {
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
    Date,
    Set,
  });
  return moduleStub.exports;
}

class NextResponse {
  static json(body, options) { return { body, status: options?.status || 200 }; }
}

test('roster registration trims only account fields before writing them', async () => {
  const stored = [];
  const doc = { data: () => ({ email: 'existing@example.test' }) };
  let authIds;
  const route = loadRoute('../app/api/admin/patients/route.ts', {
    'next/server': { NextResponse },
    'node:crypto': crypto,
    '@/lib/user-roster': userRoster,
    '@/lib/auth-server': { isSuperAdminEmail },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: 'admin@example.test' }) },
    '@/lib/roster-auth-sync': { reconcileRosterAuth: async (_db, _auth, options) => {
      authIds = options.userIds;
      return { collection: options.collection, failedRows: [{ id: authIds[3], reason: 'Retry' }] };
    } },
    '@/lib/firebase-admin': {
      getAdminAuth: () => ({}),
      getAdminDb: () => ({
        collection(name) {
          assert.equal(name, 'users');
          return { doc: id => ({ id }) };
        },
        runTransaction: fn => fn({
          get: async () => ({ empty: false, docs: [doc] }),
          create(ref, values) { stored.push({ ref, values }); },
        }),
      }),
    },
  });

  const rows = [
    { 이메일: '  Trainee@example.test\u00a0', 비밀번호: '\t0012 34 \r\n', 이름: ' Learner ' },
    { Email: ' trainee2@example.test ', PASSWORD: 123456, 년도: 2027 },
    { EMAIL: ' trainee3@example.test ', Password: ' 123456 ' },
    { email: ' trainee4@example.test ', password: '  \t' },
  ];
  const response = await route.POST({ json: async () => ({
    users: [...rows, { email: ' EXISTING@example.test ', password: 'do-not-update' }, { email: 'invalid' }],
  }) });

  assert.equal(response.status, 200);
  assert.equal(response.body.added, rows.length);
  assert.equal(response.body.skipped, 1);
  assert.deepEqual(Array.from(response.body.invalidRows), [6]);
  assert.equal(response.body.results.failedRows[0].id, stored[3].ref.id);
  assert.deepEqual(Array.from(authIds), stored.map(item => item.ref.id));
  const savedFields = stored.map(({ values: { createdAt, updatedAt, authPasswordPending, ...data } }) => ({ ...data }));
  assert.deepEqual(savedFields, [
    { 이메일: 'Trainee@example.test', 비밀번호: '0012 34', 이름: ' Learner ' },
    { Email: 'trainee2@example.test', PASSWORD: '123456', 년도: 2027 },
    { EMAIL: 'trainee3@example.test', Password: '123456' },
    { email: 'trainee4@example.test', password: '' },
  ]);
});


test('both roster lookups and the instructor diagnostic strip password columns', async () => {
  const data = { id: 'excel-id', name: 'Learner', email: 'learner@example.test', password: 'sample-secret',
    ' 비밀번호 ': 'another-secret', PASSWORD_1: 'repeated-secret' };
  const snapshot = { empty: false, docs: [{ id: 'document-id', data: () => data }] };
  const imports = {
    '@/lib/roster-auth-sync': { readRoster: async () => ({ collection: 'users', docs: snapshot.docs }) },
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: superAdmin }) },
    '@/lib/auth-server': { isAdminEmail: async () => false, isSuperAdminEmail },
    '@/lib/firebase-admin': { getAdminDb: () => ({ collection: () => ({ get: async () => snapshot }) }) },
    '@/lib/user-roster': userRoster,
  };
  const calls = [
    loadRoute('../app/api/admin/patients/route.ts', imports).GET({}),
    loadRoute('../app/api/instructor/filtered-users/route.ts', imports).POST({ json: async () => ({}) }),
    loadRoute('../app/api/admin/check-instructors/route.ts', imports).GET({
      nextUrl: { searchParams: new URLSearchParams({ name: 'Learner' }) },
    }),
  ];
  const [roster, filtered, diagnostic] = await Promise.all(calls);
  for (const response of [roster, filtered, diagnostic]) {
    assert.equal(response.status, 200);
    assert.doesNotMatch(JSON.stringify(response.body), /sample-secret|another-secret|repeated-secret/);
  }
  assert.equal(roster.body.users[0].id, 'document-id');
  assert.equal(filtered.body.users[0].id, 'document-id');
  assert.equal(diagnostic.body.users[0].allFields.name, 'Learner');
});

test('Auth sync validates each mode and never accepts credentials from the browser', async () => {
  const attempts = [];
  const route = loadRoute('../app/api/admin/auth-push/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: superAdmin }) },
    '@/lib/user-roster': userRoster,
    '@/lib/firebase-admin': { getAdminDb: () => ({}), getAdminAuth: () => ({}) },
    '@/lib/roster-auth-sync': {
      reconcileRosterAuth: async (_db, _auth, input) => {
        attempts.push(input);
        return { collection: input.collection, failedRows: [] };
      },
    },
  });
  const invalid = await route.POST({ json: async () => ({ users: [{ email: 'forged@example.test', password: 'ignored' }] }) });
  assert.equal(invalid.status, 400);
  const response = await route.POST({ json: async () => ({ mode: 'selected', collection: 'patients',
    userIds: ['retry-id', 'retry-id'], users: [{ email: 'forged@example.test', password: 'ignored' }] }) });
  assert.equal(response.status, 200);
  assert.equal(JSON.stringify(attempts), JSON.stringify([{ mode: 'selected', collection: 'patients', userIds: ['retry-id'] }]));
  assert.doesNotMatch(JSON.stringify(response.body), /forged|ignored/);
  const auto = await route.POST({ json: async () => ({ mode: 'mirror', userIds: [] }) });
  assert.equal(auto.status, 200);
  assert.equal(JSON.stringify(attempts.at(-1)), JSON.stringify({ mode: 'mirror' }));
  const missingSnapshot = await route.POST({ json: async () => ({ mode: 'mirror-delete' }) });
  assert.equal(missingSnapshot.status, 400);
  const manual = await route.POST({ json: async () => ({ mode: 'mirror-delete', collection: 'users', userIds: [] }) });
  assert.equal(manual.status, 200);
  assert.equal(JSON.stringify(attempts.at(-1)), JSON.stringify({ mode: 'mirror-delete', collection: 'users', userIds: [] }));
});

test('highest administrator is protected from single and batch roster deletion even when self-requested', async () => {
  const deleting = [];
  const snapshots = refs => refs.map(ref => ({
    id: ref.id, ref, exists: true,
    data: () => ref.id === 'protected' ? { email: 'other@example.test', EMAIL: ' JHLEE409@GMAIL.COM ' } : { email: 'learner@example.test' },
  }));
  const imports = {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: superAdmin }) },
    '@/lib/auth-server': { isSuperAdminEmail },
    '@/lib/user-roster': userRoster,
    '@/lib/firebase-admin': {
      getAdminDb: () => ({
        collection: collection => ({ doc: id => ({ collection, id }) }),
        runTransaction: update => update({
          get: async ref => snapshots([ref])[0],
          getAll: async (...refs) => snapshots(refs),
          delete: ref => deleting.push(ref),
        }),
      }),
    },
  };
  const single = loadRoute('../app/api/admin/patients/route.ts', imports);
  const bulk = loadRoute('../app/api/admin/patients/batch-delete/route.ts', imports);
  assert.equal((await single.DELETE({ json: async () => ({ userId: 'protected' }) })).status, 403);
  assert.equal((await bulk.POST({ json: async () => ({ userIds: ['other', 'protected'] }) })).status, 403);
  assert.equal(deleting.length, 0);
  assert.equal((await bulk.POST({ json: async () => ({ collection: 'patients', userIds: ['other'] }) })).status, 200);
  assert.equal(deleting[0].collection, 'patients');
  assert.equal(deleting[0].id, 'other');
});


test('duplicate deletion requires the previewed keeper to still match in the same collection', async () => {
  const deleted = [];
  const base = { name: 'Learner', email: 'same@example.test', hospital: 'Hospital', year: 2027 };
  let keeper = { ...base, createdAt: { _seconds: 2 } };
  const rows = new Map([['remove', { ...base, createdAt: { _seconds: 1 } }]]);
  const route = loadRoute('../app/api/admin/patients/batch-delete/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: superAdmin }) },
    '@/lib/auth-server': { isSuperAdminEmail },
    '@/lib/user-roster': userRoster,
    '@/lib/firebase-admin': { getAdminDb: () => ({
      collection: name => ({ doc: id => ({ id, name }) }),
      runTransaction: run => run({
        getAll: async (...refs) => refs.map(ref => ({
          id: ref.id, ref,
          exists: ref.id === 'keep' ? Boolean(keeper) : rows.has(ref.id),
          data: () => ref.id === 'keep' ? keeper : rows.get(ref.id),
        })),
        delete: ref => deleted.push(ref.id),
      }),
    }) },
  });
  const input = { json: async () => ({ userIds: ['remove'], duplicateKeepIds: ['keep'], collection: 'users' }) };
  keeper.year = 2028;
  assert.equal((await route.POST(input)).status, 409);
  keeper = null;
  assert.equal((await route.POST(input)).status, 409);
  assert.deepEqual(deleted, []);
  keeper = { ...base, createdAt: { _seconds: 2 } };
  assert.equal((await route.POST(input)).status, 200);
  assert.deepEqual(deleted, ['remove']);
});

test('only highest administrator can change the administrator list', async () => {
  const writes = [];
  let email = 'delegated@example.test';
  const route = loadRoute('../app/api/admin/admins/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email }) },
    '@/lib/auth-server': { isSuperAdminEmail, isPrimaryAdminEmail: isSuperAdminEmail },
    '@/lib/firebase-admin': {
      getAdminDb: () => ({
        collection: () => ({
          doc: id => ({
            get: async () => ({ exists: writes.some(entry => entry.id === id) }),
            set: async values => writes.push({ id, values }),
            delete: async () => writes.push({ removed: id }),
          }),
        }),
      }),
      getAdminAuth: () => ({ getUserByEmail: async () => ({}) }),
    },
  });
  const subject = { json: async () => ({ email: 'candidate@example.test' }) };
  assert.equal((await route.POST(subject)).status, 403);
  assert.equal((await route.DELETE(subject)).status, 403);
  assert.equal(writes.length, 0);
  email = superAdmin;
  assert.equal((await route.POST(subject)).status, 200);
  assert.equal(writes[0].values.addedBy, superAdmin);
  assert.equal((await route.DELETE({ json: async () => ({ email: superAdmin }) })).status, 403);
  assert.equal((await route.DELETE(subject)).status, 200);
});

test('duplicate preview preserves the latest ID and does not combine different training years', () => {
  const shared = { name: 'Same Name', hospital: 'Training Hospital', position: 'F1', email: 'same@example.test' };
  const rows = [
    { ...shared, _id: 'previous-year', year: 2026 },
    { ...shared, _id: 'older', year: 2027, createdAt: { _seconds: 1 } },
    { ...shared, _id: 'newest', year: 2027, createdAt: { seconds: 10 } },
    { ...shared, _id: 'different-position', year: 2027, position: 'F2' },
  ];
  const groups = userRoster.getRosterDuplicateGroups(rows);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].keep._id, 'newest');
  assert.deepEqual(groups[0].remove.map(row => row._id), ['older']);
  assert.equal(rows.length, 4);
});

test('five-day submission lifecycle matches only MP4 and AVI in result folders', () => {
  const { rule } = JSON.parse(fs.readFileSync(new URL('../scripts/submitted-video-lifecycle.json', import.meta.url), 'utf8'));
  assert.equal(rule.length, 1);
  assert.equal(rule[0].action.type, 'Delete');
  const { age, isLive, matchesPrefix, matchesSuffix } = rule[0].condition;
  const matches = (name, days, live = true) => days >= age && live === isLive &&
    matchesPrefix.some(prefix => name.startsWith(prefix)) && matchesSuffix.some(suffix => name.endsWith(suffix));
  assert.equal(age, 5);
  for (const prefix of ['MT/MT_result/', 'SHT/SHT_result/', 'EMT/EMT_result/', 'LHT/LHT_result/']) {
    for (const extension of ['mp4', 'MP4', 'avi', 'aVi']) {
      const submitted = 'Simulator_training/' + prefix + 'submission.' + extension;
      assert.ok(matches(submitted, 5));
      assert.ok(!matches(submitted, 4) && !matches(submitted, 8, false));
    }
  }
  for (const name of ['Simulator_training/EMT/EMT_result/EMT_result.txt',
    'Simulator_training/EMT/EMT_result/EMT_result.pdf', 'Simulator_training/EMT/EMT_result_archive/a.mp4',
    'Simulator_training/EMT/EMT_demo.mp4', 'log/example', 'lectures/lesson.avi']) {
    assert.ok(!matches(name, 365), name);
  }
});

test('manual video cleanup leaves assessment files and similarly named learners untouched', async () => {
  const deleted = [];
  const fixtures = [
    ['F1-Learner-EMT-123.mp4', 'video/mp4'],
    ['F1-Learner-EMT_result.txt', 'text/plain'],
    ['F1-Learner-EMT-L_result.pdf', 'application/pdf'],
    ['F1-LearnerOther-EMT-123.avi', 'video/x-msvideo'],
  ];
  const route = loadRoute('../app/api/admin/delete-submitted-videos/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: superAdmin }) },
    '@/lib/firebase-admin': { getAdminStorage: () => ({ bucket: () => ({
      async getFiles({ prefix }) {
        if (!prefix.endsWith('/EMT_result/')) return [[]];
        return [fixtures.map(([name, contentType]) => ({
          name: prefix + name,
          getMetadata: async () => [{ contentType }],
          delete: async () => deleted.push(name),
        }))];
      },
    }) }) },
  });
  const response = await route.POST({ json: async () => ({ action: 'delete', users: [{ position: 'F1', name: 'Learner' }] }) });
  assert.equal(response.status, 200);
  assert.deepEqual(deleted, ['F1-Learner-EMT-123.mp4']);
});

test('admin deletion accepts only selected email addresses', async () => {
  const deleted = [];
  const route = loadRoute('../app/api/admin/auth-deletion/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: 'admin@example.com' }) },
    '@/lib/auth-server': {
      isSuperAdminEmail: () => false,
      isPrimaryAdminEmail: () => false,
    },
    '@/lib/firebase-admin': {
      getAdminAuth: () => ({
        listUsers: async () => ({ users: [
          { uid: 'selected', email: 'selected@example.com' },
          { uid: 'other', email: 'other@example.com' },
        ] }),
        deleteUser: async uid => { deleted.push(uid); },
      }),
      getAdminRealtimeDb: () => ({ ref: () => ({ push: () => ({ key: 'record', set: async () => {} }) }) }),
    },
  });

  const response = await route.POST({ json: async () => ({ userEmails: ['Selected@example.com'] }) });
  assert.equal(response.status, 200);
  assert.deepEqual(deleted, ['selected']);
});

test('admin deletion rejects a request without selected users', async () => {
  const route = loadRoute('../app/api/admin/auth-deletion/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: 'admin@example.com' }) },
    '@/lib/auth-server': { isSuperAdminEmail: () => false, isPrimaryAdminEmail: () => false },
    '@/lib/firebase-admin': { getAdminAuth: () => ({}) },
  });
  const response = await route.POST({ json: async () => ({ userEmails: [] }) });
  assert.equal(response.status, 400);
});

test('learner cannot submit a video completion file through the generic log API', async () => {
  const route = loadRoute('../app/api/log/create/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { withTrainingCycleWrite: action => action(), requireUser: async () => ({ email: 'learner@example.com' }) },
    '@/lib/firebase-admin': { getAdminStorage: () => { throw new Error('Storage should not be used'); } },
  });
  const response = await route.POST({ json: async () => ({
    fileName: 'F1-Learner-PEG-Completed',
    content: 'Email: learner@example.com\nAction: Video 80% Completed',
  }) });
  assert.equal(response.status, 403);
});
