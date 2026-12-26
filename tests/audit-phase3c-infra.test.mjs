import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function readJson(relPath) {
    return JSON.parse(fs.readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8'));
}

function readText(relPath) {
    return fs.readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');
}

test('Phase 3-C: firebase.json wires firestore.indexes.json, database.rules.json, and non-breaking security headers', () => {
    const firebaseConfig = readJson('firebase.json');
    assert.equal(firebaseConfig.firestore?.rules, 'firestore.rules');
    assert.equal(firebaseConfig.firestore?.indexes, 'firestore.indexes.json');
    assert.equal(firebaseConfig.database?.rules, 'database.rules.json');
    assert.equal(firebaseConfig.storage?.rules, 'storage.rules');

    const headers = firebaseConfig.hosting?.[0]?.headers ?? [];
    const globalBlock = headers.find((block) => block.source === '**');
    assert.ok(globalBlock, 'firebase.json must define global ** security headers');

    const headerMap = Object.fromEntries(globalBlock.headers.map((h) => [h.key, h.value]));
    assert.equal(headerMap['X-Content-Type-Options'], 'nosniff');
    assert.equal(headerMap['X-Frame-Options'], 'SAMEORIGIN');
    assert.equal(headerMap['Referrer-Policy'], 'strict-origin-when-cross-origin');
    assert.equal(headerMap['Permissions-Policy'], 'camera=(), geolocation=()');
    assert.doesNotMatch(headerMap['Permissions-Policy'], /microphone/, 'CPX realtime voice requires microphone access');

    const adminBlock = headers.find((block) => block.regex === '^/admin(/.*)?$');
    assert.ok(adminBlock, 'existing /admin Cache-Control header must remain intact');
});

test('Phase 3-C: database.rules.json denies all client access and firestore.indexes.json declares composite indexes', () => {
    const dbRules = readJson('database.rules.json');
    assert.deepEqual(dbRules, { rules: { '.read': false, '.write': false } });

    const fsIndexes = readJson('firestore.indexes.json');
    assert.ok(Array.isArray(fsIndexes.indexes) && fsIndexes.indexes.length >= 3);
    const groups = new Set(fsIndexes.indexes.map((idx) => idx.collectionGroup));
    assert.ok(groups.has('emtJobs'));
    assert.ok(groups.has('video_watch_times'));
});

test('Phase 3-C: python-server deployment scripts target Artifact Registry instead of legacy gcr.io app images', () => {
    for (const relPath of [
        'python-server/cloudbuild.yaml',
        'python-server/deploy.ps1',
        'python-server/deploy.sh',
    ]) {
        const text = readText(relPath);
        assert.match(text, /docker\.pkg\.dev/, `${relPath} must target Artifact Registry`);
        assert.doesNotMatch(text, /gcr\.io\/\$\{?_?PROJECT_ID\}?\//, `${relPath} must not push app images to legacy gcr.io`);
        if (relPath !== 'python-server/cloudbuild.yaml') {
            assert.match(text, /--no-allow-unauthenticated/, `${relPath} must preserve private Cloud Run IAM`);
            assert.match(text, /ALLOWED_STORAGE_BUCKET=amcgi-bulletin\.appspot\.com/);
            assert.match(text, /ALLOWED_VIDEO_PREFIX=Simulator_training\/EMT\/EMT_result\//);
        } else {
            assert.doesNotMatch(text, /^\s*- 'deploy'\s*$/m, 'build worker must not deploy Cloud Run');
            assert.match(text, /test_emt_roll_route\.py/);
            assert.match(text, /test_emtl_turn_route\.py/);
        }
    }
});
