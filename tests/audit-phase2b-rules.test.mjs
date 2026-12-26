import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('storage.rules denies all direct client access after server-issued uploads', () => {
  const rules = fs.readFileSync(new URL('../storage.rules', import.meta.url), 'utf8');
  for (const denied of ['EGD_Dx_training', 'log_EGD_Lesion_Dx', 'log', 'secret']) {
    assert.match(rules, new RegExp(`match /${denied}/\\{allPaths=\\*\\*\\}\\s*\\{\\s*allow read, write: if false;\\s*\\}`));
  }
  assert.doesNotMatch(rules, /allow read:\s*if true;/);
  assert.doesNotMatch(rules, /match \/\{top\}\/\{allPaths=\*\*\}/);
  assert.match(rules, /match \/\{allPaths=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.match(rules, /Simulator_training\/\{module\}\/\{resultFolder\}\/\{fileName\}/);
  assert.doesNotMatch(rules,/request\.auth|allow (?:read|write|create|update|delete): if (?!false)/);
  assert.match(rules, /match \/contents\/\{mediaType\}\/\{fileName\}/);
  assert.match(rules,/match \/Simulator_training.*?\{ allow read, write: if false; \}/);
});

test('firestore.rules locks down all collections (Option A total default-deny matching live production)', () => {
  const rules = fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  assert.match(rules, /rules_version\s*=\s*'2';/);
  for (const denied of [
    'users',
    'patients',
    'admin_jobs',
    'admins',
    'emtJobs',
    'video_watch_times',
    'user_sessions',
    'lecture_list',
    'pblF2Publication',
    'pblF2Revisions',
    '_training_cycle_writers',
    'retired_auth_identities',
    'contents',
  ]) {
    assert.match(rules, new RegExp(`match /${denied}/\\{document=\\*\\*\\}\\s*\\{\\s*allow read, write: if false;\\s*\\}`), denied);
  }
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.doesNotMatch(rules, /allow\s+(?:read|write|create|update|delete|get|list):\s*if\s+(?!false;)/);
});

test('firebase.json and .firebaseignore wire firestore.rules and exclude secret and expert_videos', () => {
  const firebaseJson = JSON.parse(fs.readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'));
  assert.equal(firebaseJson.firestore?.rules, 'firestore.rules');
  assert.equal(firebaseJson.storage?.rules, 'storage.rules');
  const ignore = firebaseJson.hosting?.[0]?.ignore ?? [];
  assert.ok(ignore.includes('secret/**'));
  assert.ok(ignore.includes('expert_videos/**'));
  assert.ok(ignore.includes('.local/**'));

  const firebaseIgnore = fs.readFileSync(new URL('../.firebaseignore', import.meta.url), 'utf8');
  assert.match(firebaseIgnore, /^secret\/\*\*$/m);
  assert.match(firebaseIgnore, /^expert_videos\/\*\*$/m);
});
