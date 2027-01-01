import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { generateKeyPairSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { inspectDevelopmentFirebase, ensureDevelopmentFirebase, copyEnvironmentFile } from '../scripts/dev-firebase-setup.mjs';
import { versions } from '../scripts/toolchain.mjs';

const require = createRequire(import.meta.url);
const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey;
const client = {
  NEXT_PUBLIC_FIREBASE_API_KEY: 'AIza' + 'A'.repeat(35),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: 'demo-aio-gi.firebaseapp.com',
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-aio-gi',
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: 'demo-aio-gi.appspot.com',
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: '123456789',
  NEXT_PUBLIC_FIREBASE_APP_ID: '1:123456789:web:abcdef123456',
};
const server = { FIREBASE_PROJECT_ID: 'demo-aio-gi', FIREBASE_CLIENT_EMAIL: 'fixture@demo-aio-gi.iam.gserviceaccount.com', FIREBASE_PRIVATE_KEY: privateKey };
const values = { ...client, ...server };
const dotenv = object => Object.entries(object).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join('\n') + '\n';
async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aio-firebase-new-pc-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(?:PATH|PATHEXT|SYSTEMROOT|COMSPEC|WINDIR|TEMP|TMP)$/i.test(key)));
  Object.assign(env, { USERPROFILE: directory, HOME: directory, APPDATA: path.join(directory, 'appdata'), LOCALAPPDATA: path.join(directory, 'localappdata') });
  return { directory, env };
}
function capture() { let text = ''; return { output: { write(value) { text += value; } }, text: () => text }; }

test('bare clone reports required settings without creating files or exposing values', async t => {
  const options = await fixture(t);
  const state = await inspectDevelopmentFirebase(options);
  assert.equal(state.ready, false);
  assert.equal(state.issues.length, 7);
  assert.equal(await fs.stat(path.join(options.directory, '.env.local')).catch(() => null), null);
  const terminal = capture();
  await assert.rejects(ensureDevelopmentFirebase({ ...options, ...terminal, interactive: false }), /대화형 터미널/);
  assert.match(terminal.text(), /npm run dev/);
  assert.match(terminal.text(), /ADC/);
});

test('example files and malformed values are rejected without printing private contents', async t => {
  const options = await fixture(t);
  await fs.copyFile(new URL('../.env.example', import.meta.url), path.join(options.directory, '.env.local'));
  let state = await inspectDevelopmentFirebase(options);
  assert.equal(state.ready, false);
  assert.ok(state.issues.some(issue => issue.reason.includes('예시')));
  await fs.writeFile(path.join(options.directory, '.env.local'), dotenv({ ...values, FIREBASE_PRIVATE_KEY: 'SECRET_BAD_KEY_NEVER_LOG', NEXT_PUBLIC_FIREBASE_API_KEY: 'SECRET_BAD_API_NEVER_LOG' }));
  const terminal = capture();
  await assert.rejects(ensureDevelopmentFirebase({ ...options, ...terminal, interactive: false }));
  assert.doesNotMatch(terminal.text(), /SECRET_BAD/);
  assert.match(terminal.text(), /FIREBASE_PRIVATE_KEY/);
});

test('complete configuration starts immediately and preserves original bytes and parent environment', async t => {
  const options = await fixture(t), file = path.join(options.directory, '.env.local');
  const content = Buffer.from('\ufeff' + dotenv({ ...values, OPENAI_API_KEY: 'unrelated-preserved' }).replaceAll('\n', '\r\n'));
  await fs.writeFile(file, content);
  const before = JSON.stringify(options.env);
  const state = await ensureDevelopmentFirebase({ ...options, interactive: true, ask: () => { throw Error('must not prompt'); } });
  assert.equal(state.ready, true);
  assert.equal(state.credentialMode, 'environment');
  assert.deepEqual(await fs.readFile(file), content);
  assert.equal(JSON.stringify(options.env), before);
});

test('Next development file precedence and dotenv expansion match the server', async t => {
  const options = await fixture(t);
  await fs.writeFile(path.join(options.directory, '.env.local'), dotenv({ ...values, NEXT_PUBLIC_FIREBASE_API_KEY: 'your_api_key' }));
  await fs.writeFile(path.join(options.directory, '.env.development.local'), `PROJECT_ALIAS=demo-aio-gi\nNEXT_PUBLIC_FIREBASE_PROJECT_ID=\u0024{PROJECT_ALIAS}\nNEXT_PUBLIC_FIREBASE_API_KEY=${client.NEXT_PUBLIC_FIREBASE_API_KEY}\n`);
  assert.equal((await inspectDevelopmentFirebase(options)).ready, true);
  options.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = 'localhost';
  assert.equal((await inspectDevelopmentFirebase(options)).ready, true);
  options.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'your_inherited_bad_value';
  assert.equal((await inspectDevelopmentFirebase(options)).ready, false);
});

test('mixed projects and incomplete explicit credentials are blocked even with ADC available', async t => {
  const options = await fixture(t);
  await fs.writeFile(path.join(options.directory, '.env.local'), dotenv({ ...values, FIREBASE_PROJECT_ID: 'different-project' }));
  assert.ok((await inspectDevelopmentFirebase(options)).issues.some(issue => issue.key === 'FIREBASE_PROJECT_ID'));
  await fs.writeFile(path.join(options.directory, '.env.local'), dotenv({ ...client, FIREBASE_CLIENT_EMAIL: server.FIREBASE_CLIENT_EMAIL }));
  assert.ok((await inspectDevelopmentFirebase(options)).issues.some(issue => issue.key === 'FIREBASE_PRIVATE_KEY'));
});

test('explicit service account ADC file is checked locally and invalid explicit paths do not fall back', async t => {
  const options = await fixture(t), adc = path.join(options.directory, 'credentials.json');
  await fs.writeFile(path.join(options.directory, '.env.local'), dotenv(client));
  await fs.writeFile(adc, JSON.stringify({ type: 'service_account', project_id: client.NEXT_PUBLIC_FIREBASE_PROJECT_ID, client_email: server.FIREBASE_CLIENT_EMAIL, private_key: privateKey }));
  options.env.GOOGLE_APPLICATION_CREDENTIALS = adc;
  assert.equal((await inspectDevelopmentFirebase(options)).credentialMode, 'adc');
  // ADC can belong to a different project with explicitly granted target permissions.
  await fs.writeFile(adc, JSON.stringify({ type: 'service_account', project_id: 'separate-identity-project', client_email: server.FIREBASE_CLIENT_EMAIL, private_key: privateKey }));
  assert.equal((await inspectDevelopmentFirebase(options)).ready, true);
  await fs.writeFile(adc, 'malformed-json-with-secret');
  const state = await inspectDevelopmentFirebase(options);
  assert.equal(state.ready, false);
  assert.doesNotMatch(JSON.stringify(state), /malformed-json-with-secret/);
});

test('standard gcloud ADC supports an existing user login without invoking login or network', async t => {
  const options = await fixture(t);
  await fs.writeFile(path.join(options.directory, '.env.local'), dotenv(client));
  const file = process.platform === 'win32' ? path.join(options.env.APPDATA, 'gcloud/application_default_credentials.json') : path.join(options.directory, '.config/gcloud/application_default_credentials.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ type: 'authorized_user', client_id: 'fixture-id', client_secret: 'fixture-secret', refresh_token: 'fixture-token' }));
  assert.equal((await inspectDevelopmentFirebase(options)).ready, true);
  options.env.GOOGLE_APPLICATION_CREDENTIALS = path.join(options.directory, 'missing.json');
  assert.equal((await inspectDevelopmentFirebase(options)).ready, false);
});

test('interactive import handles quoted space paths and resumes in the same invocation', async t => {
  const options = await fixture(t), source = path.join(options.directory, 'handed over.env');
  const content = dotenv(values);
  await fs.writeFile(source, content);
  const answers = ['1', `"${source}"`], terminal = capture();
  const result = await ensureDevelopmentFirebase({ ...options, ...terminal, interactive: true, ask: async () => answers.shift() });
  assert.equal(result.ready, true);
  assert.match(terminal.text(), /이어서 실행/);
  assert.equal(await fs.readFile(source, 'utf8'), content);
  assert.equal(await fs.readFile(path.join(options.directory, '.env.local'), 'utf8'), content);
  assert.doesNotMatch(terminal.text(), /BEGIN PRIVATE KEY/);
});

test('template creation and manual editing recheck actual saved settings', async t => {
  const options = await fixture(t), target = path.join(options.directory, '.env.local');
  await fs.copyFile(new URL('../.env.example', import.meta.url), path.join(options.directory, '.env.example'));
  let edits = 0;
  const answers = ['2', ''];
  const result = await ensureDevelopmentFirebase({ ...options, ...capture(), interactive: true,
    ask: async () => { const answer = answers.shift(); if (answer === '') await fs.writeFile(target, dotenv(values)); return answer; },
    openEditor: file => { assert.equal(file, target); edits++; } });
  assert.equal(result.ready, true);
  assert.equal(edits, 1);
});

test('existing settings are never overwritten by import or template creation', async t => {
  const options = await fixture(t), target = path.join(options.directory, '.env.local'), source = path.join(options.directory, 'source.env');
  const original = 'OPENAI_API_KEY=keep-existing\n# preserve exact bytes\n';
  await fs.writeFile(target, original); await fs.writeFile(source, dotenv(values));
  await fs.copyFile(new URL('../.env.example', import.meta.url), path.join(options.directory, '.env.example'));
  const answers = ['1', source, '2', '', '0'], terminal = capture();
  let edits = 0;
  await assert.rejects(ensureDevelopmentFirebase({ ...options, ...terminal, interactive: true, ask: async () => answers.shift(), openEditor: () => { edits++; } }), /중단/);
  assert.equal(await fs.readFile(target, 'utf8'), original);
  assert.equal(edits, 1);
  assert.match(terminal.text(), /보호/);
});

test('exclusive import protects a concurrently created destination', async t => {
  const { directory } = await fixture(t), source = path.join(directory, 'source.env'), target = path.join(directory, '.env.local');
  await fs.writeFile(source, 'synthetic-only');
  const results = await Promise.allSettled([copyEnvironmentFile(source, target), copyEnvironmentFile(source, target)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(await fs.readFile(source, 'utf8'), await fs.readFile(target, 'utf8'));
});

test('actual npm dev entry blocks Next on missing settings and forwards arguments after valid setup', { skip: process.platform !== 'win32', timeout: 60000 }, async t => {
  const options = await fixture(t), dir = options.directory, node = process.execPath;
  const npm = path.join(path.dirname(node), 'node_modules/npm/bin/npm-cli.js');
  if (process.versions.node !== versions.node || !await fs.stat(npm).catch(() => null)) { t.skip('Pinned Windows Node/npm required'); return; }
  for (const name of ['node.cmd', 'scripts/toolchain.mjs', 'scripts/workstation-settings.mjs', 'scripts/next-dev.mjs', 'scripts/dev-firebase-setup.mjs', 'config/development-toolchain.json']) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.copyFile(new URL('../' + name, import.meta.url), path.join(dir, name));
  }
  const packages = { 'node_modules/next': { version: '1.0.0' }, 'node_modules/@next/env': { version: '1.0.0' }, 'node_modules/firebase-tools': { version: versions.firebase } };
  const pkg = { name: 'aio-firebase-fixture', version: '1.0.0', scripts: { dev: 'node scripts/toolchain.mjs task dev' }, dependencies: { next: '1.0.0', '@next/env': '1.0.0' }, devDependencies: { 'firebase-tools': versions.firebase } };
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify(pkg));
  for (const [name, metadata] of Object.entries(packages)) {
    await fs.mkdir(path.join(dir, name), { recursive: true });
    await fs.writeFile(path.join(dir, name, 'package.json'), JSON.stringify(metadata));
  }
  await fs.copyFile(require.resolve('@next/env'), path.join(dir, 'node_modules/@next/env/index.js'));
  await fs.writeFile(path.join(dir, 'package-lock.json'), JSON.stringify({ packages }));
  await fs.writeFile(path.join(dir, 'node_modules/.package-lock.json'), JSON.stringify({ packages }));
  const cli = path.join(dir, 'node_modules/firebase-tools/cli.js');
  await fs.writeFile(cli, `console.log('${versions.firebase}')`);
  const state = path.join(options.env.LOCALAPPDATA, 'AIO-GI/toolchains');
  await fs.mkdir(state, { recursive: true });
  await fs.writeFile(path.join(state, 'current.json'), JSON.stringify({ node: versions.node, npm: versions.npm, firebase: versions.firebase, nodePath: node, cliRoot: dir, cli }));
  await fs.mkdir(path.join(dir, 'node_modules/next/dist/bin'), { recursive: true });
  await fs.writeFile(path.join(dir, 'node_modules/next/dist/bin/next'), [
    "const fs=require('fs'),path=require('path'),{spawnSync}=require('child_process');",
    "fs.writeFileSync('next-started.json',JSON.stringify(process.argv.slice(2)));",
    "const nested=spawnSync(process.env.ComSpec,['/d','/c','node --version'],{cwd:path.join(process.cwd(),'node_modules','next'),encoding:'utf8',windowsHide:true});",
    "fs.writeFileSync('next-child.json',JSON.stringify({status:nested.status,version:nested.stdout?.trim(),pathLength:process.env.PATH.length,pathKeys:Object.keys(process.env).filter(key=>key.toUpperCase()==='PATH').length}));",
  ].join('\n'));
  // Exercise cmd.exe's inherited PATH limit even on a PC with a short PATH.
  const pathKey=Object.keys(options.env).find(key=>key.toUpperCase()==='PATH') || 'Path';
  let longPath=options.env[pathKey] || '';
  do { longPath+=';'+path.join(dir,'missing-path-'+longPath.length); } while(longPath.length<10000);
  options.env[pathKey]=longPath;
  const run = () => spawnSync(node, [npm, 'run', 'dev', '--', '--hostname', '127.0.0.1', '--port', '3182'], { cwd: dir, env: options.env, encoding: 'utf8', timeout: 25000, windowsHide: true });
  let result = run();
  assert.notEqual(result.status, 0);
  assert.match(result.stdout + result.stderr, /Firebase/);
  assert.equal(await fs.stat(path.join(dir, 'next-started.json')).catch(() => null), null);
  await fs.writeFile(path.join(dir, '.env.local'), dotenv(values));
  result = run();
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, 'next-started.json'), 'utf8')), ['dev', '--hostname', '127.0.0.1', '--port', '3182']);
  const nested=JSON.parse(await fs.readFile(path.join(dir,'next-child.json'),'utf8'));
  assert.equal(nested.status,0);
  assert.equal(nested.version,'v'+versions.node);
  assert.ok(nested.pathLength<=6000);
  assert.equal(nested.pathKeys,1);
  assert.equal(options.env[pathKey],longPath);
});
