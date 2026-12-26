import * as cycle from '../lib/training-cycle.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

class NextResponse {
  static json(body, options) { return Object.assign(new NextResponse(), { body, status: options?.status || 200 }); }
}

function loadApiAuth() {
  const source = fs.readFileSync(new URL('../lib/api-auth.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const moduleStub = { exports: {} };
  vm.runInNewContext(compiled.outputText, {
    exports: moduleStub.exports,
    module: moduleStub,
    require: name => ({
      './training-cycle.ts': cycle,
      'next/server': { NextResponse },
      '@/lib/auth-server': { isAdminEmail: async email => email === 'admin@example.com' },
      '@/lib/verified-user-profile': { lookupRosterMembership: async email => ['learner@example.com','trainee@example.com'].includes(email)
        ? { status: 'active', profile: { name: 'Learner', hospital: 'Hospital A', isInstructor: email === 'learner@example.com' } }
        : { status: email === 'inactive@example.com' ? 'inactive' : 'missing' } },
      '@/lib/firebase-admin': {
        getAdminAuth: () => ({ verifyIdToken: async token => {
          if (token === 'bad') throw new Error('Invalid token');
          return { uid: 'verified', email: token + '@example.com' };
        } }),
        getAdminDb: () => ({ collection: () => ({ where: () => ({ limit: () => ({ get: async () => ({
          empty: false,
          docs: [{ data: () => ({ 교육자: 'yes', 병원: 'Hospital A' }) }],
        }) }) }) }) }),
      },
    })[name],
  });
  return moduleStub.exports;
}

const request = token => ({ headers: { get: () => token ? `Bearer ${token}` : null } });

test('admin API requires a verified administrator token', async () => {
  const { requireAdmin } = loadApiAuth();
  assert.equal((await requireAdmin(request(null))).status, 401);
  assert.equal((await requireAdmin(request('bad'))).status, 401);
  assert.equal((await requireAdmin(request('learner'))).status, 403);
  assert.equal((await requireAdmin(request('admin'))).email, 'admin@example.com');
});

test('instructor API derives hospital access from a verified identity', async () => {
  const { requireInstructor } = loadApiAuth();
  const access = await requireInstructor(request('learner'));
  assert.equal(access.email, 'learner@example.com');
  assert.equal(access.hospital, 'Hospital A');
  assert.equal(access.isAdmin, false);
});

test('registered active roster and administrator access only', async () => {
  const { requireUser } = loadApiAuth();
  for (const token of ['unregistered', 'inactive']) assert.equal((await requireUser(request(token))).status, 403);
  assert.equal((await requireUser(request('learner'))).profile.name, 'Learner');
  assert.equal((await requireUser(request('admin'))).email, 'admin@example.com');
  assert.equal((await requireUser(request('bad'))).status, 401);
});

test('administrator report access is independent of instructor designation or hospital; ordinary trainees are rejected', async () => {
  const { requireInstructor } = loadApiAuth();
  const administrator = await requireInstructor(request('admin'));
  assert.equal(administrator.isAdmin, true);
  assert.equal(administrator.hospital, '');
  assert.equal((await requireInstructor(request('trainee'))).status, 403);
  assert.equal((await requireInstructor(request(null))).status, 401);
});
