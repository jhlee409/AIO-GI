import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { readTrainingCycle } from './training-cycle.ts';

export const CPX_MIN_VALID_QUESTIONS = 10;
export const CPX_REQUIRED_CLOSING_ANSWERS = 2;

export const validCpxAttemptId = (value: unknown): value is string =>
    typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);

export function normalizeCpxCaseId(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const match = /^cpx_?(0?[1-9]|10)$/i.exec(value.trim());
    if (!match) return null;
    return 'cpx_' + String(Number(match[1])).padStart(2, '0');
}

export function normalizeCpxQuestionHash(text: string): string {
    const normalized = text
        .trim()
        .toLowerCase()
        .replace(/[.,!?，。？！\s]+/g, ' ')
        .trim();
    return createHash('sha256').update(normalized).digest('hex');
}

function progressRef(db: Firestore, uid: string, attemptId: string) {
    const key = createHash('sha256').update(JSON.stringify([uid, attemptId])).digest('hex');
    return db.doc('admin_jobs/cpx_progress/cpx_interview_attempts/' + key);
}

export interface CpxProgressSnapshot {
    validQuestionCount: number;
    closingStarted: boolean;
    closingAnswers: number;
    completed: boolean;
}

const EMPTY_SNAPSHOT: CpxProgressSnapshot = {
    validQuestionCount: 0,
    closingStarted: false,
    closingAnswers: 0,
    completed: false,
};

function isRecordActive(
    record: Record<string, unknown> | undefined,
    uid: string,
    caseId: string,
    cycleId: string,
    now = Date.now()
): boolean {
    if (!record) return false;
    const expiresAt = Number((record.expiresAt as { toMillis?: () => number } | number | undefined)?.valueOf?.()
        ?? (record.expiresAt as { toMillis?: () => number } | undefined)?.toMillis?.()
        ?? record.expiresAt);
    return record.uid === uid && record.caseId === caseId && record.cycleId === cycleId &&
        Number.isFinite(expiresAt) && expiresAt >= now;
}

/** Temporary 7-day evidence of a learner's CPX interview flow (valid questions + closing answers). */
export async function readCpxProgress(
    db: Firestore,
    uid: string,
    attemptId: unknown,
    caseId: string
): Promise<CpxProgressSnapshot> {
    if (!validCpxAttemptId(attemptId)) return { ...EMPTY_SNAPSHOT };
    const normalizedCase = normalizeCpxCaseId(caseId);
    if (!normalizedCase) return { ...EMPTY_SNAPSHOT };
    const cycle = await readTrainingCycle(db);
    const record = (await progressRef(db, uid, attemptId).get()).data() as Record<string, unknown> | undefined;
    if (!isRecordActive(record, uid, normalizedCase, cycle.cycleId)) return { ...EMPTY_SNAPSHOT };
    return {
        validQuestionCount: Number(record?.validQuestionCount) || 0,
        closingStarted: record?.closingStarted === true,
        closingAnswers: Number(record?.closingAnswers) || 0,
        completed: record?.completed === true,
    };
}

export async function recordCpxValidQuestion(
    db: Firestore,
    uid: string,
    attemptId: string,
    caseId: string,
    questionText: string
): Promise<{ validQuestionCount: number; counted: boolean }> {
    const normalizedCase = normalizeCpxCaseId(caseId);
    if (!validCpxAttemptId(attemptId) || !normalizedCase) {
        return { validQuestionCount: 0, counted: false };
    }
    const questionHash = normalizeCpxQuestionHash(questionText);
    const cycle = await readTrainingCycle(db);
    const ref = progressRef(db, uid, attemptId);

    return db.runTransaction(async tx => {
        const prior = (await tx.get(ref)).data() as Record<string, unknown> | undefined;
        const active = isRecordActive(prior, uid, normalizedCase, cycle.cycleId);
        if (prior && !active) {
            return { validQuestionCount: 0, counted: false };
        }
        const existingHashes = Array.isArray(prior?.questionHashes)
            ? (prior.questionHashes as unknown[]).filter((v): v is string => typeof v === 'string')
            : [];
        const closingStarted = prior?.closingStarted === true;
        if (closingStarted) {
            return { validQuestionCount: Number(prior?.validQuestionCount) || existingHashes.length, counted: false };
        }
        if (existingHashes.includes(questionHash)) {
            return { validQuestionCount: Number(prior?.validQuestionCount) || existingHashes.length, counted: false };
        }
        const nextHashes = [...existingHashes, questionHash];
        const validQuestionCount = nextHashes.length;
        tx.set(ref, {
            uid,
            caseId: normalizedCase,
            cycleId: cycle.cycleId,
            validQuestionCount,
            questionHashes: nextHashes,
            closingStarted: false,
            closingAnswers: Number(prior?.closingAnswers) || 0,
            completed: false,
            expiresAt: new Date(Date.now() + 7 * 86400 * 1000),
        });
        return { validQuestionCount, counted: true };
    });
}

export async function markCpxClosingStarted(
    db: Firestore,
    uid: string,
    attemptId: string,
    caseId: string,
    minQuestions = CPX_MIN_VALID_QUESTIONS
): Promise<{ ok: boolean; validQuestionCount: number }> {
    const normalizedCase = normalizeCpxCaseId(caseId);
    if (!validCpxAttemptId(attemptId) || !normalizedCase) {
        return { ok: false, validQuestionCount: 0 };
    }
    const cycle = await readTrainingCycle(db);
    const ref = progressRef(db, uid, attemptId);

    return db.runTransaction(async tx => {
        const prior = (await tx.get(ref)).data() as Record<string, unknown> | undefined;
        if (!isRecordActive(prior, uid, normalizedCase, cycle.cycleId)) {
            return { ok: false, validQuestionCount: 0 };
        }
        const validQuestionCount = Number(prior?.validQuestionCount) || 0;
        if (validQuestionCount < minQuestions) {
            return { ok: false, validQuestionCount };
        }
        tx.set(ref, {
            ...prior,
            closingStarted: true,
            expiresAt: new Date(Date.now() + 7 * 86400 * 1000),
        });
        return { ok: true, validQuestionCount };
    });
}

export async function recordCpxClosingAnswer(
    db: Firestore,
    uid: string,
    attemptId: string,
    caseId: string,
    answeredStep: number,
    totalClosingQuestions: number,
    isEnded: boolean,
    minQuestions = CPX_MIN_VALID_QUESTIONS
): Promise<CpxProgressSnapshot> {
    const normalizedCase = normalizeCpxCaseId(caseId);
    if (!validCpxAttemptId(attemptId) || !normalizedCase) return { ...EMPTY_SNAPSHOT };
    const cycle = await readTrainingCycle(db);
    const ref = progressRef(db, uid, attemptId);

    return db.runTransaction(async tx => {
        const prior = (await tx.get(ref)).data() as Record<string, unknown> | undefined;
        if (!isRecordActive(prior, uid, normalizedCase, cycle.cycleId)) return { ...EMPTY_SNAPSHOT };
        const validQuestionCount = Number(prior?.validQuestionCount) || 0;
        const closingStarted = prior?.closingStarted === true;
        if (!closingStarted || validQuestionCount < minQuestions) {
            return {
                validQuestionCount,
                closingStarted,
                closingAnswers: Number(prior?.closingAnswers) || 0,
                completed: false,
            };
        }
        const requiredClosing = Math.max(CPX_REQUIRED_CLOSING_ANSWERS, totalClosingQuestions);
        const closingAnswers = Math.min(requiredClosing, Math.max(Number(prior?.closingAnswers) || 0, answeredStep));
        const completed = Boolean(prior?.completed === true || (isEnded && closingAnswers >= requiredClosing));
        tx.set(ref, {
            ...prior,
            closingAnswers,
            completed,
            expiresAt: new Date(Date.now() + 7 * 86400 * 1000),
        });
        return { validQuestionCount, closingStarted, closingAnswers, completed };
    });
}

export async function hasCpxCompletionProgress(
    db: Firestore,
    uid: string,
    attemptId: unknown,
    caseId: string,
    minQuestions = CPX_MIN_VALID_QUESTIONS
): Promise<{ ok: boolean; validQuestionCount: number; closingAnswers: number }> {
    const snapshot = await readCpxProgress(db, uid, attemptId, caseId);
    const ok = snapshot.completed &&
        snapshot.closingStarted &&
        snapshot.validQuestionCount >= minQuestions &&
        snapshot.closingAnswers >= CPX_REQUIRED_CLOSING_ANSWERS;
    return {
        ok,
        validQuestionCount: snapshot.validQuestionCount,
        closingAnswers: snapshot.closingAnswers,
    };
}
