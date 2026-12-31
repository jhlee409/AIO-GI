import * as joiningRoster from '../lib/user-roster.ts';
import * as applicability from '../lib/report-applicability.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { NextResponse } from 'next/server.js';
import * as XLSX from 'xlsx';
import * as errorHandler from '../lib/error-handler.ts';
import * as reportWatchTime from '../lib/report-watch-time.ts';
import * as reportLogMatch from '../lib/report-log-match.ts';
import * as egdVariation from '../lib/egd-variation.ts';
import * as egdCompletion from '../lib/egd-completion.ts';
import * as ownedLogs from '../lib/owned-learning-log.ts';
import * as imagePolicy from '../lib/emt-image-policy.ts';
import * as pblProgress from '../lib/pbl-progress.ts';
import * as cpxProgress from '../lib/cpx-progress.ts';
import * as providerCost from '../lib/cpx-provider-cost.ts';

const root = path.resolve(import.meta.dirname, '..');

function loadModule(relPath, imports = {}, globals = {}, cache = new Map()) {
    const filename = path.join(root, relPath);
    if (cache.has(filename)) return cache.get(filename);
    if (relPath.endsWith('.json')) return JSON.parse(fs.readFileSync(filename, 'utf8'));
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
        fileName: filename,
    });
    const exports = {};
    cache.set(filename, exports);
    vm.runInNewContext(compiled.outputText, {
        exports, process, AbortSignal, console: { log() {}, warn() {}, error() {}, time() {}, timeEnd() {} },
        Buffer, URL, Date, Set, Map, Math, Number, String, Array, Object, Boolean, RegExp, JSON,
        ...globals,
        require(id) {
            if (Object.hasOwn(imports, id)) return imports[id];
            if (!id.startsWith('.')) throw new Error(`Unexpected import ${id} in ${relPath}`);
            const resolved = path.relative(root, path.resolve(path.dirname(filename), id));
            return loadModule(resolved.endsWith('.json') || resolved.endsWith('.ts') ? resolved : resolved + '.ts', imports, globals, cache);
        },
    });
    return exports;
}

function createSyntheticEnv() {
    const storageFiles = new Map(); // path -> { buffer: Buffer, metadata: Record<string, any> }
    const firestoreDocs = new Map(); // fullPath -> data

    firestoreDocs.set('admin_jobs/training_cycle', { cycleId: 'cycle-2026', phase: 'active' });

    // Seed learners + admin roster entries
    const learners = [
        { id: 'u-f1', 이메일: 'f1.learner@amc.test', 직위: 'F1', 이름: '김일년', 병원: 'AMC', 활성상태: 'yes' },
        { id: 'u-f2', 이메일: 'f2.learner@amc.test', 직위: 'F2', 이름: '박이년', 병원: 'AMC', 활성상태: 'yes' },
        { id: 'u-admin-roster', 이메일: 'admin.tester@amc.test', 직위: 'F1', 이름: '관리자시험', 병원: 'AMC', 활성상태: 'yes', 관리자: 'yes' },
    ];
    for (const u of learners) firestoreDocs.set(`users/${u.id}`, u);

    // Seed template workbook for generate-report ('report format' sheet)
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([['카테고리', '강의명'], ['', '이름']]);
    XLSX.utils.book_append_sheet(wb, ws, 'report format');
    const templateBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    storageFiles.set('templates/lecture-list.xlsx', {
        buffer: templateBuf,
        metadata: { size: String(templateBuf.length), generation: '1', timeCreated: new Date().toISOString() },
    });

    // Seed lecture_list covering every module type
    const lectures = [
        { id: 'l1', 순서: 1, 카테고리: 'Dx EGD 실전 강의', 강의제목: 'Stomach_benign', 동영상: 'yes' },
        { id: 'l2', 순서: 2, 카테고리: 'Simulator Basic Course', 강의제목: 'MT', 동영상: 'no' },
        { id: 'l3', 순서: 3, 카테고리: 'Simulator Basic Course', 강의제목: 'SHT', 동영상: 'no' },
        { id: 'l4', 순서: 4, 카테고리: 'Simulator Basic Course', 강의제목: 'EMT', 동영상: 'no' },
        { id: 'l5', 순서: 5, 카테고리: 'Simulator Advanced Course', 강의제목: 'LHT', 동영상: 'no' },
        { id: 'l6', 순서: 6, 카테고리: 'AI Hx. taking training', 강의제목: 'CPX_01', 동영상: 'no' },
        { id: 'l7', 순서: 7, 카테고리: 'AI Hx. taking training', 강의제목: 'CPX_02', 동영상: 'no' },
        { id: 'l8', 순서: 8, 카테고리: 'Advanced course for F2', 강의제목: 'PBL_F2_01', 동영상: 'no' },
        { id: 'l9', 순서: 9, 카테고리: 'Advanced course for F2', 강의제목: 'PBL_F2_02', 동영상: 'no' },
        { id: 'l10', 순서: 10, 카테고리: 'EGD lesion Dx F1', 강의제목: 'F1_12월', 동영상: 'no' },
    ];
    for (const l of lectures) firestoreDocs.set(`lecture_list/${l.id}`, l);

    const makeDocSnap = (fullPath) => {
        const exists = firestoreDocs.has(fullPath);
        const data = exists ? firestoreDocs.get(fullPath) : undefined;
        return {
            id: fullPath.split('/').pop(),
            ref: makeDocRef(fullPath),
            exists,
            data: () => data,
            get: (fieldPath) => fieldPath.split('.').reduce((acc, k) => (acc && typeof acc === 'object' ? acc[k] : undefined), data),
        };
    };

    const makeDocRef = (fullPath) => ({
        path: fullPath,
        id: fullPath.split('/').pop(),
        get: async () => makeDocSnap(fullPath),
        set: async (data) => { firestoreDocs.set(fullPath, data); },
        update: async (patch) => {
            const cur = firestoreDocs.get(fullPath) || {};
            firestoreDocs.set(fullPath, { ...cur, ...patch });
        },
        delete: async () => { firestoreDocs.delete(fullPath); },
    });

    const queryCollection = (colName, filters = []) => ({
        where: (field, op, value) => queryCollection(colName, [...filters, { field, op, value }]),
        select: () => queryCollection(colName, filters),
        limit: () => queryCollection(colName, filters),
        get: async () => {
            const prefix = colName + '/';
            const docs = [];
            for (const [fullPath] of firestoreDocs) {
                if (!fullPath.startsWith(prefix)) continue;
                if (fullPath.slice(prefix.length).includes('/')) continue;
                const snap = makeDocSnap(fullPath);
                const matches = filters.every(({ field, op, value }) => {
                    const v = snap.get(field);
                    if (op === '==') return v === value;
                    if (op === 'in') return Array.isArray(value) && value.includes(v);
                    return false;
                });
                if (matches) docs.push(snap);
            }
            return { empty: docs.length === 0, docs };
        },
        doc: (docId) => makeDocRef(`${colName}/${docId || 'auto_' + Math.random().toString(36).slice(2)}`),
    });

    const db = {
        doc: (fullPath) => makeDocRef(fullPath),
        collection: (colName) => queryCollection(colName),
        runTransaction: async (fn) => fn({
            get: (ref) => ref.get(),
            set: (ref, data) => { firestoreDocs.set(ref.path, data); },
        }),
    };

    const makeFileHandle = (filePath) => ({
        name: filePath,
        exists: async () => [storageFiles.has(filePath)],
        download: async () => {
            const entry = storageFiles.get(filePath);
            if (!entry) throw Object.assign(new Error('Not found: ' + filePath), { code: 404 });
            return [entry.buffer];
        },
        getMetadata: async () => {
            const entry = storageFiles.get(filePath);
            if (!entry) throw Object.assign(new Error('Not found: ' + filePath), { code: 404 });
            return [entry.metadata];
        },
        save: async (buf, opts = {}) => {
            if (opts?.preconditionOpts?.ifGenerationMatch === 0 && storageFiles.has(filePath)) {
                throw Object.assign(new Error('Precondition failed'), { code: 412 });
            }
            const buffer = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), 'utf8');
            const nowIso = new Date().toISOString();
            storageFiles.set(filePath, {
                buffer,
                metadata: {
                    size: String(buffer.length),
                    generation: String(Date.now()),
                    timeCreated: nowIso,
                    updated: nowIso,
                    ...(opts?.metadata || {}),
                },
            });
        },
        getSignedUrl: async () => ['https://signed.example.test/' + encodeURIComponent(filePath)],
        delete: async () => { storageFiles.delete(filePath); },
    });

    const bucket = {
        name: 'fixture-bucket',
        file: (filePath) => makeFileHandle(filePath),
        getFiles: async ({ prefix = '' } = {}) => {
            const list = [];
            for (const [filePath, entry] of storageFiles) {
                if (filePath.startsWith(prefix)) {
                    const h = makeFileHandle(filePath);
                    h.metadata = entry.metadata;
                    list.push(h);
                }
            }
            return [list];
        },
    };

    return { db, bucket, storageFiles, firestoreDocs, learners };
}

test('End-to-end: all 6 module families + admin preview/report reflection match 각모듈수료기준.md', async () => {
    const env = createSyntheticEnv();
    const { db, bucket, storageFiles, firestoreDocs, learners } = env;

    // Helper: current signed-in actor (swappable between admin, F1 learner, F2 learner)
    let actor = { uid: 'uid-admin-preview', email: 'jhlee409@gmail.com', isAdmin: true, hospital: 'AMC', profile: null };
    const getProfileByEmail = (email) => {
        const found = learners.find(l => l.이메일.toLowerCase() === email.toLowerCase());
        return found ? { position: found.직위, name: found.이름, hospital: found.병원 } : null;
    };

    const sharedImports = {
        'next/server': { NextResponse },
        '@/lib/error-handler': errorHandler,
        '@/lib/firebase-admin': {
            getAdminDb: () => db,
            getAdminStorage: () => ({ bucket: () => bucket }),
            getAdminAuth: () => ({ getUsers: async () => ({ users: [] }) }),
        },
        '@/lib/api-auth': {
            requireUser: async () => ({ ...actor, profile: getProfileByEmail(actor.email) }),
            requireInstructor: async () => ({ uid: actor.uid, email: actor.email, isAdmin: actor.isAdmin, hospital: actor.hospital }),
            withTrainingCycleWrite: (action) => action(),
        },
        '@/lib/verified-user-profile': {
            getVerifiedUserProfile: async (email) => getProfileByEmail(email),
        },
        '@/lib/auth-server': {
            isAdminEmail: async (email) => email === 'jhlee409@gmail.com' || email === 'admin.tester@amc.test',
        },
        '@/lib/owned-learning-log': ownedLogs,
        '@/lib/report-watch-time': reportWatchTime,
        '@/lib/report-log-match': reportLogMatch,
        '@/lib/egd-variation': egdVariation,
        '@/lib/egd-completion': egdCompletion,
        '@/lib/emt-image-policy': imagePolicy,
        '@/lib/pbl-progress': pblProgress,
        '@/lib/cpx-progress': cpxProgress,
        '@/lib/cpx-provider-cost': providerCost,
    };

    // 1. Video watch-time route: 79% (incomplete) vs 80% (complete) + preview-only admin
    const watchRoute = loadModule('app/api/video/watch-time/route.ts', {
        ...sharedImports,
        '@/lib/verified-video-watch': {
            storageVideoObject: () => 'Lectures/Stomach_benign.mp4',
            courseWatchIdentity: () => ({ title: 'Stomach_benign', category: 'Dx EGD 실전 강의' }),
            isGeneralWatchCategory: () => false,
            readTrustedVideoDuration: async () => ({ duration: 100, generation: 1 }),
            watchAttemptDocumentId: (uid, attemptId) => `${uid}_${attemptId}`,
            acceptedWatchSeconds: (_dur, watched) => watched,
        },
    });

    // 1a. Preview-only admin (not in learner roster) -> reviewOnly: true, no watch record written
    actor = { uid: 'uid-admin-preview', email: 'jhlee409@gmail.com', isAdmin: true, hospital: 'AMC', profile: null };
    const adminPreviewVideo = await watchRoute.POST({
        json: async () => ({
            email: 'jhlee409@gmail.com', videoUrl: 'https://storage/Lectures/Stomach_benign.mp4',
            videoTitle: 'Stomach_benign', category: 'Dx EGD 실전 강의', duration: 100, watchedTime: 90,
            attemptId: 'attempt-admin-01', action: 'update',
        }),
    });
    assert.equal(adminPreviewVideo.status, 200);
    assert.equal((await adminPreviewVideo.json()).reviewOnly, true);

    // 1b. F1 learner watches 79% -> NOT completed ('79%')
    actor = { uid: 'uid-f1', email: 'f1.learner@amc.test', isAdmin: false, hospital: 'AMC' };
    const f1Watch79 = await watchRoute.POST({
        json: async () => ({
            email: 'f1.learner@amc.test', videoUrl: 'https://storage/Lectures/Stomach_benign.mp4',
            videoTitle: 'Stomach_benign', category: 'Dx EGD 실전 강의', duration: 100, watchedTime: 79,
            attemptId: 'attempt-f1-0001', action: 'update',
        }),
    });
    assert.equal(f1Watch79.status, 200);
    assert.equal((await f1Watch79.json()).thresholdReached, false);

    // 1c. Roster-registered admin watches 80% -> COMPLETED ('yes')
    actor = { uid: 'uid-admin-roster', email: 'admin.tester@amc.test', isAdmin: true, hospital: 'AMC' };
    const adminRosterWatch80 = await watchRoute.POST({
        json: async () => ({
            email: 'admin.tester@amc.test', videoUrl: 'https://storage/Lectures/Stomach_benign.mp4',
            videoTitle: 'Stomach_benign', category: 'Dx EGD 실전 강의', duration: 100, watchedTime: 80,
            attemptId: 'attempt-adm-0001', action: 'update',
        }),
    });
    assert.equal(adminRosterWatch80.status, 200);
    assert.equal((await adminRosterWatch80.json()).thresholdReached, true);

    // 2. Simulator MT / SHT / LHT via REAL lib/simulator-upload-handler.ts
    const simHandler = loadModule('lib/simulator-upload-handler.ts', {
        ...sharedImports,
        '@/lib/private-upload': {
            claimPrivateUpload: async (_db, _bucket, uploadId, _access, type, _key, _a, _b, meta) => ({
                id: uploadId, type, ...meta,
            }),
            submittedVideoLink: (id) => `/api/submitted-video/${id}`,
            UploadAccessError: class UploadAccessError extends Error { constructor(m, s = 403) { super(m); this.status = s; } },
        },
        '@/lib/auth-server': {
            administratorRole: (_dir, email) => (email === 'jhlee409@gmail.com' || email === 'admin.tester@amc.test' ? 'admin' : null),
            readAdministratorDirectory: async () => [],
        },
        '@/lib/emt-cloud-tasks': { getEmtQueueMode: () => 'local' },
        '@/lib/simulator-submission': {
            finalizeSimulatorSubmission: async (_db, bkt, id) => {
                const [, mod] = id.split(':');
                const logPath = `log/F1-관리자시험-${mod}`;
                await bkt.file(logPath).save(Buffer.from(`\uFEFFEmail: admin.tester@amc.test\nName: 관리자시험\nPosition: F1\nAction: ${mod} Video Upload\n`, 'utf8'));
                return { logPath, notification: { sent: true, selfOnly: true } };
            },
            noteSimulatorCompletionFailure: async () => {},
            SimulatorSourceUnavailable: class SimulatorSourceUnavailable extends Error {},
        },
    });
    const mtRoute = loadModule('app/api/mt-video-upload/route.ts', { '@/lib/simulator-upload-handler': simHandler });
    const shtRoute = loadModule('app/api/sht-video-upload/route.ts', { '@/lib/simulator-upload-handler': simHandler });
    const lhtRoute = loadModule('app/api/lht-video-upload/route.ts', { '@/lib/simulator-upload-handler': simHandler });

    // Preview-only admin without learner profile -> 403 (does not pollute reports)
    actor = { uid: 'uid-admin-preview', email: 'jhlee409@gmail.com', isAdmin: true, hospital: 'AMC', profile: null };
    const previewMt = await mtRoute.POST({ json: async () => ({ uploadId: 'up:MT', userEmail: 'jhlee409@gmail.com' }) });
    assert.equal(previewMt.status, 403);

    // Roster-registered admin -> MT, SHT, LHT succeed (200) and appear as 'yes' in report
    actor = { uid: 'uid-admin-roster', email: 'admin.tester@amc.test', isAdmin: true, hospital: 'AMC' };
    for (const [route, mod] of [[mtRoute, 'MT'], [shtRoute, 'SHT'], [lhtRoute, 'LHT']]) {
        const res = await route.POST({ json: async () => ({ uploadId: `up:${mod}`, userEmail: 'admin.tester@amc.test' }) });
        assert.equal(res.status, 200, `${mod} upload should succeed`);
    }

    // 3. EMT (for admin.tester) and EMT-L (for f2.learner) -> both must credit unified 'EMT' report row
    await bucket.file('log/F1-관리자시험-EMT').save(Buffer.from('\uFEFFEmail: admin.tester@amc.test\nName: 관리자시험\nPosition: F1\nResult: Pass\n', 'utf8'));
    firestoreDocs.set('emtJobs/job-emtl-pass', {
        version: 'EMT-L',
        userEmail: 'f2.learner@amc.test',
        completedAt: new Date().toISOString(),
        result: { analysisPassed: true },
    });
    // Failed EMT log for f1.learner must NOT credit 'yes'
    await bucket.file('log/F1-김일년-EMT').save(Buffer.from('\uFEFFEmail: f1.learner@amc.test\nName: 김일년\nPosition: F1\nResult: Fail\n', 'utf8'));

    // 4. CPX (new 10-question + closing 2 answers for admin.tester CPX_01; legacy CPX Chat Started for f1 CPX_02)
    const logCreateRoute = loadModule('app/api/log/create/route.ts', {
        ...sharedImports,
        '@/lib/pbl-f2-publication': {
            localPblDirectory: () => '',
            resolvePblCase: async (num) => ({ lesson: { id: 'PBL_F2_' + num, logTitle: 'PBL Case ' + num, steps: [1, 2] }, revision: null }),
        },
    });
    const cpxAttempt = '00000000-0000-4000-8000-000000000101';
    actor = { uid: 'uid-admin-roster', email: 'admin.tester@amc.test', isAdmin: true, hospital: 'AMC' };

    // Only 9 questions -> log/create rejected (409)
    for (let i = 1; i <= 9; i++) await cpxProgress.recordCpxValidQuestion(db, actor.uid, cpxAttempt, 'cpx_01', `문진 ${i}`);
    const cpxDenied = await logCreateRoute.POST({
        json: async () => ({ fileName: 'F1-관리자시험-CPX_01', content: 'Email: admin.tester@amc.test', cpxAttemptId: cpxAttempt }),
    });
    assert.equal(cpxDenied.status, 409);

    // Complete 10th question + closing start + 2 answers -> 200 ('yes')
    await cpxProgress.recordCpxValidQuestion(db, actor.uid, cpxAttempt, 'cpx_01', '문진 10');
    await cpxProgress.markCpxClosingStarted(db, actor.uid, cpxAttempt, 'cpx_01');
    await cpxProgress.recordCpxClosingAnswer(db, actor.uid, cpxAttempt, 'cpx_01', 1, 2, false);
    await cpxProgress.recordCpxClosingAnswer(db, actor.uid, cpxAttempt, 'cpx_01', 2, 2, true);
    const cpxOk = await logCreateRoute.POST({
        json: async () => ({ fileName: 'F1-관리자시험-CPX_01', content: 'Email: admin.tester@amc.test', cpxAttemptId: cpxAttempt }),
    });
    assert.equal(cpxOk.status, 200);

    // Legacy CPX_02 log preserved for f1.learner -> must still report 'yes'
    await bucket.file('log/F1-김일년-CPX_02').save(Buffer.from('\uFEFFEmail: f1.learner@amc.test\nAction: CPX Chat Started\n', 'utf8'));

    // 5. F2 PBL: sequential completion (PBL_F2_01 for f2.learner) vs legacy open-only log (PBL_F2_02 -> must remain 'no')
    actor = { uid: 'uid-f2', email: 'f2.learner@amc.test', isAdmin: false, hospital: 'AMC' };
    const pblAttempt = '00000000-0000-4000-8000-000000000202';
    await pblProgress.advancePblProgress(db, actor.uid, pblAttempt, 'PBL_F2_01', null, 2, 1);
    const pblEarly = await logCreateRoute.POST({
        json: async () => ({ fileName: 'F2-박이년-PBL_F2_01-Completed', content: 'Email: f2.learner@amc.test', pblAttemptId: pblAttempt }),
    });
    assert.equal(pblEarly.status, 409);
    await pblProgress.advancePblProgress(db, actor.uid, pblAttempt, 'PBL_F2_01', null, 2, 2);
    const pblOk = await logCreateRoute.POST({
        json: async () => ({ fileName: 'F2-박이년-PBL_F2_01-Completed', content: 'Email: f2.learner@amc.test', pblAttemptId: pblAttempt }),
    });
    assert.equal(pblOk.status, 200);
    // Open-only legacy PBL log must NOT credit 'yes'
    await bucket.file('log/F2-박이년-PBL_F2_02').save(Buffer.from('\uFEFFEmail: f2.learner@amc.test\nAction: PBL Opened\n', 'utf8'));

    // 6. EGD Lesion Dx: F1 learner canComplete -> 1 case; Admin preview -> 403 (0 cases)
    const egdRoute = loadModule('app/api/log/egd-lesion-dx/route.ts', {
        ...sharedImports,
        '@/lib/egd-review-server': {
            checkEgdFile: async (acc) => acc.isAdmin
                ? { canComplete: false }
                : { canComplete: true, deadline: Date.now() + 86400000 },
        },
        '@/lib/egd-completion-storage': {
            findEgdImage: async () => ({ name: 'EGD_Dx_training/12월/F1/images/12월_sto_01.png', metadata: { generation: '10', md5Hash: 'abc' } }),
            egdImageRevision: () => '10:abc',
        },
        '@/lib/egd-f1-pilot': { f1ImageFileName: () => true },
        '@/lib/egd-selected-image': { getEgdImageHash: async () => 'a'.repeat(64) },
    });

    // Admin attempt -> 403 by policy
    actor = { uid: 'uid-admin-roster', email: 'admin.tester@amc.test', isAdmin: true, hospital: 'AMC' };
    const adminEgd = await egdRoute.POST({
        json: async () => ({ level: 'F1', imageName: '12월_sto_01.png', imageRevision: '10:abc', content: 'Email: admin.tester@amc.test' }),
    });
    assert.equal(adminEgd.status, 403);

    // Regular F1 learner -> 200 (1 completed case)
    actor = { uid: 'uid-f1', email: 'f1.learner@amc.test', isAdmin: false, hospital: 'AMC' };
    const f1Egd = await egdRoute.POST({
        json: async () => ({ level: 'F1', imageName: '12월_sto_01.png', imageRevision: '10:abc', content: 'Email: f1.learner@amc.test' }),
    });
    assert.equal(f1Egd.status, 200);

    // 7. Run REAL generate-report as Administrator across ALL categories and verify every single cell!
    const { calculateAccumulatedWatchTime } = loadModule('lib/hooks/useCalculateAccumulatedWatchTime.ts', {
        '@/lib/report-watch-time': reportWatchTime,
    });
    actor = { uid: 'uid-admin-preview', email: 'jhlee409@gmail.com', isAdmin: true, hospital: 'AMC', profile: null };
    const reportRoute = loadModule('app/api/instructor/generate-report/route.ts', {
        '@/lib/report-applicability': applicability, '@/lib/user-roster': joiningRoster,
        ...sharedImports,
        'xlsx': XLSX,
        'path': path,
        'fs': fs,
        '@/lib/hooks/useCalculateAccumulatedWatchTime': { calculateAccumulatedWatchTime },
        '@/lib/report-log-read': {
            readReportLogs: async (_bucket, files) => Promise.all(files.map(async f => ({
                path: f.name,
                text: (await f.download())[0].toString('utf8'),
                createdAt: new Date(),
            }))),
        },
        '@/lib/report-learners': {
            getReportLearners: async () => learners,
            getReportLearnerEmail: (u) => u.이메일,
            normalizeLearnerEmail: (e) => e.trim().toLowerCase(),
            getReportAccountIds: async () => new Map([['uid-f1', 'f1.learner@amc.test']]),
        },
    });

    const reportRes = await reportRoute.POST({
        json: async () => ({
            hospitals: ['AMC'],
            positions: ['F1', 'F2'],
            categories: [
                'Dx EGD 실전 강의',
                'Simulator Basic Course',
                'Simulator Advanced Course',
                'AI Hx. taking training',
                'Advanced course for F2',
                'EGD lesion Dx F1',
            ],
        }),
    });
    assert.equal(reportRes.status, 200);
    const report = await reportRes.json();
    assert.equal(report.success, true);

    const namesRow = report.tableData[2];
    const colOf = (name) => namesRow.indexOf(name);
    const cell = (category, title, userName) => {
        const row = report.tableData.slice(3).find(r => r[0] === category && r[1] === title);
        assert.ok(row, `Report row missing: ${category} / ${title}`);
        return row[colOf(userName)];
    };

    // Video 80% threshold
    assert.equal(cell('Dx EGD 실전 강의', 'Stomach_benign', '관리자시험'), 'yes');
    assert.equal(cell('Dx EGD 실전 강의', 'Stomach_benign', '김일년'), '79%');
    assert.equal(cell('Dx EGD 실전 강의', 'Stomach_benign', '박이년'), '0%');

    // MT / SHT / LHT
    assert.equal(cell('Simulator Basic Course', 'MT', '관리자시험'), 'yes');
    assert.equal(cell('Simulator Basic Course', 'SHT', '관리자시험'), 'yes');
    assert.equal(cell('Simulator Advanced Course', 'LHT', '관리자시험'), 'yes');
    assert.equal(cell('Simulator Basic Course', 'MT', '김일년'), 'no');

    // EMT (Pass) & EMT-L (Pass) unified vs EMT (Fail)
    assert.equal(cell('Simulator Basic Course', 'EMT', '관리자시험'), 'yes');
    assert.equal(cell('Simulator Basic Course', 'EMT', '박이년'), 'yes');
    assert.equal(cell('Simulator Basic Course', 'EMT', '김일년'), 'no');

    // CPX (new 10q+closing vs legacy preserved)
    assert.equal(cell('AI Hx. taking training', 'CPX_01', '관리자시험'), 'yes');
    assert.equal(cell('AI Hx. taking training', 'CPX_01', '김일년'), 'no');
    assert.equal(cell('AI Hx. taking training', 'CPX_02', '김일년'), 'yes');

    // F2 PBL (sequential completed vs open-only rejected)
    assert.equal(cell('Advanced course for F2', 'PBL_F2_01', '박이년'), 'yes');
    assert.equal(cell('Advanced course for F2', 'PBL_F2_02', '박이년'), 'no');

    // EGD Lesion Dx (regular F1 learner credited 1 vs admin preview blocked at 0)
    assert.equal(cell('EGD lesion Dx F1', 'F1_12월', '김일년'), '1');
    assert.equal(cell('EGD lesion Dx F1', 'F1_12월', '관리자시험'), '0');
});

test('Roster consistency: mixed-case emails, 직책 column, and duplicate inactive/active rows are handled consistently', async () => {
    // 1. getReportLearners prefers an active row when an inactive duplicate appears earlier for the same email
    const reportLearners = loadModule('lib/report-learners.ts');
    const dupDocs = [
        { id: 'old', data: () => ({ 이메일: 'Mixed@Amc.KR', 직위: 'F1', 이름: '홍길동', 병원: 'AMC', 활성상태: 'no' }) },
        { id: 'cur', data: () => ({ 이메일: 'mixed@amc.kr', 직책: 'F2', 이름: '홍길동', 병원: 'AMC', 활성상태: 'yes' }) },
    ];
    const fakeDb = {
        collection: (name) => ({
            get: async () => ({ docs: name === 'users' ? dupDocs : [] }),
        }),
    };
    const merged = await reportLearners.getReportLearners(fakeDb);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, 'cur');
    assert.equal(merged[0]['직책'], 'F2');

    // 2. egdContext resolves mixed-case legacy emails, 직책 column, and pre-verified user.profile
    const egdPolicy = loadModule('lib/egd-review-policy.ts');
    const egdMeta = loadModule('lib/egd-review-metadata.ts');
    const egdServer = loadModule('lib/egd-review-server.ts', {
        '@/lib/firebase-admin': {
            getAdminDb: () => ({
                collection: (col) => ({
                    where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }) }),
                    get: async () => ({
                        docs: col === 'users'
                            ? [{ data: () => ({ 이메일: 'Hong.Gil@Amc.KR', 직책: 'F1', 활성상태: 'yes' }) }]
                            : [],
                    }),
                }),
            }),
        },
        '@/lib/auth-server': { isAdminEmail: async () => false },
        './training-cycle.ts': { readTrainingCycle: async () => ({ cycleId: '2026', rosterYear: 2026, phase: 'active' }) },
        './egd-review-policy.ts': egdPolicy,
        './egd-review-metadata.ts': egdMeta,
        './egd-monthly-targets.ts': { monthlyEgdTargets: async () => ({}), egdMonthBounds: () => ({ start: 0, end: 1 }) },
        './egd-completion-storage.ts': { listPublishedEgdCatalogues: async () => [] },
    });

    const mixedCaseCtx = await egdServer.egdContext({ uid: 'u-mixed', email: 'hong.gil@amc.kr' });
    assert.ok(mixedCaseCtx, 'mixed-case email with 직책 column should resolve EGD context');
    assert.equal(mixedCaseCtx.viewer.level, 'F1');
    assert.equal(mixedCaseCtx.viewer.privileged, false);

    const attachedProfileCtx = await egdServer.egdContext({
        uid: 'u-attached',
        email: 'attached@amc.kr',
        profile: { position: 'F2D', name: '김이년', hospital: 'AMC', isInstructor: false },
    });
    assert.ok(attachedProfileCtx, 'attached requireUser profile should resolve EGD context directly');
    assert.equal(attachedProfileCtx.viewer.level, 'F2');
    assert.equal(attachedProfileCtx.viewer.privileged, false);
});
