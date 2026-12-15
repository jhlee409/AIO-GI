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
  const imageName = '4월_sto_01';
  const key = egd.parseEgdCaseId('F1', imageName);
  const oldPath = egd.getEgdCompletionPath('uid_1', key);
  records.set(oldPath, 'Historical completion');
  let generation = '1';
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
    '@/lib/api-auth': { requireUser: async () => access },
    '@/lib/egd-completion': egd,
    '@/lib/egd-completion-storage': {
      egdImageRevision: () => generation + ':' + imageName + '.png',
      findEgdImage: async (_bucket, level, name) => ({ name: 'EGD_Dx_training/' + level + '/images/' + name + '.png' }),
    },
    '@/lib/egd-f1-pilot': { f1ImageFileName },
    '@/lib/egd-selected-image': {
      getEgdImageHash: async (_bucket, path, requested) => {
        assert.equal(path, 'EGD_Dx_training/F1/images/' + imageName + '.png');
        assert.equal(requested, generation);
        return sha;
      },
    },
  };
  const source = fs.readFileSync(new URL('../app/api/log/egd-lesion-dx/route.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, Buffer, console, require: name => imports[name] });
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
  access = { uid: 'uid-2', email: 'second@example.test' };
  assert.equal((await record('3')).status, 403);
  const other = await record('3', 'Email: second@example.test');
  assert.equal(egd.readEgdCompletionFile(other.body.path).uid, 'uid-2');
});
