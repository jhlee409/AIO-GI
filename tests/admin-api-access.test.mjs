import * as privateUpload from '../lib/private-upload.ts';
import * as uploadPolicy from '../lib/private-upload-policy.ts';
import * as ownedLogs from '../lib/owned-learning-log.ts';
import * as directoryCore from '../lib/administrator-directory.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as crypto from 'node:crypto';
import * as userRoster from '../lib/user-roster.ts';
import * as rosterHistory from '../lib/roster-history.ts';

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
    require: name => {
      const defaults = {
        '@/lib/auth-server': { readAdministratorDirectory: async () => [{ email: superAdmin }], administratorRole: (entries, email) => entries.some(entry => entry.email === email?.toLowerCase()) ? 'admin' : null },
        '@/lib/roster-auth-sync': { withRosterSyncLease: async (_db, work) => work() },
        '@/lib/roster-history': { ...rosterHistory, rosterMutationCycle: async () => ({ cycleId: 'initial', phase: 'active' }), recordRosterRemovals: () => {}, persistRosterYear: () => {} },
        '@/lib/training-cycle': { readTrainingCycle: async () => ({ cycleId: 'initial', phase: 'active' }) },
        '@/lib/user-roster': userRoster,
      };
      return defaults[name] ? { ...defaults[name], ...imports[name] } : imports[name];
    },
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
    { Email: ' trainee2@example.test ', PASSWORD: 123456, 년도: 2027, 합류일:'2027/5/1' },
    { EMAIL: ' trainee3@example.test ', Password: ' 123456 ' },
    { email: ' trainee4@example.test ', password: '  \t' },
  ];
  const response = await route.POST({ json: async () => ({
    users: [...rows, { email: ' EXISTING@example.test ', password: 'do-not-update' }, { email: 'invalid' },{email:'bad-date@example.test',합류일:'2027-02-30'}],
  }) });

  assert.equal(response.status, 200);
  assert.equal(response.body.added, rows.length);
  assert.equal(response.body.skipped, 1);
  assert.deepEqual(Array.from(response.body.invalidRows), [6,7]);
  assert.equal(response.body.results.failedRows[0].id, stored[3].ref.id);
  assert.deepEqual(Array.from(authIds), stored.map(item => item.ref.id));
  assert.ok(stored.every(({ values }) => values._rosterAddedCycle === 'initial' && Number.isFinite(Date.parse(values._rosterAddedAt))));
  const savedFields = stored.map(({ values: { createdAt, updatedAt, authPasswordPending, _rosterAddedCycle, _rosterAddedAt, ...data } }) => ({ ...data }));
  assert.deepEqual(savedFields, [
    { 이메일: 'Trainee@example.test', 비밀번호: '0012 34', 이름: ' Learner ' },
    { Email: 'trainee2@example.test', PASSWORD: '123456', 년도: 2027, 합류일:'2027-05-01' },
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

test('roster history is read only by authorized administrators and rejects unknown cycle IDs', async () => {
  let authorized = false, reads = 0;
  const route = loadRoute('../app/api/admin/roster-history/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => authorized ? { uid: 'admin' } : Object.assign(new NextResponse(), { status: 403 }) },
    '@/lib/firebase-admin': { getAdminDb: () => ({}) },
    '@/lib/roster-history': { rosterHistoryCatalog: async () => [{ cycleId: 'initial', year: 2026 }], readRosterHistory: async () => { reads++; return [{ id: 'row', 비고: '삭제 2026-06-01' }]; } },
  });
  const request = cycle => ({ nextUrl: { searchParams: new URLSearchParams({ cycle }) } });
  assert.equal((await route.GET(request('initial'))).status, 403);
  authorized = true;
  assert.equal((await route.GET(request('invalid'))).status, 404);
  assert.equal(reads, 0);
  const result = await route.GET(request('initial'));
  assert.equal(result.status, 200);
  assert.equal(result.body.users[0].비고,'삭제 2026-06-01');
  assert.equal(reads, 1);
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

test('two equal administrators can appoint or revoke each other, but a third appointment and removing the final administrator are rejected', async () => {
  const writes = [];
  let actor = 'learner@example.test', directory = null;
  const doc = { get: async () => ({ exists: Boolean(directory), data: () => directory }) };
  const legacy = { get: async () => ({ docs: [] }) };
  const db = { doc: () => doc, collection: () => legacy, runTransaction: async run => run({ get: ref => ref.get(), set: (_ref, value) => { directory = value; writes.push(value); } }) };
  const firebase = { getAdminDb: () => db, getAdminAuth: () => ({ getUserByEmail: async () => ({ disabled: false }) }) };
  const authServer = loadRoute('../lib/auth-server.ts', { '@/lib/firebase-admin': firebase, './administrator-directory.ts': directoryCore });
  const route = loadRoute('../app/api/admin/admins/route.ts', {
    'next/server': { NextResponse }, '@/lib/api-auth': { requireAdmin: async () => ({ email: actor }) },
    '@/lib/auth-server': authServer, '@/lib/firebase-admin': firebase,
  });
  const body = email => ({ json: async () => ({ email }) });
  assert.equal(await authServer.isAdminEmail(actor), false);
  assert.equal((await route.POST(body('candidate@example.test'))).status,403);
  assert.equal((await route.DELETE(body(superAdmin))).status,403);
  assert.equal(writes.length,0);
  actor=superAdmin;
  assert.equal((await route.DELETE(body(superAdmin))).status,409);
  assert.equal((await route.POST(body('second@example.test'))).status,200);
  assert.equal(directory.schemaVersion,2);
  assert.equal((await route.POST(body('third@example.test'))).status,409);
  assert.deepEqual(Array.from(directory.entries,row=>row.email),[superAdmin,'second@example.test']);
  actor='second@example.test';
  assert.equal((await route.DELETE(body(superAdmin))).status,200);
  assert.equal(await authServer.getAdministratorRole(superAdmin),null);
  assert.equal((await route.DELETE(body(actor))).status,409);
  assert.equal((await route.POST(body('third@example.test'))).status,200);
  assert.equal((await route.DELETE(body(actor))).status,200);
  assert.equal(await authServer.getAdministratorRole(actor),null);
  assert.equal((await route.POST(body('fourth@example.test'))).status,403);
  actor='third@example.test';
  assert.equal((await route.POST(body(superAdmin))).status,200);
  assert.deepEqual(Array.from(directory.entries,row=>row.email),['third@example.test',superAdmin]);
  const roleApi = loadRoute('../app/api/user/admin-role/route.ts', { 'next/server': { NextResponse }, '@/lib/api-auth': { requireUser: async request => request.email ? { email: request.email } : Object.assign(new NextResponse(), { status: 401 }) }, '@/lib/auth-server': authServer });
  assert.equal((await roleApi.GET({})).status,401);
  assert.deepEqual({...(await roleApi.GET({email:'third@example.test'})).body},{role:'admin'});
  assert.deepEqual({...(await roleApi.GET({email:superAdmin})).body},{role:'admin'});
  assert.deepEqual({...(await roleApi.GET({email:'second@example.test'})).body},{role:'user'});
  // Data saved by the superseded two-tier feature migrates only its two full-authority holders.
  directory={entries:[{email:superAdmin,role:'superadmin',appointedAt:null,appointedBy:null},{email:'third@example.test',role:'superadmin',appointedAt:null,appointedBy:null},{email:'old-delegate@example.test',role:'admin',appointedAt:null,appointedBy:null}]};
  assert.equal(await authServer.isAdminEmail('old-delegate@example.test'),false);
  assert.equal(await authServer.isAdminEmail(superAdmin),true);
  assert.equal(await authServer.isAdminEmail('third@example.test'),true);
  assert.equal((await route.DELETE(body(superAdmin))).status,200);
  assert.equal(directory.schemaVersion,2);
  assert.equal(await authServer.getAdministratorRole(superAdmin),null);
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

test('automatic upload cleanup is coordinated by the server, not an independent bucket lifecycle rule', () => {
  const indexes = JSON.parse(fs.readFileSync(new URL('../firestore.indexes.json', import.meta.url), 'utf8'));
  assert.equal(indexes.fieldOverrides.find(field => field.collectionGroup === 'upload_intents').ttl, false);
  assert.equal(fs.existsSync(new URL('../scripts/submitted-video-lifecycle.json', import.meta.url)), false);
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
    '@/lib/private-upload':privateUpload,'@/lib/private-upload-policy':uploadPolicy,
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: superAdmin }), withTrainingCycleWrite: action => action() },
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
          { uid: 'protected', email: superAdmin },
        ] }),
        deleteUser: async uid => { deleted.push(uid); },
      }),
      getAdminDb: () => ({}),
      getAdminRealtimeDb: () => ({ ref: () => ({ push: () => ({ key: 'record', set: async () => {} }) }) }),
    },
  });

  const response = await route.POST({ json: async () => ({ userEmails: ['Selected@example.com', superAdmin] }) });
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
    '@/lib/owned-learning-log': ownedLogs,
    'next/server': { NextResponse },
    '@/lib/api-auth': { withTrainingCycleWrite: action => action(), requireUser: async () => ({ email: 'learner@example.com' }) },
    '@/lib/verified-user-profile': { getVerifiedUserProfile: async () => ({ position: 'F1', name: 'Learner', hospital: 'AMC' }) },
    '@/lib/egd-variation': { EGD_VARIATION_ITEMS: [{codes: ['B2']}] },
    '@/lib/pbl-f2-publication': {}, '@/lib/pbl-progress': {},
    '@/lib/firebase-admin': { getAdminStorage: () => { throw new Error('Storage should not be used'); } },
  });
  const response = await route.POST({ json: async () => ({
    fileName: 'F1-Learner-PEG-Completed',
    content: 'Email: learner@example.com\nAction: Video 80% Completed',
  }) });
  assert.equal(response.status, 403);
});


test('mail receipt column reads the legacy representative field and prefers the explicit new value', async () => {
  const records = [
    { id: 'legacy', data: () => ({ 이메일: 'first@example.test', 교육자: 'yes', 대표여부: ' YES ', 병원: 'AMC' }) },
    { id: 'updated', data: () => ({ 이메일: 'second@example.test', 교육자: 'yes', 대표여부: 'yes', 메일수신여부: 'no', 병원: '다른병원' }) },
    { id: 'unset', data: () => ({ 이메일: 'third@example.test', 병원: 'AMC' }) },
  ];
  const route = loadRoute('../app/api/admin/patients/route.ts', {
    'next/server': { NextResponse },
    'node:crypto': crypto,
    '@/lib/user-roster': userRoster,
    '@/lib/auth-server': { isSuperAdminEmail },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: 'admin@example.test' }) },
    '@/lib/roster-auth-sync': { readRoster: async () => ({ collection: 'users', docs: records }) },
    '@/lib/firebase-admin': { getAdminDb: () => ({}) },
  });
  const response = await route.GET({});
  assert.equal(response.status, 200);
  assert.deepEqual(Array.from(response.body.users, row => row.메일수신여부), ['yes', 'no', 'no']);
  assert.ok(response.body.users.every(row => !Object.hasOwn(row, '대표여부')));
  assert.equal(records[0].data().대표여부, ' YES ');
  assert.equal(userRoster.getRosterMailReceipt({ '메일 수신 여부': 'yes' }), 'yes');
});

test('roster import and edit accept old and new mail receipt columns without rewriting unrelated data', async () => {
  const stored = [];
  const updates = [];
  const route = loadRoute('../app/api/admin/patients/route.ts', {
    'next/server': { NextResponse },
    'node:crypto': crypto,
    '@/lib/user-roster': userRoster,
    '@/lib/auth-server': { isSuperAdminEmail },
    '@/lib/api-auth': { requireAdmin: async () => ({ email: 'admin@example.test' }) },
    '@/lib/roster-auth-sync': { reconcileRosterAuth: async () => ({ collection: 'users', failedRows: [] }) },
    '@/lib/firebase-admin': {
      getAdminAuth: () => ({}),
      getAdminDb: () => ({
        collection: name => ({ name, doc: id => ({ id }) }),
        runTransaction: fn => fn({
          get: async ref => ref.id
            ? { exists: true, data: () => ({ 이메일: 'admin@example.test', 대표여부: 'yes' }) }
            : { empty: false, docs: [] },
          create(ref, values) { stored.push(values); },
          update(ref, values) { updates.push(values); },
        }),
      }),
    },
  });
  const imported = await route.POST({ json: async () => ({ users: [
    { 이메일: 'legacy@example.test', 대표여부: 'yes', 병원: 'AMC' },
    { 이메일: 'new@example.test', 메일수신여부: ' NO ', 병원: '다른병원' },
  ] }) });
  assert.equal(imported.status, 200);
  assert.deepEqual(stored.map(row => row.메일수신여부), ['yes', 'no']);
  assert.ok(stored.every(row => !Object.hasOwn(row, '대표여부')));
  assert.deepEqual(stored.map(row => row.병원), ['AMC', '다른병원']);

  const edit = fields => route.PATCH({ json: async () => ({ userId: 'record-id', collection: 'users', fields }) });
  assert.equal((await edit({ 메일수신여부: 'yes' })).status, 200);
  assert.equal(updates[0].메일수신여부, 'yes');
  assert.equal((await edit({ 대표여부: 'no' })).status, 200);
  assert.equal(updates[1].메일수신여부, 'no');
  assert.ok(!Object.hasOwn(updates[1], '대표여부'));
  assert.equal((await edit({ 이름: '수정한 이름' })).status, 200);
  assert.ok(!Object.hasOwn(updates[2], '메일수신여부'));
});

test('protected administrator roster metadata can be edited while Auth identity and deletion stay protected', async () => {
  const updates=[];
  const deletions=[];
  const route=loadRoute('../app/api/admin/patients/route.ts', {
    'next/server': { NextResponse },
    'node:crypto': crypto,
    '@/lib/api-auth': { requireAdmin: async () => ({ email: superAdmin }) },
    '@/lib/firebase-admin': { getAdminDb: () => ({
      collection: name => ({ doc: id => ({ id, collection:name }) }),
      runTransaction: work => work({
        get: async ref => ({ exists:ref.id!=='missing', data:()=>ref.id==='protected'?{ 이메일:superAdmin, 이름:'이전 이름', 메일수신여부:'no' }:{ 이메일:'learner@example.test' } }),
        update: (ref,values)=>updates.push({ref,values}),
        delete: ref=>deletions.push(ref),
      }),
    }) },
  });
  const edit=(userId,fields)=>route.PATCH({json:async()=>({userId,collection:'users',fields})});
  const saved=await edit('protected',{이름:' 수정 이름 ',병원:'AMC',직위:'staff',교육자:'yes',메일수신여부:'yes',활성상태:'yes',비밀번호:'',이메일:'other@example.test'});
  assert.equal(saved.status,200);
  assert.equal(updates.length,1);
  assert.equal(updates[0].values.이름,'수정 이름');
  assert.equal(updates[0].values.메일수신여부,'yes');
  assert.equal(updates[0].values.교육자,'yes');
  assert.ok(!Object.hasOwn(updates[0].values,'이메일'));
  assert.ok(!Object.hasOwn(updates[0].values,'비밀번호'));
  assert.ok(!Object.hasOwn(updates[0].values,'authPasswordPending'));
  assert.equal((await edit('protected',{비밀번호:'new-password-123'})).status,403);
  assert.equal((await route.DELETE({json:async()=>({userId:'protected'})})).status,403);
  assert.equal((await edit('missing',{이름:'없는 사용자'})).status,409);
  assert.equal(updates.length,1);
  assert.equal(deletions.length,0);
  assert.equal((await edit('learner',{비밀번호:'new-password-123'})).status,200);
  assert.equal(updates[1].values.authPasswordPending,true);
});