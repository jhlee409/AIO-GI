import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { NextResponse } from 'next/server.js';
import { Timestamp } from 'firebase-admin/firestore';
import {
    CPX_MIN_VALID_QUESTIONS,
    hasCpxCompletionProgress,
    markCpxClosingStarted,
    normalizeCpxCaseId,
    readCpxProgress,
    recordCpxClosingAnswer,
    recordCpxValidQuestion,
} from '../lib/cpx-progress.ts';
import * as errorHandler from '../lib/error-handler.ts';
import * as providerCost from '../lib/cpx-provider-cost.ts';
import * as ownedLogs from '../lib/owned-learning-log.ts';
import { logLectureTitleMatches } from '../lib/report-log-match.ts';

const root = path.resolve(import.meta.dirname, '..');

function loadTs(relPath, globals = {}, cache = new Map()) {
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
        exports, process, AbortSignal, console, Buffer, URL, Date, Set, Map, ...globals,
        require(id) {
            if (globals.imports && Object.hasOwn(globals.imports, id)) return globals.imports[id];
            if (!id.startsWith('.')) throw new Error('Unexpected import ' + id);
            const resolved = path.relative(root, path.resolve(path.dirname(filename), id));
            return loadTs(resolved.endsWith('.json') ? resolved : resolved + '.ts', globals, cache);
        },
    });
    return exports;
}

function createFakeDb(initialCycleId = 'cycle-2026') {
    const rows = new Map();
    let cycleId = initialCycleId;
    const db = {
        setCycleId(next) { cycleId = next; },
        doc: docPath => ({
            path: docPath,
            get: async () => docPath.endsWith('/training_cycle')
                ? { exists: true, data: () => ({ cycleId, phase: 'active' }) }
                : { exists: rows.has(docPath), data: () => rows.get(docPath) },
        }),
        runTransaction: async fn => fn({
            get: ref => ref.get(),
            set: (ref, data) => rows.set(ref.path, {
                ...data,
                // Mimic Firestore's serialization of a Date into a Timestamp.
                ...(data.expiresAt instanceof Date ? { expiresAt: Timestamp.fromDate(data.expiresAt) } : {}),
            }),
        }),
    };
    return db;
}

test('CPX progress enforces 10 unique valid questions + explicit closing start + 2 closing answers + cycle/user isolation', async () => {
    const db = createFakeDb();
    const uid = 'learner-uid-1';
    const attempt = '00000000-0000-4000-8000-000000000010';
    const caseId = 'cpx_01';

    assert.equal(normalizeCpxCaseId('CPX_1'), 'cpx_01');
    assert.equal(normalizeCpxCaseId('CPX_10'), 'cpx_10');
    assert.equal(normalizeCpxCaseId('CPX_11'), null);

    // Record 9 unique questions + 1 duplicate -> count stays 9
    for (let i = 1; i <= 9; i++) {
        const res = await recordCpxValidQuestion(db, uid, attempt, caseId, `증상 질문 ${i}번인가요?`);
        assert.equal(res.counted, true);
        assert.equal(res.validQuestionCount, i);
    }
    const dup = await recordCpxValidQuestion(db, uid, attempt, caseId, '  증상 질문 1번인가요! ');
    assert.equal(dup.counted, false);
    assert.equal(dup.validQuestionCount, 9);

    // Cannot start closing with only 9 valid questions
    assert.deepEqual(await markCpxClosingStarted(db, uid, attempt, caseId), { ok: false, validQuestionCount: 9 });

    // 10th unique valid question unlocks closing
    const tenth = await recordCpxValidQuestion(db, uid, attempt, caseId, '체중 변화가 있었나요?');
    assert.equal(tenth.counted, true);
    assert.equal(tenth.validQuestionCount, CPX_MIN_VALID_QUESTIONS);

    assert.deepEqual(await markCpxClosingStarted(db, uid, attempt, caseId), { ok: true, validQuestionCount: 10 });
    assert.equal((await hasCpxCompletionProgress(db, uid, attempt, caseId)).ok, false);

    // Answering only 1 of 2 closing questions is not enough
    const afterQ1 = await recordCpxClosingAnswer(db, uid, attempt, caseId, 1, 2, false);
    assert.equal(afterQ1.closingAnswers, 1);
    assert.equal(afterQ1.completed, false);
    assert.equal((await hasCpxCompletionProgress(db, uid, attempt, caseId)).ok, false);

    // Answering Q2 and ending completes the attempt
    const afterQ2 = await recordCpxClosingAnswer(db, uid, attempt, caseId, 2, 2, true);
    assert.equal(afterQ2.closingAnswers, 2);
    assert.equal(afterQ2.completed, true);
    assert.deepEqual(await hasCpxCompletionProgress(db, uid, attempt, caseId), {
        ok: true,
        validQuestionCount: 10,
        closingAnswers: 2,
    });

    // Different user, different case, or next training cycle is rejected
    assert.equal((await hasCpxCompletionProgress(db, 'other-uid', attempt, caseId)).ok, false);
    assert.equal((await hasCpxCompletionProgress(db, uid, attempt, 'cpx_02')).ok, false);
    db.setCycleId('cycle-2027');
    assert.equal((await hasCpxCompletionProgress(db, uid, attempt, caseId)).ok, false);
    assert.equal((await readCpxProgress(db, uid, attempt, caseId)).validQuestionCount, 0);
});

test('CPX structured turn with requireExplicitClosing blocks spoken closing and excludes compound/clarification turns from question count', async () => {
    const responses = [
        { intent: 'compound', factIds: [], reply: '' },
        { intent: 'question', factIds: ['dysphagia_onset'], reply: '3개월 전부터였어요.' },
        { intent: 'acknowledgement', factIds: [], reply: '' },
    ];
    let callIdx = 0;
    const server = loadTs('lib/cpx-interview-server.ts', {
        fetch: async () => ({
            ok: true,
            json: async () => ({
                status: 'completed',
                usage: { input_tokens: 100, output_tokens: 20 },
                output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(responses[callIdx++]) }] }],
            }),
        }),
    });
    const interviewCase = server.getCpxInterviewCase('cpx_01');

    // Compound turn asks for one question at a time and does NOT count as a valid question
    const compoundReply = await server.getCpxInterviewTurn('key', interviewCase, [
        { role: 'user', content: '언제부터 그랬고 체중도 빠졌나요?' },
    ], undefined, undefined, { requireExplicitClosing: true, validQuestionCount: 2, minQuestionsForClosing: 10 });
    assert.equal(compoundReply.needsClarification, true);
    assert.notEqual(compoundReply.countsAsQuestion, true);
    assert.match(compoundReply.message, /한 가지씩만 질문해 주세요/);

    // Focused single question counts as a valid question
    const validReply = await server.getCpxInterviewTurn('key', interviewCase, [
        { role: 'user', content: '언제부터 삼키기 힘드셨나요?' },
    ], undefined, undefined, { requireExplicitClosing: true, validQuestionCount: 2, minQuestionsForClosing: 10 });
    assert.equal(validReply.countsAsQuestion, true);
    assert.notEqual(validReply.needsClarification, true);

    // Spoken closing before 10 questions does NOT enter closing and guides to press [면담 마무리]
    const earlyClose = await server.getCpxInterviewTurn('key', interviewCase, [
        { role: 'user', content: '언제부터 삼키기 힘드셨나요?' },
        { role: 'assistant', content: '3개월 전부터였어요.' },
        { role: 'user', content: '여기서 마치겠습니다.' },
    ], undefined, undefined, { requireExplicitClosing: true, validQuestionCount: 5, minQuestionsForClosing: 10 });
    assert.equal(earlyClose.closingStarted, undefined);
    assert.equal(earlyClose.isEnded, false);
    assert.equal(earlyClose.needsClarification, true);
    assert.match(earlyClose.message, /10개 이상.*\[면담 마무리\]/);

    // Spoken closing at 10+ questions still instructs learner to click [면담 마무리]
    const readyClose = await server.getCpxInterviewTurn('key', interviewCase, [
        { role: 'user', content: '언제부터 삼키기 힘드셨나요?' },
        { role: 'assistant', content: '3개월 전부터였어요.' },
        { role: 'user', content: '여기서 마치겠습니다.' },
    ], undefined, undefined, { requireExplicitClosing: true, validQuestionCount: 10, minQuestionsForClosing: 10 });
    assert.equal(readyClose.closingStarted, undefined);
    assert.equal(readyClose.isEnded, false);
    assert.match(readyClose.message, /\[면담 마무리\] 버튼/);
});

test('CPX chat API blocks start_closing under 10 questions and blocks skipping closing Q2', async () => {
    const db = createFakeDb();
    const attempt = '00000000-0000-4000-8000-000000000099';
    const interviewServer = loadTs('lib/cpx-interview-server.ts', { fetch: async () => { throw new Error('no openai'); } });
    const route = loadTs('app/api/cpx/chat/route.ts', {
        imports: {
            'next/server': { NextResponse },
            '@/lib/firebase-admin': { getAdminDb: () => db },
            '@/lib/api-auth': { requireUser: async () => ({ uid: 'u1', email: 'learner@example.test' }) },
            '@/lib/cpx-broad-question': { getCpxBroadQuestionOverride: () => null },
            '@/lib/cpx-chat-config': { getCpxChatMaxTokens: () => 2048 },
            '@/lib/cpx-provider-cost': providerCost,
            '@/lib/cpx-usage': {
                startCpxRequest: async () => ({ reserve: async () => ({ complete() {} }), finish: async () => {} }),
                cpxQuotaResponse: () => null,
            },
            '@/lib/cpx-chat-prompt': { buildCpxChatSystemPrompt: () => '' },
            '@/lib/cpx-closing-flow': { CPX_FINAL_CLOSING_MESSAGE: '알겠습니다. 감사합니다. 선생님.', getCpxClosingFlowOverride: () => null },
            '@/lib/cpx-interview-server': interviewServer,
            '@/lib/cpx-progress': {
                CPX_MIN_VALID_QUESTIONS,
                markCpxClosingStarted,
                readCpxProgress,
                recordCpxClosingAnswer,
                recordCpxValidQuestion,
                validCpxAttemptId: v => typeof v === 'string' && v.length === 36,
            },
            '@/lib/error-handler': errorHandler,
        },
        process: { env: { OPENAI_API_KEY: 'test-key' } },
    });

    // Under 10 questions -> 409 CPX_MIN_QUESTIONS_REQUIRED
    const blocked = await route.POST({
        headers: new Headers(),
        signal: new AbortController().signal,
        json: async () => ({ caseId: 'cpx_01', action: 'start_closing', cpxAttemptId: attempt, messages: [] }),
    });
    assert.equal(blocked.status, 409);
    const blockedBody = await blocked.json();
    assert.equal(blockedBody.code, 'CPX_MIN_QUESTIONS_REQUIRED');

    // Record 10 valid questions -> start_closing succeeds for Q1
    for (let i = 1; i <= 10; i++) {
        await recordCpxValidQuestion(db, 'u1', attempt, 'cpx_01', `질문 ${i}`);
    }
    const q1 = await route.POST({
        headers: new Headers(),
        signal: new AbortController().signal,
        json: async () => ({ caseId: 'cpx_01', action: 'start_closing', cpxAttemptId: attempt, messages: [] }),
    });
    assert.equal(q1.status, 200);
    const q1Body = await q1.json();
    assert.equal(q1Body.closing.question, 1);
    assert.equal(q1Body.closing.total, 2);

    // Calling start_closing again to skip answering Q1/Q2 -> 400 CPX_ANSWER_CLOSING_REQUIRED
    const skipAttempt = await route.POST({
        headers: new Headers(),
        signal: new AbortController().signal,
        json: async () => ({
            caseId: 'cpx_01',
            action: 'start_closing',
            cpxAttemptId: attempt,
            messages: [{ role: 'assistant', content: q1Body.message, closing: q1Body.closing }],
        }),
    });
    assert.equal(skipAttempt.status, 400);
    assert.equal((await skipAttempt.json()).code, 'CPX_ANSWER_CLOSING_REQUIRED');
});

test('log/create requires verified CPX completion progress while report matching preserves legacy CPX logs', async () => {
    const saved = new Map();
    const db = createFakeDb();
    const attempt = '00000000-0000-4000-8000-000000000077';
    const route = loadTs('app/api/log/create/route.ts', {
        imports: {
            'next/server': { NextResponse },
            '@/lib/owned-learning-log': ownedLogs,
            '@/lib/api-auth': {
                withTrainingCycleWrite: action => action(),
                requireUser: async () => ({ uid: 'u1', email: 'learner@example.test' }),
            },
            '@/lib/verified-user-profile': {
                getVerifiedUserProfile: async () => ({ position: 'F1', name: '홍길동', hospital: 'AMC' }),
            },
            '@/lib/auth-server': { isAdminEmail: async () => false },
            '@/lib/egd-variation': { EGD_VARIATION_ITEMS: [] },
            '@/lib/pbl-f2-publication': { localPblDirectory: () => '', resolvePblCase: async () => null },
            '@/lib/pbl-progress': { hasPblProgress: async () => false },
            '@/lib/cpx-progress': { CPX_MIN_VALID_QUESTIONS, hasCpxCompletionProgress, normalizeCpxCaseId },
            '@/lib/firebase-admin': {
                getAdminDb: () => db,
                getAdminStorage: () => ({
                    bucket: () => ({
                        file: filePath => ({
                            exists: async () => [saved.has(filePath)],
                            download: async () => [Buffer.from(saved.get(filePath))],
                            save: async buf => { saved.set(filePath, buf.toString('utf8')); },
                        }),
                    }),
                }),
            },
        },
    });

    // Without completed attempt -> 409
    const denied = await route.POST({
        json: async () => ({
            fileName: 'F1-홍길동-CPX_01',
            content: 'Email: learner@example.test\nAction: CPX Completed',
            cpxAttemptId: attempt,
        }),
    });
    assert.equal(denied.status, 409);

    // Complete 10 questions + 2 closing answers -> 200 and writes CPX Completed log
    for (let i = 1; i <= 10; i++) await recordCpxValidQuestion(db, 'u1', attempt, 'cpx_01', `질문 ${i}`);
    await markCpxClosingStarted(db, 'u1', attempt, 'cpx_01');
    await recordCpxClosingAnswer(db, 'u1', attempt, 'cpx_01', 1, 2, false);
    await recordCpxClosingAnswer(db, 'u1', attempt, 'cpx_01', 2, 2, true);

    const ok = await route.POST({
        json: async () => ({
            fileName: 'F1-홍길동-CPX_01',
            content: 'Email: learner@example.test\nAction: CPX Completed',
            cpxAttemptId: attempt,
        }),
    });
    assert.equal(ok.status, 200);
    const savedText = saved.get('log/F1-홍길동-CPX_01');
    assert.match(savedText, /Action: CPX Completed/);
    assert.match(savedText, /Evidence Type: cpx-completed/);
    assert.match(savedText, /Valid Questions: 10/);
    assert.match(savedText, /Closing Questions Answered: 2/);

    // Both legacy CPX Chat Started and new CPX Completed logs remain recognized
    assert.equal(logLectureTitleMatches('log/F1-홍길동-CPX_01', 'CPX_01', 'Action: CPX Chat Started', '홍길동', 'F1'), true);
    assert.equal(logLectureTitleMatches('log/F1-홍길동-CPX_01', 'CPX_01', savedText, '홍길동', 'F1'), true);
});

test('CPX page removes start-time completion logging, shows explicit 10-question + closing-button rule, and blocks skipping Q2', () => {
    const pageSrc = fs.readFileSync(new URL('../app/(public)/cpx/page.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(pageSrc, /Action: CPX Chat Started/);
    assert.match(pageSrc, /CPX_MIN_VALID_QUESTIONS\s*=\s*10/);
    assert.match(pageSrc, /반드시.*\[면담 마무리\]/);
    assert.match(pageSrc, /환자의 질문 2개에 모두 답변/);
    assert.match(pageSrc, /saveCpxCompletionLog/);
    assert.doesNotMatch(pageSrc, /면담 종료 및 피드백/);
});
