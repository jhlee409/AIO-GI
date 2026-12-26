import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { NextResponse } from 'next/server.js';
import * as cycle from '../lib/training-cycle.ts';
import * as userRoster from '../lib/user-roster.ts';
import * as watchTime from '../lib/report-watch-time.ts';
import * as errorHandler from '../lib/error-handler.ts';

function loadTs(relativePath, imports = {}, extra = {}) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    Buffer,
    Date,
    Set,
    console: { log() {}, error() {}, warn() {} },
    require(name) {
      if (name === '@/lib/error-handler') return errorHandler;
      if (name === '@/lib/user-roster') return userRoster;
      if (Object.hasOwn(imports, name)) return imports[name];
      throw new Error('Unexpected import: ' + name);
    },
    ...extra,
  });
  return exports;
}

test('log/create blocks EMT/MT/SHT/LHT forgery and cross-user overwrites while allowing valid CPX, PBL, and EGD variation logs', async () => {
  const saved = new Map();
  const route = loadTs('../app/api/log/create/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': {
      withTrainingCycleWrite: action => action(),
      requireUser: async () => ({ uid: 'u1', email: 'learner@example.test' }),
    },
    '@/lib/verified-user-profile': {
      getVerifiedUserProfile: async () => ({ position: 'F1', name: '홍길동', hospital: 'AMC' }),
    },
    '@/lib/auth-server': { isAdminEmail: async () => false },
    '@/lib/firebase-admin': {
      getAdminStorage: () => ({
        bucket: () => ({
          file: path => ({ save: async buf => { saved.set(path, buf.toString('utf8')); } }),
        }),
      }),
    },
  });

  const post = (fileName, content = 'Email: learner@example.test\nAction: Test') =>
    route.POST({ json: async () => ({ fileName, content }) });

  // Blocked forged server-evaluated modules & arbitrary files
  for (const forged of [
    'F1-홍길동-EMT',
    'F1-홍길동-EMT-L',
    'F1-홍길동-MT',
    'F1-홍길동-SHT',
    'F1-홍길동-LHT',
    'F1-홍길동-A1-Completed',
    'F1-홍길동-Arbitrary',
  ]) {
    assert.equal((await post(forged)).status, 403, `Expected 403 for forged log ${forged}`);
  }

  // Blocked cross-user overwrite (IDOR) even for allowed CPX/PBL suffixes
  for (const otherUser of ['F1-피해자-CPX_01', 'F2-피해자-PBL_F2_01-Completed', 'F1-피해자-A1']) {
    assert.equal((await post(otherUser)).status, 403, `Expected 403 for cross-user log ${otherUser}`);
  }
  assert.equal(saved.size, 0);

  // Allowed legitimate own logs
  for (const valid of ['F1-홍길동-CPX_01', 'F1-홍길동-PBL_F2_03-Completed', 'F1-홍길동-B2']) {
    const res = await post(valid);
    assert.equal(res.status, 200, `Expected 200 for legitimate log ${valid}`);
    assert.ok(saved.has('log/' + valid));
  }
});

test('video/watch-time enforces server profile to prevent cross-user log filename squatting and supports admin fallback', async () => {
  const savedLogs = new Map();
  let isAdmin = false;
  let profile = { position: 'F1', name: '본인', hospital: 'AMC' };

  const route = loadTs('../app/api/video/watch-time/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': {
      withTrainingCycleWrite: action => action(),
      requireUser: async () => ({ uid: 'u1', email: 'user@example.test' }),
    },
    '@/lib/verified-user-profile': { getVerifiedUserProfile: async () => profile },
    '@/lib/auth-server': { isAdminEmail: async () => isAdmin },
    '@/lib/report-watch-time': watchTime,
    '@/lib/firebase-admin': {
      getAdminDb: () => ({
        collection: () => ({
          add: async data => ({
            id: 's1',
            get: async () => ({ data: () => data }),
            update: async () => {},
          }),
        }),
      }),
      getAdminStorage: () => ({
        bucket: () => ({
          file: key => ({
            exists: async () => [savedLogs.has(key)],
            save: async content => { savedLogs.set(key, content.toString('utf8')); },
          }),
        }),
      }),
    },
  });

  // Learner tries to spoof victim's position & name; server writes under verified profile instead
  const spoofAttempt = await route.POST({
    json: async () => ({
      email: 'user@example.test',
      position: 'F2',
      name: '피해자',
      hospital: 'Other',
      videoUrl: 'https://example.test/peg.mp4',
      videoTitle: 'PEG',
      category: 'Advanced course for F1',
      duration: 100,
      watchedTime: 90,
      action: 'update',
    }),
  });
  assert.equal(spoofAttempt.status, 200);
  assert.equal(savedLogs.has('log/F2-피해자-PEG-Completed'), false);
  assert.equal(savedLogs.has('log/F1-본인-PEG-Completed'), true);

  // Inactive / missing non-admin user is rejected
  profile = null;
  isAdmin = false;
  const inactiveRes = await route.POST({
    json: async () => ({
      email: 'user@example.test',
      position: 'F1',
      name: '비활성',
      videoUrl: 'https://example.test/peg.mp4',
      videoTitle: 'PEG',
      category: 'Advanced course for F1',
      duration: 100,
      watchedTime: 90,
      action: 'update',
    }),
  });
  assert.equal(inactiveRes.status, 403);

  // Admin without roster entry is still permitted
  isAdmin = true;
  const adminRes = await route.POST({
    json: async () => ({
      email: 'user@example.test',
      position: 'Admin',
      name: '관리자',
      videoUrl: 'https://example.test/peg.mp4',
      videoTitle: 'PEG',
      category: 'Advanced course for F1',
      duration: 100,
      watchedTime: 90,
      action: 'update',
    }),
  });
  assert.equal(adminRes.status, 200);
  assert.equal(savedLogs.has('log/Admin-관리자-PEG-Completed'), true);
});

test('verified-user-profile blocks inactive users and matches mixed-case emails across roster fields', async () => {
  const rows = [
    { 이메일: 'active@example.test', 직위: 'F1', 이름: '활성', 병원: 'AMC', 활성상태: 'yes' },
    { Email: 'inactive@example.test', 직위: 'F2', 이름: '비활성', 병원: 'AMC', 활성상태: 'no' },
  ];
  const mod = loadTs('../lib/verified-user-profile.ts', {
    '@/lib/firebase-admin': {
      getAdminDb: () => ({
        collection: col => ({
          where: (field, _op, value) => ({
            limit: () => ({
              get: async () => {
                if (col !== 'users') return { empty: true, docs: [] };
                const hit = rows.find(r => r[field] === value);
                return hit ? { empty: false, docs: [{ data: () => hit }] } : { empty: true, docs: [] };
              },
            }),
          }),
        }),
      }),
    },
  });

  assert.deepEqual({ ...(await mod.getVerifiedUserProfile('Active@Example.Test')) }, {
    position: 'F1',
    name: '활성',
    hospital: 'AMC',
  });
  assert.equal(await mod.getVerifiedUserProfile('inactive@example.test'), null);
});

test('requireInstructor rejects inactive instructors even when instructor flag is yes', async () => {
  const authMod = loadTs('../lib/api-auth.ts', {
    './training-cycle.ts': cycle,
    'next/server': { NextResponse },
    '@/lib/auth-server': { isAdminEmail: async () => false },
    '@/lib/firebase-admin': {
      getAdminAuth: () => ({ verifyIdToken: async () => ({ uid: 'u2', email: 'inst@example.test' }) }),
      getAdminDb: () => ({
        collection: () => ({
          where: () => ({
            limit: () => ({
              get: async () => ({
                empty: false,
                docs: [{ data: () => ({ 교육자: 'yes', 병원: 'AMC', 활성상태: 'no' }) }],
              }),
            }),
          }),
        }),
      }),
    },
  });
  const res = await authMod.requireInstructor({ headers: { get: () => 'Bearer valid-token' } });
  assert.equal(res.status, 403);
});

test('logout-status checks revoked tokens, returns 401 on invalid token, and hides other-user log existence', async () => {
  let checkRevokedArg = null;
  const route = loadTs('../app/api/learning/logout-status/route.ts', {
    'next/server': { NextResponse },
    '@/lib/firebase-admin': {
      getAdminAuth: () => ({
        verifyIdToken: async (token, checkRevoked) => {
          checkRevokedArg = checkRevoked;
          if (token === 'revoked') throw new Error('auth/id-token-revoked');
          return { uid: 'u1', email: 'me@example.test' };
        },
      }),
      getAdminDb: () => ({}),
      getAdminStorage: () => ({
        bucket: () => ({
          file: path => ({
            exists: async () => [path === 'log/F1-Other-CPX_01'],
            download: async () => [Buffer.from('Email: other@example.test\nAction: CPX')],
          }),
        }),
      }),
    },
    '@/lib/learning-review-status': { evaluateVideoAttempt: () => 'complete' },
    '@/lib/egd-completion-storage': { legacyEgdImageHash: () => undefined },
    '@/lib/egd-completion': { EGD_LOG_PREFIX: 'log_EGD_Lesion_Dx/', getEgdCompletionPath: () => '', readEgdCompletionFile: () => null },
  });

  const revokedRes = await route.POST({
    headers: new Headers({ Authorization: 'Bearer revoked' }),
    json: async () => ({ attempts: [] }),
  });
  assert.equal(revokedRes.status, 401);
  assert.equal(checkRevokedArg, true);

  const probeRes = await route.POST({
    headers: new Headers({ Authorization: 'Bearer valid' }),
    json: async () => ({
      attempts: [
        { key: 'log/F1-Other-CPX_01', email: 'me@example.test', label: 'CPX', kind: 'log', completedLocally: false },
        { key: 'log/F1-Missing-CPX_01', email: 'me@example.test', label: 'CPX', kind: 'log', completedLocally: false },
      ],
    }),
  });
  assert.equal(probeRes.status, 200);
  const body = await probeRes.json();
  assert.equal(body.results[0].state, 'incomplete');
  assert.equal(body.results[1].state, 'incomplete');
});

test('admin/delete-content deletes only the authoritative contents/ storagePath from Firestore', async () => {
  const deletedStorage = [];
  const deletedDocs = [];
  const docs = new Map([
    ['good-id', { storagePath: 'contents/video/123_demo.mp4' }],
    ['bad-id', { storagePath: 'secret/ugi-education-program-member.xlsx' }],
  ]);
  const route = loadTs('../app/api/admin/delete-content/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ uid: 'a1', email: 'admin@example.test' }) },
    '@/lib/firebase-admin': {
      getAdminDb: () => ({
        collection: () => ({
          doc: id => ({
            get: async () => ({ exists: docs.has(id), data: () => docs.get(id) }),
            delete: async () => { deletedDocs.push(id); },
          }),
        }),
      }),
      getAdminStorage: () => ({
        bucket: () => ({
          file: path => ({ delete: async () => { deletedStorage.push(path); } }),
        }),
      }),
    },
  });

  // Client passes malicious storagePath, but server ignores it and deletes authoritative contents/ path
  const ok = await route.POST({ json: async () => ({ id: 'good-id', storagePath: 'secret/ugi-education-program-member.xlsx' }) });
  assert.equal(ok.status, 200);
  assert.deepEqual(deletedStorage, ['contents/video/123_demo.mp4']);
  assert.deepEqual(deletedDocs, ['good-id']);

  // Document pointing outside contents/ is rejected
  const bad = await route.POST({ json: async () => ({ id: 'bad-id', storagePath: 'contents/fake.mp4' }) });
  assert.equal(bad.status, 400);
  assert.deepEqual(deletedStorage, ['contents/video/123_demo.mp4']);
});

test('admin/auth-restore validates recordKey against path traversal and uses crypto.randomBytes', async () => {
  const route = loadTs('../app/api/admin/auth-restore/route.ts', {
    'node:crypto': crypto,
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireAdmin: async () => ({ uid: 'a1', email: 'admin@example.test' }) },
    '@/lib/auth-server': { administratorRole: () => null, readAdministratorDirectory: async () => [] },
    '@/lib/roster-auth-sync': { withRosterSyncLease: (_db, fn) => fn() },
    '@/lib/firebase-admin': {
      getAdminAuth: () => ({}),
      getAdminDb: () => ({}),
      getAdminRealtimeDb: () => ({ ref: () => { throw new Error('Should not touch RTDB for invalid key'); } }),
    },
  });

  for (const badKey of ['../other', 'a/b', '', 'key with space']) {
    const res = await route.POST({ json: async () => ({ recordKey: badKey }) });
    assert.equal(res.status, 400);
  }
  const src = fs.readFileSync(new URL('../app/api/admin/auth-restore/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Math\.random\(/);
  assert.match(src, /randomBytes\(18\)/);
});
