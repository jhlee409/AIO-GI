import type { Firestore } from 'firebase-admin/firestore';
import { egdCalendar, egdMonth } from './egd-review-policy.ts';
import { publicationYear } from './egd-review-metadata.ts';
import type { listPublishedEgdCases } from './egd-completion-storage.ts';
import type { EgdLevel } from './egd-completion.ts';
import { CYCLE_STATE_PATH, type TrainingCycleState } from './training-cycle.ts';

type Catalogue = { level: EgdLevel; cases: Awaited<ReturnType<typeof listPublishedEgdCases>> };
export type Target = { count: number; publishedAt: number; closed: boolean };
const MONTHS = Array.from({ length: 11 }, (_, index) => index+4);

/** April begins on March 31 KST; every period closes at the next calendar month. */
export function egdMonthBounds(year: number, month: number) {
    const actualYear = year + Number(month > 12);
    const actualMonth = month > 12 ? month - 12 : month;
    return { start: Date.UTC(actualYear, actualMonth-1, month === 4 ? 0 : 1)-9*3600_000,
        end: Date.UTC(actualYear, actualMonth, 1)-9*3600_000 };
}

/** Never replace a closed target with a later publication. A missing historical target remains unverified. */
export function resolveMonthlyTarget(previous: Target | undefined, publication: Target | undefined, bounds: { start:number; end:number }, now: number): Target | undefined {
    if (previous?.closed) return previous;
    if (now < bounds.start) return undefined;
    const eligible = publication && publication.publishedAt < bounds.end && publication.publishedAt <= now;
    const best = eligible && (!previous || publication.publishedAt >= previous.publishedAt) ? publication : previous;
    if (!best) return undefined;
    return { ...best, closed: now >= bounds.end };
}

function publicationFor(catalogue: Catalogue, year: number, month: number): Target | undefined {
    const cases = catalogue.cases.filter(entry => egdMonth(entry.stem) === month && publicationYear(entry.file.metadata) === year);
    if (!cases.length) return undefined;
    const dates = cases.map(entry => Date.parse(entry.file.metadata?.timeCreated ?? ''));
    if (dates.some(date => !Number.isFinite(date))) return undefined;
    // During replacement the list can contain only part of a batch. New publications carry the expected count.
    const expected = cases.map(entry => entry.file.metadata?.metadata?.egd_batch_count);
    // Differential publishing retains unchanged file generations and job IDs.
    // A complete set requires every declared batch count to equal the complete triplet count.
    if (expected.some(value => value !== undefined) && expected.some(value => Number(value) !== cases.length)) return undefined;
    return { count:cases.length, publishedAt:Math.max(...dates), closed:false };
}

/** The result is keyed by the active educational cycle. It is independent of subsequent image replacement. */
export async function monthlyEgdTargets(db: Firestore, cycle: TrainingCycleState, catalogues: Catalogue[], options: { onlyCurrent?: boolean; now?: () => number } = {}) {
    const clock = options.now ?? Date.now;
    const period = egdCalendar(cycle, new Date(clock()));
    if (period.opening !== 'in-session' || !period.active) return {};
    const counts: Record<string,number> = {};
    for (const catalogue of catalogues) for (const month of options.onlyCurrent ? [period.current] : MONTHS) {
        const bounds = egdMonthBounds(period.year, month);
        if (clock() < bounds.start) continue;
        const key = catalogue.level + '_' + month + '월';
        const path = db.doc(`admin_jobs/egd_monthly_targets/cycles/${cycle.cycleId}/periods/${catalogue.level}_${month}`);
        const publication = publicationFor(catalogue, period.year, month);
        const target = await db.runTransaction(async transaction => {
            const [savedCycle, saved] = await Promise.all([transaction.get(db.doc(CYCLE_STATE_PATH)), transaction.get(path)]);
            const authoritative = savedCycle.exists ? savedCycle.data() as TrainingCycleState : { cycleId:'initial', phase:'active', label:'현재 교육주기' } as TrainingCycleState;
            if (authoritative.cycleId !== cycle.cycleId || authoritative.phase !== 'active') return undefined;
            const previous = saved.exists ? saved.data() as Target : undefined;
            const resolved = resolveMonthlyTarget(previous, publication, bounds, clock());
            if (resolved && (!previous || previous.count !== resolved.count || previous.closed !== resolved.closed || previous.publishedAt !== resolved.publishedAt)) {
                transaction.set(path, resolved);
            }
            return resolved;
        });
        if (target) counts[key] = target.count;
    }
    return counts;
}
