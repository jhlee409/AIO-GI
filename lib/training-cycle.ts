import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { isQueuedEmtJob } from './emt-queue-policy.ts';

export const CYCLE_STATE_PATH = 'admin_jobs/training_cycle';
export const CYCLE_LEASES = '_training_cycle_writers';
export type CyclePhase = 'active' | 'pausing' | 'backing_up' | 'deleting' | 'failed' | 'awaiting_roster';
export interface TrainingCycleState {
    cycleId: string; phase: CyclePhase; label: string; resetId?: string; ownerUid?: string;
    requestedAt?: string; backupPath?: string; backupSha256?: string; deletionStarted?: boolean;
    message?: string; completedAt?: string; rosterYear?: number; archivedRosterYear?: number; openedAt?: string; enrollmentMode?: 'per-institution'; expectedInstitutions?: string[];
    resetWorker?: { id: string; expiresAt: number } | null;
}
export class TrainingCyclePaused extends Error {
    constructor() { super('교육주기 초기화 또는 명단 교체 중입니다. 관리자가 학습을 재개한 뒤 다시 시도해 주세요.'); }
}
const initial = (): TrainingCycleState => ({ cycleId: 'initial', phase: 'active', label: '현재 교육주기' });

/** Use the Korean academic year until a manual reset establishes its successor. */
export function rosterAcademicYear(state: TrainingCycleState, now = new Date()): number {
    if (state.phase === 'awaiting_roster' && state.archivedRosterYear) return state.archivedRosterYear + 1;
    if (state.rosterYear) return state.rosterYear;
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).formatToParts(now);
    const year = Number(parts.find(part => part.type === 'year')?.value);
    const month = Number(parts.find(part => part.type === 'month')?.value);
    return year - (month < 3 ? 1 : 0);
}

export async function readTrainingCycle(db: Firestore): Promise<TrainingCycleState> {
    const saved = await db.doc(CYCLE_STATE_PATH).get();
    return saved.exists ? saved.data() as TrainingCycleState : initial();
}

/** Requests already writing finish before the reset snapshot; no new writer can enter a paused cycle. */
export async function withCycleWriteLease<T>(db: Firestore, action: () => Promise<T>): Promise<T> {
    const lease = db.collection(CYCLE_LEASES).doc(randomUUID());
    await db.runTransaction(async transaction => {
        const current = await transaction.get(db.doc(CYCLE_STATE_PATH));
        const state = current.exists ? current.data() as TrainingCycleState : initial();
        if (state.phase !== 'active') throw new TrainingCyclePaused();
        transaction.create(lease, { cycleId: state.cycleId, expiresAt: Date.now() + 20 * 60 * 1000 });
    });
    const timer = setInterval(() => { void lease.update({ expiresAt: Date.now() + 20 * 60 * 1000 }).catch(() => undefined); }, 30000);
    timer.unref();
    try { return await action(); }
    finally { clearInterval(timer); await lease.delete().catch(() => undefined); }
}
export async function activeCycleWriters(db: Firestore): Promise<number> {
    const leases = await db.collection(CYCLE_LEASES).get();
    return leases.docs.filter(doc => Number(doc.get('expiresAt')) > Date.now()).length;
}

export const EMT_JOB_STALE_MS = 20 * 60 * 1000;

export function parseJobTimestampMs(value: unknown): number | null {
    if (typeof value === 'string') {
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) ? parsed : null;
    }
    if (value instanceof Date) {
        const ms = value.getTime();
        return Number.isFinite(ms) ? ms : null;
    }
    if (value && typeof value === 'object') {
        const ts = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
        if (typeof ts.toMillis === 'function') {
            const ms = ts.toMillis();
            return Number.isFinite(ms) ? ms : null;
        }
        const seconds = typeof ts.seconds === 'number' ? ts.seconds : ts._seconds;
        if (typeof seconds === 'number' && Number.isFinite(seconds)) return seconds * 1000;
    }
    return null;
}

/** Orphaned pending/processing jobs older than 20 minutes must not permanently deadlock cycle resets. */
export function isActiveEmtJob(data: Record<string, unknown> | undefined, now = Date.now(), staleMs = EMT_JOB_STALE_MS): boolean {
    if (!data || !['pending', 'processing'].includes(String(data.status ?? ''))) return false;
    // A paused cycle never starts new queued writers. Only their live execution lease blocks reset.
    if (isQueuedEmtJob(data)) return data.status === 'processing' && Number(data.queueLeaseUntil) > now;
    const latestMs = parseJobTimestampMs(data.updatedAt) ?? parseJobTimestampMs(data.createdAt);
    if (latestMs === null) return true;
    return now - latestMs < staleMs;
}
export async function requestCycleReset(db: Firestore, ownerUid: string, label: string) {
    const ref = db.doc(CYCLE_STATE_PATH);
    return db.runTransaction(async transaction => {
        const saved = await transaction.get(ref);
        const current = saved.exists ? saved.data() as TrainingCycleState : initial();
        if (current.phase === 'failed' && current.ownerUid === ownerUid && current.resetId) return current;
        if (current.phase !== 'active') throw new Error('이미 교육주기 초기화가 진행 중입니다.');
        const state: TrainingCycleState = { cycleId: current.cycleId, label: label.trim() || current.label,
            phase: 'pausing', rosterYear: current.rosterYear ?? (Number(/^\s*(20\d{2})/.exec(label)?.[1]) || rosterAcademicYear(current)), resetId: randomUUID(), ownerUid, requestedAt: new Date().toISOString(), deletionStarted: false };
        transaction.set(ref, state);
        return state;
    });
}
export function hasResetWorker(state: TrainingCycleState, now = Date.now()) {
    return Boolean(state.resetWorker && state.resetWorker.expiresAt > now);
}
const RESET_WORKER_LEASE_MS = 2 * 60 * 1000;

export async function claimResetWorker(db: Firestore, resetId: string, ownerUid: string) {
    const ref = db.doc(CYCLE_STATE_PATH);
    const id = randomUUID();
    await db.runTransaction(async tx => {
        const state = (await tx.get(ref)).data() as TrainingCycleState | undefined;
        if (!state || state.resetId !== resetId || state.ownerUid !== ownerUid || ['active','awaiting_roster'].includes(state.phase) || hasResetWorker(state)) {
            throw new Error('다른 백업 도우미가 실행 중이거나 초기화 요청이 변경되었습니다.');
        }
        tx.update(ref, { resetWorker: { id, expiresAt: Date.now() + RESET_WORKER_LEASE_MS } });
    });
    const renew = async () => db.runTransaction(async tx => {
        const state = (await tx.get(ref)).data() as TrainingCycleState | undefined;
        if (state?.resetId !== resetId || state.resetWorker?.id !== id || !hasResetWorker(state)) return;
        tx.update(ref, { resetWorker: { id, expiresAt: Date.now() + RESET_WORKER_LEASE_MS } });
    });
    const timer = setInterval(() => { void renew().catch(() => undefined); }, 30000);
    timer.unref();
    return { id, release: async () => {
        clearInterval(timer);
        await db.runTransaction(async tx => {
            const state = (await tx.get(ref)).data() as TrainingCycleState | undefined;
            if (state?.resetId === resetId && state.resetWorker?.id === id) tx.update(ref, { resetWorker: null });
        }).catch(() => undefined);
    } };
}

export async function requireOwnedReset(db: Firestore, resetId: string, ownerUid: string, workerId?: string) {
    const state = await readTrainingCycle(db);
    if (state.resetId !== resetId || state.ownerUid !== ownerUid || state.phase === 'active' || state.phase === 'awaiting_roster' ||
        (workerId && (state.resetWorker?.id !== workerId || !hasResetWorker(state)))) {
        throw new Error('이 초기화 요청을 진행할 수 없습니다.');
    }
    return state;
}
export async function updateOwnedReset(db: Firestore, resetId: string, ownerUid: string, update: Partial<TrainingCycleState>, workerId?: string) {
    const ref = db.doc(CYCLE_STATE_PATH);
    await db.runTransaction(async transaction => {
        const saved = await transaction.get(ref);
        const state = saved.data() as TrainingCycleState | undefined;
        if (!state || state.resetId !== resetId || state.ownerUid !== ownerUid || ['active','awaiting_roster'].includes(state.phase) ||
            (workerId && (state.resetWorker?.id !== workerId || !hasResetWorker(state)))) {
            throw new Error('초기화 요청이 변경되었습니다. 삭제를 중단합니다.');
        }
        transaction.update(ref, update);
    });
}
export async function completeOwnedReset(db: Firestore, resetId: string, ownerUid: string, backupPath: string, backupSha256: string, workerId?: string, accountReset = false, expectedInstitutions?:string[]) {
    const current = await requireOwnedReset(db, resetId, ownerUid, workerId);
    const archivedRosterYear = rosterAcademicYear(current);
    await updateOwnedReset(db, resetId, ownerUid, { phase: 'awaiting_roster', cycleId: randomUUID(), rosterYear: archivedRosterYear + 1, archivedRosterYear, backupPath, backupSha256,
        resetWorker: null, completedAt: new Date().toISOString(), ...(accountReset ? { openedAt: new Date().toISOString(), enrollmentMode: 'per-institution' as const, expectedInstitutions: expectedInstitutions ?? [] } : {}), message: accountReset ? '백업 검증과 관리자 외 명단·계정 정리가 끝났습니다. 새 명단의 Auth 등록이 완료된 기관부터 사전학습을 시작합니다.' : '백업 검증과 기록 삭제가 끝났습니다. 명단·Authentication을 직접 교체한 뒤 학습 시작을 눌러 주세요.' }, workerId);
}
export async function resumeTrainingCycle(db: Firestore) {
    const ref = db.doc(CYCLE_STATE_PATH);
    await db.runTransaction(async transaction => {
        const saved = await transaction.get(ref);
        const state = saved.data() as TrainingCycleState | undefined;
        if (!state || state.phase !== 'awaiting_roster') throw new Error('초기화가 완료된 교육주기만 시작할 수 있습니다.');
        transaction.update(ref, { phase: 'active', rosterYear: rosterAcademicYear(state), deletionStarted: false, message: '새 교육주기의 학습을 시작합니다.' });
    });
}
export async function cancelUndeletedCycleReset(db: Firestore) {
    const ref = db.doc(CYCLE_STATE_PATH);
    await db.runTransaction(async transaction => {
        const saved = await transaction.get(ref);
        const state = saved.data() as TrainingCycleState | undefined;
        if (!state || state.phase === 'active' || state.phase === 'awaiting_roster' || state.deletionStarted || hasResetWorker(state)) {
            throw new Error('기록 삭제가 시작된 초기화는 취소할 수 없습니다. 백업 경로를 확인하고 복구 또는 재시도를 진행해 주세요.');
        }
        transaction.set(ref, { cycleId: state.cycleId, label: state.label, phase: 'active', rosterYear: rosterAcademicYear(state), message: '기록을 삭제하지 않고 초기화를 취소했습니다.' });
    });
}

/** Activate only a freshly reset cohort, after an active roster row is actually registered in Auth. */
export async function activateRegisteredCohort(db:Firestore,readyRows:number) {
    if(readyRows<1)return;
    const ref=db.doc(CYCLE_STATE_PATH);
    await db.runTransaction(async tx=>{
        const state=(await tx.get(ref)).data() as TrainingCycleState|undefined;
        if(state?.phase==='awaiting_roster'&&state.enrollmentMode==='per-institution')
            tx.update(ref,{phase:'active',message:'등록이 완료된 기관부터 새 교육주기의 학습을 시작합니다.'});
    });
}
export function cohortLearningPeriod(state:TrainingCycleState,now=new Date()) {
    if(!state.openedAt)return null;
    const year=rosterAcademicYear(state,now),opening=Date.parse(String(year)+'-03-31T00:00:00+09:00');
    return {year,from:state.openedAt,egdOpensAt:new Date(opening).toISOString(),
        preLearning:now.getTime()<opening,label:now.getTime()<opening?'새 기수 사전학습':'정규 학습'};
}