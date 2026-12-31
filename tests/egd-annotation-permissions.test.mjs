import * as directoryCore from '../lib/administrator-directory.ts';
import * as errorHandler from '../lib/error-handler.ts';
import * as cycle from '../lib/training-cycle.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function load(relative, imports) {
  const source = fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require(name) { if (name === '@/lib/error-handler') return errorHandler; assert.ok(Object.hasOwn(imports, name), name); return imports[name]; },
    console: { error() {} },
  });
  return exports;
}

class NextResponse {
  constructor(body, options = {}) { this.body = body; this.status = options.status ?? 200; this.headers = options.headers; }
  static json(body, options) { return new NextResponse(body, options); }
}

function fixture() {
  const emails = { root: 'jhlee409@gmail.com', delegate: 'appointed@example.test',
    instructor: 'instructor@example.test', student: 'student@example.test' };
  const admins = new Set([emails.delegate]);
  let writes = 0;
  const profiles = new Map(Object.entries(emails).map(([role, email]) => [email, {
    이메일: email, 이름: role, 직위: 'F1', 병원: 'Fixture Hospital',
    교육자: role === 'instructor' ? 'yes' : 'no',
    // Roster fields must never grant this permission.
    canEditEgdAnnotations: true, isAdmin: true,
  }]));
  const db = {
    doc: () => ({ get: async () => ({ exists: false }) }),
    collection(name) {
      if (name === 'admins') return { get: async () => ({ docs: [...admins].map(id => ({ id, data: () => ({}) })) }) };
      assert.ok(['users', 'patients'].includes(name));
      return { where: (_field, _op, email) => ({ limit: () => ({ get: async () => ({
        empty: !profiles.has(email), docs: profiles.has(email) ? [{ data: () => profiles.get(email) }] : [],
      }) }) }) };
    },
  };
  const firebase = {
    getAdminDb: () => db,
    getAdminStorage: () => ({ bucket: () => ({}) }),
    getAdminAuth: () => ({ verifyIdToken: async token => {
      if (!emails[token]) throw new Error('invalid token');
      return { uid: token, email: emails[token] };
    } }),
  };
  const authServer = load('../lib/auth-server.ts', { '@/lib/firebase-admin': firebase, './administrator-directory.ts': directoryCore });
  const auth = load('../lib/api-auth.ts', { './training-cycle.ts': cycle, 'next/server': { NextResponse },
    '@/lib/firebase-admin': firebase, '@/lib/auth-server': authServer,
    '@/lib/verified-user-profile': { lookupRosterMembership: async email => {
      const row = profiles.get(email);
      return row ? { status: 'active', profile: { name: row.이름, position: row.직위, hospital: row.병원, isInstructor: row.교육자 === 'yes' } } : { status: 'missing' };
    } } });
  const geometry = load('../lib/egd-f1-pilot.ts', {'./egd-completion.ts': load('../lib/egd-completion.ts', {})});
  const shapes = [{ id: 'line-1', kind: 'line', points: [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.9 }], strokeWidth: 2 }];
  const annotations = load('../app/api/egd-dx-f1-pilot/route.ts', {
    'next/server': { NextResponse }, '@/lib/api-auth': auth, '@/lib/firebase-admin': firebase,
    '@/lib/egd-f1-pilot': geometry,
    '@/lib/egd-completion-storage': { findEgdImage: async () => ({}) },
    '@/lib/egd-review-server': { checkEgdFile: async () => ({ mode: 'review' }) },
    '@/lib/egd-annotation-store': {
      AnnotationConflict: class extends Error {},
      loadF1Annotation: async () => ({ record: { shapes, editVersion: 1 } }),
      saveF1Annotation: async () => { writes++; return { editVersion: 2 }; },
    },
  });
  const profile = load('../app/api/user/profile/route.ts', {
    'next/server': { NextResponse }, '@/lib/api-auth': auth,
    '@/lib/firebase-admin': firebase, '@/lib/auth-server': authServer,
  });
  const request = (role, params = {}) => ({
    headers: { get: name => name === 'authorization' && role ? 'Bearer ' + role : null },
    nextUrl: { searchParams: new URLSearchParams({ imageName: 'fixture', imageRevision: '1:fixture.jpg', ...params }) },
    json: async () => ({ imageName: 'fixture', imageRevision: '1:fixture.jpg', editVersion: 1, shapes }),
  });
  return { admins, emails, writes: () => writes,
    profile: (role, email = emails[role]) => profile.GET(request(role, { email })),
    edit: role => annotations.GET(request(role, { edit: '1' })),
    read: role => annotations.GET(request(role)),
    save: role => annotations.PUT(request(role)),
  };
}

test('real role checks allow only the highest administrator and appointed administrators to edit EGD annotations', async () => {
  const app = fixture();
  for (const role of ['root', 'delegate', 'instructor', 'student']) {
    const allowed = role === 'root' || role === 'delegate';
    const profile = await app.profile(role);
    assert.equal(profile.status, 200);
    assert.equal(profile.body.canEditEgdAnnotations, allowed);
    assert.equal(profile.headers['Cache-Control'], 'private, no-store');
    if (role === 'delegate') assert.equal(profile.body.isInstructor, false);
    assert.equal((await app.edit(role)).status, allowed ? 200 : 403);
    const before = app.writes();
    assert.equal((await app.save(role)).status, allowed ? 200 : 403);
    assert.equal(app.writes() - before, allowed ? 1 : 0);
    assert.equal((await app.read(role)).body.annotation.shapes.length, 1);
  }
});

test('revoking an appointed administrator blocks an already open editor using the same login token', async () => {
  const app = fixture();
  assert.equal((await app.edit('delegate')).status, 200);
  app.admins.delete(app.emails.delegate);
  assert.equal((await app.profile('delegate')).body.canEditEgdAnnotations, false);
  assert.equal((await app.edit('delegate')).status, 403);
  assert.equal((await app.save('delegate')).status, 403);
  assert.equal(app.writes(), 0);
  assert.equal((await app.read('delegate')).status, 200);
});

test('a learner cannot request another administrator profile or edit without a verified token', async () => {
  const app = fixture();
  assert.equal((await app.profile('student', app.emails.root)).status, 403);
  assert.equal((await app.profile('invalid', app.emails.root)).status, 401);
  for (const role of ['', 'invalid']) {
    assert.equal((await app.edit(role)).status, 401);
    assert.equal((await app.save(role)).status, 401);
  }
  assert.equal(app.writes(), 0);
});
