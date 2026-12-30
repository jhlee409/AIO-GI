import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import * as learning from '../lib/learning-session.ts';
import { EGD_IMAGE_SHA256, getEgdCompletionPath, parseEgdCaseId } from '../lib/egd-completion.ts';

const require = createRequire(import.meta.url);
const pageText = fs.readFileSync(new URL('../app/(public)/courses/[category]/page.tsx', import.meta.url), 'utf8');
const page = ts.createSourceFile('page.tsx', pageText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const course = page.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'CoursePage');
const statements = course.body.statements;
const functions = ['egdCaseState', 'withEgdCaseExit', 'openEgdDxCase', 'closeEgdDxCase'].map(name => {
  const node = statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(node, 'Actual course function: ' + name);
  return node.getText(page);
});
const guard = statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations
  .some(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === 'confirmActiveLearningExit'));
const cleanup = statements.find(node => ts.isExpressionStatement(node) && node.getText(page).includes('egdCaseLoadRef.current?.abort()'));
assert.ok(guard && cleanup);
const setters = statements.filter(ts.isVariableStatement).flatMap(node => [...node.declarationList.declarations])
  .filter(node => ts.isArrayBindingPattern(node.name)).map(node => node.name.elements[1]?.name?.getText(page)).filter(Boolean);
const navigationCode = ts.transpileModule([guard.getText(page), ...functions, cleanup.getText(page),
  'exports.open = openEgdDxCase; exports.close = closeEgdDxCase;'].join('\n'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const cases = ['4월_duo_01', '4월_eso_02', '4월_sto_03'];
let fixtureNumber = 0;

function deferred() {
  let resolve;
  const promise = new Promise(complete => { resolve = complete; });
  return { promise, resolve };
}

function fixture(t) {
  const email = `navigation-${++fixtureNumber}@example.test`;
  const originalFetch = globalThis.fetch;
  const storage = new Map();
  globalThis.window = { dispatchEvent() {} };
  globalThis.localStorage = { getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
  const state = {};
  const calls = [];
  const completed = new Set();
  let gate;
  let imageFailure = false;
  let progressFailure = false;
  let pendingReady = deferred();
  let scopeCleanup;
  const json = (value, status = 200) => new Response(JSON.stringify(value), {
    status, headers: { 'Content-Type': 'application/json' },
  });
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init?.method });
    const body = JSON.parse(init.body);
    if (url === '/api/log/egd-lesion-dx') {
      if (!progressFailure) completed.add('log_EGD_Lesion_Dx/' + body.fileName);
      return json({}, progressFailure ? 503 : 200);
    }
    assert.equal(url, '/api/learning/logout-status');
    return json({ results: body.attempts.map(attempt => ({ key: attempt.key,
      state: completed.has(attempt.key) ? 'complete' : 'incomplete' })) });
  };
  const context = {
    exports: {}, ...learning, EGD_IMAGE_SHA256, getEgdCompletionPath, parseEgdCaseId,
    user: { uid: 'fixture-uid', email, getIdToken: async () => 'fixture-token' }, userProfile: {},
    category: 'advanced', selectedItem: 'egd-lesion-dx', readOnlyEgd: false,
    selectedEgdGroup: { level: 'F1', mode: 'current', cases: cases.map(code => ({ code })) },
    submittingEgdDx: false, submittingEgdDxF2: false, egdCaseLoadRef: { current: null },
    React: { useCallback: callback => callback }, AbortController,
    CustomEvent: class { constructor(type) { this.type = type; } }, window: globalThis.window,
    useEffect: effect => { scopeCleanup = effect(); },
    alert: message => { throw new Error(message); },
    setPendingLearningExit: value => { state.pending = value; pendingReady.resolve(value); },
    authenticatedFetch: async (input, init) => {
      calls.push({ url: input, method: 'GET' });
      const url = new URL(input, 'https://fixture.invalid');
      const name = url.searchParams.get('imageName');
      const version = url.searchParams.get('version');
      if (url.pathname === '/api/egd-dx-image-url') {
        if (gate) { const current = gate; gate = null; current.started.resolve(); await current.promise; }
        if (imageFailure) return json({ error: 'Fixture image failure' }, 404);
        return json({ url: `/fixture/${version}/${name}.jpg`, imageRevision: '123:' + name + '.jpg', imageSha256: 'a'.repeat(64), completionYear: 2026, canComplete: true });
      }
      assert.equal(url.pathname, '/api/egd-dx-docx-content');
      assert.ok(init.signal);
      return json({ text: `${version}:${name}:${url.searchParams.get('fileNumber')}` });
    },
  };
  for (const setter of setters) {
    if (context[setter]) continue;
    const key = setter[3].toLowerCase() + setter.slice(4);
    context[setter] = value => { state[key] = value; };
  }
  vm.runInNewContext(navigationCode, context);
  t.after(() => { learning.clearLearningAttempts(email); globalThis.fetch = originalFetch; });
  return {
    state, calls, context, open(level, name) { context.selectedEgdGroup = { level, mode: 'current', cases: cases.map(code => ({ code })) }; return context.exports.open(level, name); }, close: context.exports.close,
    dialog: () => state.pending ? Promise.resolve(state.pending) : pendingReady.promise,
    decide(leave) { const dialog = state.pending; state.pending = null; pendingReady = deferred(); dialog.decide(leave); },
    holdImage() { gate = { ...deferred(), started: deferred() }; return gate; },
    failImage() { imageFailure = true; },
    cleanup: () => scopeCleanup(),
    async progress(fail = false) {
      progressFailure = fail;
      const active = learning.getActiveLearningAttempt();
      return learning.trackedLearningFetch('/api/log/egd-lesion-dx', { method: 'POST',
        body: JSON.stringify({ fileName: active.key.split('/').pop(), content: 'Email: ' + email }) });
    },
  };
}

test('F1 and F2 keep the current case when the existing incomplete warning is cancelled', async t => {
  for (const version of ['F1', 'F2']) {
    const app = fixture(t);
    await app.open(version, cases[0]);
    const selected = version === 'F1' ? 'selectedEgdDxImage' : 'selectedEgdDxImageF2';
    const before = app.calls.length;
    const moving = app.open(version, cases[1]);
    const dialog = await app.dialog();
    assert.equal(dialog.reason, 'incomplete');
    assert.match(dialog.label, new RegExp(version + ': ' + cases[0]));
    await app.open(version, cases[2]);
    await app.close(version);
    assert.equal(app.calls.length, before);
    assert.equal(app.state[selected], cases[0]);
    app.decide(false);
    await moving;
    assert.equal(app.state[selected], cases[0]);
    assert.equal(app.state.changingEgdCase, false);
  }
});

test('next-case navigation clears the old case and binds the new documents to the new image revision', async t => {
  for (const version of ['F1', 'F2']) {
    const app = fixture(t);
    await app.open(version, cases[0]);
    const suffix = version === 'F1' ? '' : 'F2';
    app.state['showEgdDxInstruction2' + suffix] = true;
    const gate = app.holdImage();
    const moving = app.open(version, cases[1]);
    await app.dialog();
    app.decide(true);
    await gate.started.promise;
    assert.equal(app.state['selectedEgdDxImage' + suffix], cases[1]);
    assert.equal(app.state['egdDxImageUrl' + suffix], null);
    assert.equal(app.state['showEgdDxInstruction2' + suffix], false);
    assert.notEqual(learning.getActiveLearningAttempt()?.email, app.context.user.email);
    assert.equal(app.state.egdPhoto, null);
    await app.open(version, cases[2]);
    assert.equal(app.state['selectedEgdDxImage' + suffix], cases[1]);
    gate.resolve();
    await moving;
    assert.match(app.state['egdDxImageUrl' + suffix], new RegExp(cases[1]));
    assert.equal(app.state['egdDxInstruction1' + suffix], `${version}:${cases[1]}:1`);
    assert.equal(app.state['egdDxInstruction2' + suffix], `${version}:${cases[1]}:2`);
    const nextDocuments = app.calls.map(call => new URL(call.url, 'https://fixture.invalid'))
      .filter(url => url.pathname === '/api/egd-dx-docx-content' && url.searchParams.get('imageName') === cases[1]);
    assert.equal(nextDocuments.length, 2);
    assert.ok(nextDocuments.every(url => url.searchParams.get('imageRevision') === '123:' + cases[1] + '.jpg'));
    assert.equal(app.calls.filter(call => call.url === '/api/log/egd-lesion-dx').length, 0);
  }
});

test('a verified progress log allows moving while the next and reopened cases still need their own progress action', async t => {
  const app = fixture(t);
  await app.open('F1', cases[0]);
  assert.equal((await app.progress()).ok, true);
  await app.open('F1', cases[1]);
  assert.equal(app.state.pending, undefined);
  assert.equal(app.state.selectedEgdDxImage, cases[1]);
  const returning = app.open('F1', cases[0]);
  assert.equal((await app.dialog()).reason, 'incomplete');
  app.decide(true);
  await returning;
  const leavingAgain = app.open('F1', cases[1]);
  assert.equal((await app.dialog()).reason, 'incomplete');
  app.decide(false);
  await leavingAgain;
  assert.equal(app.state.selectedEgdDxImage, cases[0]);
});

test('a failed progress transmission keeps the existing failed-save warning on next-case navigation', async t => {
  const app = fixture(t);
  await app.open('F2', cases[0]);
  assert.equal((await app.progress(true)).status, 503);
  const moving = app.open('F2', cases[1]);
  assert.equal((await app.dialog()).reason, 'failed');
  app.decide(false);
  await moving;
  assert.equal(app.state.selectedEgdDxImageF2, cases[0]);
});

test('finish uses the same warning and returns to the list only after leaving is approved', async t => {
  const app = fixture(t);
  await app.open('F1', cases[0]);
  const staying = app.close('F1');
  await app.dialog();
  app.decide(false);
  await staying;
  assert.equal(app.state.showEgdDxImage, true);
  const leaving = app.close('F1');
  await app.dialog();
  app.decide(true);
  await leaving;
  assert.equal(app.state.showEgdDxImage, false);
  assert.equal(app.state.selectedEgdDxImage, null);
  assert.equal(learning.getActiveLearningAttempt(), null);
});

test('image failures show a clean error state and do not leave case navigation locked', async t => {
  const app = fixture(t);
  app.failImage();
  await app.open('F2', cases[0]);
  assert.equal(app.state.egdDxImageUrlF2, null);
  assert.equal(app.state.egdDxImageErrorF2, 'Fixture image failure');
  assert.equal(app.state.showEgdDxImageF2, true);
  assert.equal(app.state.changingEgdCase, false);
  assert.equal(learning.getActiveLearningAttempt(), null);
  await app.close('F2');
  assert.equal(app.state.showEgdDxImageF2, false);
});

test('changing course scope aborts pending loads so their responses cannot overwrite the new screen', async t => {
  const app = fixture(t);
  const gate = app.holdImage();
  const opening = app.open('F1', cases[0]);
  await gate.started.promise;
  app.cleanup();
  app.state.egdDxImageUrl = 'new-context-image';
  app.state.egdDxInstruction1 = 'new-context-question';
  gate.resolve();
  await opening;
  assert.equal(app.state.egdDxImageUrl, 'new-context-image');
  assert.equal(app.state.egdDxInstruction1, 'new-context-question');
  assert.equal(app.state.changingEgdCase, false);
});

test('case arrows stop at both ends and all controls disable during a pending transition', () => {
  const source = fs.readFileSync(new URL('../app/(public)/courses/[category]/components/EgdCaseNavigation.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, require });
  for (const [currentCase, busy, expected] of [
    [cases[0], false, [true, false, false]], [cases[2], false, [false, true, false]],
    [cases[1], true, [true, true, true]], [null, false, [true, true, false]],
  ]) {
    const html = renderToStaticMarkup(React.createElement(exports.default, {
      cases, currentCase, busy, onSelect() {}, onClose() {},
    }));
    const buttons = [...html.matchAll(/<button\b([^>]*)>/g)];
    assert.equal(buttons.length, 3);
    assert.deepEqual(buttons.map(button => /\bdisabled=""/.test(button[1])), expected);
    assert.match(html, /aria-label="이전 증례"/);
    assert.match(html, /aria-label="다음 증례"/);
  }
});


test('read-only EGD inspection browses and closes current cases without starting or posting learning attempts',async t=>{
 const app=fixture(t);app.context.readOnlyEgd=true;
 await app.open('F1',cases[0]);assert.equal(app.state.egdPhoto.canComplete,false);
 assert.equal(Boolean(learning.getActiveLearningAttempt()),false);
 await app.open('F1',cases[1]);await app.close('F1');
 assert.equal(app.calls.some(call=>call.method==='POST'),false);
});
