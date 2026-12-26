import * as ownedLogs from '../lib/owned-learning-log.ts';
import * as uploadPolicy from '../lib/private-upload-policy.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function readRepo(relPath) {
    return fs.readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');
}

function loadSimulatorEmailGuard(existingPaths = new Set()) {
    const source = readRepo('lib/simulator-email-guard.ts');
    const transpiled = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText;

    const moduleObj = { exports: {} };
    const sandbox = {
        module: moduleObj,
        exports: moduleObj.exports,
        require: (id) => {
            if(id==='@/lib/owned-learning-log')return ownedLogs;
            if(id==='@/lib/private-upload-policy')return uploadPolicy;
            if (id === '@/lib/firebase-admin') {
                return {
                    getAdminStorage: () => ({
                        bucket: () => ({
                            file: (filePath) => ({
                                exists: async () => [existingPaths.has(filePath)],
                                download: async () => [Buffer.from('Email: learner@example.test')],
                            }),
                        }),
                    }),
                };
            }
            throw new Error(`Unexpected require: ${id}`);
        },
        Buffer,
        Date,
        Map,
        RegExp,
        Boolean,
    };
    vm.runInNewContext(transpiled, sandbox);
    return moduleObj.exports;
}

test('Phase 3-A: /api/user/verify requires Firebase Auth token and never checks plaintext passwords', () => {
    const verifyRoute = readRepo('app/api/user/verify/route.ts');
    const loginPage = readRepo('app/login/page.tsx');

    assert.match(verifyRoute, /await requireUser\(request\)/);
    assert.match(readRepo('lib/verified-user-profile.ts'), /isRosterInactive\(/);
    assert.match(readRepo('lib/api-auth.ts'), /lookupRosterMembership\(/);
    assert.match(verifyRoute, /isAdminEmail\(/);
    assert.doesNotMatch(verifyRoute, /userData\['비밀번호'\]/);
    assert.doesNotMatch(verifyRoute, /storedPassword/);

    const signInIdx = loginPage.indexOf('signInWithEmailAndPassword(');
    const verifyIdx = loginPage.indexOf("authenticatedFetch('/api/user/verify'");
    assert.ok(signInIdx > 0 && verifyIdx > signInIdx, 'login page must sign in via Firebase Auth before calling /api/user/verify');
    assert.match(loginPage, /await signOut\(auth\)/);
    assert.doesNotMatch(loginPage, /fetch\('\/api\/user\/verify'[\s\S]*?password/);
});

test('Phase 3-A: MT/LHT/SHT upload routes propagate completion log write failures as HTTP 500', () => {
    for (const file of [
        'app/api/mt-video-upload/route.ts',
        'app/api/lht-video-upload/route.ts',
        'app/api/sht-video-upload/route.ts',
    ]) {
        const route = readRepo(file);
        assert.match(route,/handleSimulatorUpload/);
        const src = readRepo('lib/simulator-upload-handler.ts');
        assert.doesNotMatch(src, /Continue even if log creation fails/, `${file} must not swallow log write failure`);
        assert.match(src, /완료 로그 저장에 실패했습니다/, `${file} must return 500 when log write fails`);
    }
});

test('Phase 3-A: simulator email guard enforces header safety, rate limits, and completion log checks', async () => {
    const guard = loadSimulatorEmailGuard(new Set(['log/F1-홍길동-EMT', 'log/F1-홍길동-MT']));

    assert.equal(guard.hasEmailHeaderInjection('Normal subject [EMT]'), false);
    assert.equal(guard.hasEmailHeaderInjection('Subject\r\nBcc: attacker@evil.com'), true);
    assert.equal(guard.hasEmailHeaderInjection('Subject\nInjected'), true);

    assert.equal(await guard.hasVerifiedSimulatorLog('EMT', { position: 'F1', name: '홍길동', hospital: 'AMC' }, 'learner@example.test'), true);
    assert.equal(await guard.hasVerifiedSimulatorLog('SHT', { position: 'F1', name: '홍길동', hospital: 'AMC' }, 'learner@example.test'), false);
    assert.equal(await guard.hasVerifiedSimulatorLog('EMT', { position: '', name: '홍길동', hospital: 'AMC' }, 'learner@example.test'), false);

    guard.resetSimulatorEmailRateLimitForTests();
    const base = 1_700_000_000_000;
    for (let i = 0; i < 5; i++) {
        assert.equal(guard.checkSimulatorEmailRateLimit('Learner@Hospital.org', 'EMT', base + i * 1000), true);
    }
    assert.equal(guard.checkSimulatorEmailRateLimit('learner@hospital.org', 'EMT', base + 6000), false);
    assert.equal(guard.checkSimulatorEmailRateLimit('learner@hospital.org', 'MT', base + 6000), true);
    assert.equal(guard.checkSimulatorEmailRateLimit('learner@hospital.org', 'EMT', base + 10 * 60 * 1000 + 1), true);
    guard.resetSimulatorEmailRateLimitForTests();

    for (const [file, mod] of [
        ['app/api/emt-send-email/route.ts', 'EMT'],
        ['app/api/mt-send-email/route.ts', 'MT'],
        ['app/api/lht-send-email/route.ts', 'LHT'],
        ['app/api/sht-send-email/route.ts', 'SHT'],
    ]) {
        const src = readRepo(file);
        assert.match(src, /hasEmailHeaderInjection\(subject\)/, `${file} must reject CRLF injection`);
        assert.match(src, new RegExp(`hasVerifiedSimulatorLog\\('${mod}'`), `${file} must verify ${mod} log exists`);
        assert.match(src, new RegExp(`checkSimulatorEmailRateLimit\\(access\\.email,\\s*'${mod}'\\)`), `${file} must rate-limit ${mod} email sends`);
    }
    assert.match(readRepo('app/api/emt-send-email/route.ts'), /findSimulatorResultRecipients\(access\.email, profile, submittedSelfOnly\)/);
});

test('Phase 3-A: save-on-logout uses deterministic final IDs and chunked batches below Firestore 500-op limit', () => {
    const src = readRepo('app/api/video/watch-time/save-on-logout/route.ts');
    assert.match(src, /MAX_DOCS_PER_BATCH\s*=\s*200/);
    assert.match(src, /watchTimeRef\.doc\(`final_\$\{doc\.id\}`\)/);
    assert.doesNotMatch(src, /watchTimeRef\.doc\(\)/);
    assert.match(src, /trackingMethod/);
});
