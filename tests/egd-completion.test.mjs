import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as egd from '../lib/egd-completion.ts';

class NextResponse {
  static json(body, options) {
    return { body, status: options?.status ?? 200 };
  }
}

test('EGD completion writes once for each account and case, including requests from legacy tabs', async () => {
  const records = new Map();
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
  };
  const source = fs.readFileSync(new URL('../app/api/log/egd-lesion-dx/route.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(js, { exports, Buffer, console, require: name => imports[name] });
  const send = body => exports.POST({ json: async () => body });
  const first = await send({
    fileName: 'F1-Same Name-F1_04월_sto_01',
    content: 'Email: first@example.test\nAction: Progress Button Click',
  });
  assert.equal(first.status, 200);
  assert.equal(egd.readEgdCompletionFile(first.body.path).uid, 'uid_1');

  const repeat = await send({ level: 'F1', imageName: '4월_sto_01.png', content: 'Email: first@example.test\nRepeated' });
  assert.equal(repeat.body.path, first.body.path);
  assert.doesNotMatch(records.get(first.body.path), /Repeated/);

  access = { uid: 'uid-2', email: 'second@example.test' };
  const other = await send({ fileName: 'F1-Same Name-F1_04월_sto_01', content: 'Email: second@example.test' });
  assert.equal(other.status, 200);
  assert.notEqual(other.body.path, first.body.path);
  assert.equal(egd.readEgdCompletionFile(other.body.path).uid, 'uid-2');
  assert.equal(records.size, 2);
  assert.equal((await send({ level: 'F1', imageName: '4월_sto_01', content: 'Email: first@example.test' })).status, 403);
});
