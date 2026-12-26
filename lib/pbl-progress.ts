import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { readTrainingCycle } from './training-cycle.ts';

export const validPblAttemptId = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);
function progressRef(db: Firestore, uid: string, attempt: string) {
    const key = createHash('sha256').update(JSON.stringify([uid, attempt])).digest('hex');
    return db.doc('admin_jobs/pbl_progress/pbl_step_attempts/' + key);
}

/** Temporary evidence of the existing sequential learning flow, not a completion record. */
export async function advancePblProgress(db: Firestore, uid: string, attempt: string, caseId: string, revision: string | null, total: number, step: number) {
    const cycle = await readTrainingCycle(db);
    const ref = progressRef(db, uid, attempt);
    return db.runTransaction(async tx => {
        const prior = (await tx.get(ref)).data();
        if (prior && (prior.uid !== uid || prior.caseId !== caseId || prior.revision !== revision ||
            prior.cycleId !== cycle.cycleId || prior.total !== total || Number(prior.expiresAt?.toMillis?.() ?? prior.expiresAt) < Date.now())) return false;
        if ((!prior && step !== 1) || (prior && step > Number(prior.step) + 1) || step < 1 || step > total) return false;
        tx.set(ref, { uid, caseId, revision, total, step: Math.max(step, Number(prior?.step) || 0), cycleId: cycle.cycleId,
            expiresAt: new Date(Date.now() + 7 * 86400 * 1000) });
        return true;
    });
}

export async function hasPblProgress(db: Firestore, uid: string, attempt: unknown, caseId: string, revision: string | null, total: number) {
    if (!validPblAttemptId(attempt)) return false;
    const cycle = await readTrainingCycle(db);
    const record = (await progressRef(db, uid, attempt).get()).data();
    return Boolean(record && record.uid === uid && record.caseId === caseId && record.revision === revision &&
        record.cycleId === cycle.cycleId && record.total === total && record.step === total &&
        Number(record.expiresAt?.toMillis?.() ?? record.expiresAt) >= Date.now());
}
