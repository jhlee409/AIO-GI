import { buildResultMessage,newResultMail } from '../lib/simulator-result-mail.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function readRepo(relPath) {
    return fs.readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');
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

test('Phase 3-A: MT/LHT/SHT upload routes do not report success before completion log is persisted', () => {
    for (const file of [
        'app/api/mt-video-upload/route.ts',
        'app/api/lht-video-upload/route.ts',
        'app/api/sht-video-upload/route.ts',
    ]) {
        const route = readRepo(file);
        assert.match(route,/handleSimulatorUpload/);
        const src = readRepo('lib/simulator-upload-handler.ts');
        assert.doesNotMatch(src, /Continue even if log creation fails/, `${file} must not swallow log write failure`);
        assert.match(src, /완료 로그 저장에 실패했습니다/);assert.match(src,/success:false,pending:true/);assert.match(src,/status:202/);
    }
});

test('Phase 3-A: former client mail endpoints are status-only and server-generated mail strips header injection',()=>{
    const record=newResultMail({submissionId:'emt-fixture',module:'EMT',cycleId:'cycle',mode:'cloud',ownerUid:'uid',ownerEmail:'owner@example.test',position:'F1',name:'Fixture\r\nBcc: attacker@test.example',hospital:'AMC',selfOnly:true,submittedAt:'2026-12-26T00:00:00Z',outcome:'passed',reportUrl:'https://evil.example/path'});
    const message=buildResultMessage(record,'owner@example.test');
    assert.doesNotMatch(message.subject,/[\r\n]/);assert.doesNotMatch(message.text,/https:\/\/evil/);
    const guard=readRepo('lib/simulator-email-guard.ts');assert.match(guard,/record.ownerEmail/);assert.match(guard,/record.ownerUid/);assert.doesNotMatch(guard,/sendMail|body\.subject|body\.instructors/);
    for(const module of ['emt','mt','lht','sht']){const source=readRepo('app/api/'+module+'-send-email/route.ts');assert.match(source,/handleSimulatorResultMailStatus/);assert.doesNotMatch(source,/sendMail|nodemailer/);}
});

test('Phase 3-A: save-on-logout uses deterministic final IDs and chunked batches below Firestore 500-op limit', () => {
    const src = readRepo('app/api/video/watch-time/save-on-logout/route.ts');
    assert.match(src, /MAX_DOCS_PER_BATCH\s*=\s*200/);
    assert.match(src, /watchTimeRef\.doc\(`final_\$\{doc\.id\}`\)/);
    assert.doesNotMatch(src, /watchTimeRef\.doc\(\)/);
    assert.match(src, /trackingMethod/);
});
