import { randomUUID } from 'node:crypto';
import type { Firestore, Transaction, DocumentSnapshot } from 'firebase-admin/firestore';
import { CYCLE_STATE_PATH, readTrainingCycle, rosterAcademicYear, type TrainingCycleState } from './training-cycle.ts';
import { normalizeRosterMailReceipt, omitRosterPasswords, type RosterCollection } from './user-roster.ts';

const HISTORY = 'admin_jobs/roster_history/cycles';
const ADDED_CYCLE = '_rosterAddedCycle';
const ADDED_AT = '_rosterAddedAt';
const MAX_CHUNK_BYTES = 400_000;

interface HistoryRow {
    id: string;
    collection: RosterCollection;
    fields: Record<string, unknown>;
    addedAt?: string;
    deletedAt?: string;
}
interface ArchiveInfo {
    cycleId: string;
    year: number;
    label: string;
    resetId: string;
    archivedAt: string;
    chunkCount: number;
}

export async function rosterMutationCycle(db: Firestore, transaction: Transaction): Promise<TrainingCycleState> {
    const saved = await transaction.get(db.doc(CYCLE_STATE_PATH));
    const state = saved.exists ? saved.data() as TrainingCycleState : { cycleId: 'initial', phase: 'active', label: '현재 교육주기' } as const;
    if (state.phase !== 'active' && state.phase !== 'awaiting_roster') {
        throw new Error('교육주기 초기화 중에는 명단을 변경할 수 없습니다.');
    }
    return state;
}

export function persistRosterYear(db: Firestore, transaction: Transaction, state: TrainingCycleState) {
    if (state.phase === 'active' && !state.rosterYear) {
        transaction.set(db.doc(CYCLE_STATE_PATH), { ...state, rosterYear: rosterAcademicYear(state) }, { merge: true });
    }
}

export function rosterAdditionFields(state: TrainingCycleState, date: Date) {
    return (state.phase === 'active' || state.enrollmentMode === 'per-institution') ? { [ADDED_CYCLE]: state.cycleId, [ADDED_AT]: date.toISOString() } : {};
}

export function cleanRosterFields(data: Record<string, unknown>) {
    const fields = normalizeRosterMailReceipt(omitRosterPasswords(data));
    for (const key of ['id', '_id', 'createdAt', 'updatedAt', 'authPasswordPending', ADDED_AT, ADDED_CYCLE]) delete fields[key];
    return fields;
}

function historyRow(doc: DocumentSnapshot, collection: RosterCollection, cycleId: string, deletedAt?: string): HistoryRow {
    const data = doc.data() ?? {};
    return {
        id: doc.id, collection, fields: cleanRosterFields(data),
        ...(data[ADDED_CYCLE] === cycleId && typeof data[ADDED_AT] === 'string' && Number.isFinite(Date.parse(data[ADDED_AT])) ? { addedAt: data[ADDED_AT] } : {}),
        ...(deletedAt ? { deletedAt } : {}),
    };
}

function dateLabel(value: string) {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}

function remarks(row: HistoryRow) {
    return [String(row.fields['비고'] ?? '').trim(), row.addedAt ? `추가 ${dateLabel(row.addedAt)}` : '', row.deletedAt ? `삭제 ${dateLabel(row.deletedAt)}` : ''].filter(Boolean).join(' · ');
}

export function liveRosterRow(doc: DocumentSnapshot, collection: RosterCollection, cycleId: string) {
    const row = historyRow(doc, collection, cycleId);
    return { ...row.fields, createdAt: doc.data()?.createdAt ?? null, 비고: remarks(row), id: row.id };
}

// Keep each Firestore document comfortably below the document size limit.
function chunks(rows: HistoryRow[]) {
    const result: HistoryRow[][] = [];
    let group: HistoryRow[] = [], bytes = 0;
    for (const row of rows) {
        const size = Buffer.byteLength(JSON.stringify(row));
        if (size > MAX_CHUNK_BYTES) throw new Error('명단 한 행의 크기가 너무 커서 안전하게 보관할 수 없습니다.');
        if (bytes + size > MAX_CHUNK_BYTES && group.length) { result.push(group); group = []; bytes = 0; }
        group.push(row); bytes += size;
    }
    if (group.length) result.push(group);
    return result;
}

/** Called before the transaction deletes the live rows, so a deletion cannot lose its history. */
export function recordRosterRemovals(db: Firestore, transaction: Transaction, state: TrainingCycleState,
    collection: RosterCollection, docs: DocumentSnapshot[]) {
    if (state.phase !== 'active' || !docs.length) return;
    const deletedAt = new Date().toISOString();
    for (const group of chunks(docs.map(doc => historyRow(doc, collection, state.cycleId, deletedAt)))) {
        transaction.create(db.doc(`${HISTORY}/${state.cycleId}/removed/${randomUUID()}`), { rows: group });
    }
}

async function transactionRoster(db: Firestore, transaction: Transaction) {
    const users = await transaction.get(db.collection('users'));
    if (users.docs.length) return { collection: 'users' as const, docs: users.docs };
    const legacy = await transaction.get(db.collection('patients'));
    return { collection: 'patients' as const, docs: legacy.docs };
}

/** The reset is paused; snapshot the unchanged live roster before any learning records are deleted. */
export async function archiveRosterForReset(db: Firestore, resetId: string, ownerUid: string) {
    return db.runTransaction(async transaction => {
        const stateRef = db.doc(CYCLE_STATE_PATH);
        const state = (await transaction.get(stateRef)).data() as TrainingCycleState | undefined;
        if (!state || state.resetId !== resetId || state.ownerUid !== ownerUid || ['active', 'awaiting_roster'].includes(state.phase)) throw new Error('명단을 보관할 초기화 요청을 확인할 수 없습니다.');
        const ref = db.doc(`${HISTORY}/${state.cycleId}`);
        const saved = await transaction.get(ref);
        const previous = saved.data() as ArchiveInfo | undefined;
        if (previous?.resetId === resetId) return previous;
        const roster = await transactionRoster(db, transaction);
        const groups = chunks(roster.docs.map(doc => historyRow(doc, roster.collection, state.cycleId)));
        const info: ArchiveInfo = { cycleId: state.cycleId, year: rosterAcademicYear(state), label: state.label,
            resetId, archivedAt: new Date().toISOString(), chunkCount: groups.length };
        groups.forEach((rows, index) => transaction.set(db.doc(`${ref.path}/snapshots/${resetId}/chunks/${index}`), { rows }));
        transaction.set(ref, info);
        transaction.update(stateRef, { archivedRosterYear: info.year });
        return info;
    });
}

export async function rosterHistoryCatalog(db: Firestore) {
    const state = await readTrainingCycle(db);
    const stored = await db.collection(HISTORY).get();
    const archives = stored.docs.map(doc => doc.data() as ArchiveInfo)
        .filter(info => info.cycleId !== state.cycleId && Number.isInteger(info.year))
        .map(info => ({ cycleId: info.cycleId, year: info.year, archived: true, label: info.label }));
    return [{ cycleId: state.cycleId, year: rosterAcademicYear(state), archived: false, label: state.label },
        ...archives.sort((a, b) => b.year - a.year)];
}

export async function readRosterHistory(db: Firestore, cycleId: string) {
    return db.runTransaction(async transaction => {
        const stateDoc = await transaction.get(db.doc(CYCLE_STATE_PATH));
        const state = stateDoc.exists ? stateDoc.data() as TrainingCycleState : { cycleId: 'initial' };
        const ref = db.doc(`${HISTORY}/${cycleId}`);
        let current: HistoryRow[];
        if (cycleId === state.cycleId) {
            const roster = await transactionRoster(db, transaction);
            current = roster.docs.map(doc => historyRow(doc, roster.collection, state.cycleId));
        } else {
            const info = (await transaction.get(ref)).data() as ArchiveInfo | undefined;
            if (!info) return null;
            const snapshot = await transaction.get(db.collection(`${ref.path}/snapshots/${info.resetId}/chunks`));
            if (snapshot.docs.length !== info.chunkCount) throw new Error('보관 명단을 확인할 수 없습니다.');
            current = snapshot.docs.flatMap(doc => (doc.data().rows ?? []) as HistoryRow[]);
        }
        const removedSnapshot = await transaction.get(db.collection(`${ref.path}/removed`));
        const removed = removedSnapshot.docs.flatMap(doc => (doc.data().rows ?? []) as HistoryRow[]);
        const groups = new Map<string, HistoryRow[]>();
        for (const row of [...removed.sort((a, b) => (a.deletedAt ?? '').localeCompare(b.deletedAt ?? '')), ...current]) {
            const id = `${row.collection}:${row.id}`;
            const periods = groups.get(id) ?? [];
            periods.push(row);
            groups.set(id, periods);
        }
        return [...groups.entries()].map(([id, periods]) => {
            const latest = periods.at(-1)!;
            const events = periods.flatMap(row => [row.addedAt ? `추가 ${dateLabel(row.addedAt)}` : '', row.deletedAt ? `삭제 ${dateLabel(row.deletedAt)}` : '']).filter(Boolean);
            return { ...latest.fields, 비고: [String(latest.fields['비고'] ?? '').trim(), ...events].filter(Boolean).join(' · '), id };
        });
    });
}
