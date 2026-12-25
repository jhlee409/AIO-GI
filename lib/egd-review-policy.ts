import type { EgdLevel } from './egd-completion.ts';

export type EgdViewer = { level: EgdLevel; privileged: boolean };
export type EgdCycle = { rosterYear?: number; archivedRosterYear?: number; phase: string };
export type EgdOpening = 'waiting' | 'preview' | 'in-session';
export type EgdPeriod = { year: number; month: number; current: number; opening: EgdOpening; active: boolean };
export type EgdCase = { code: string; originalName: string | null };
export type EgdGroup = { id: string; level: EgdLevel; month: number; mode: 'current' | 'review'; cases: EgdCase[] };
export type EgdCatalogue = { defaultGroup: string; groups: EgdGroup[]; opening: EgdOpening; canComplete: boolean };

export function egdCalendar(cycle: EgdCycle, now = new Date()): EgdPeriod {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric' }).formatToParts(now);
    const year = Number(date.find(part => part.type === 'year')?.value);
    const calendarMonth = Number(date.find(part => part.type === 'month')?.value);
    const academicYear = cycle.rosterYear ?? (year - (calendarMonth < 3 ? 1 : 0));
    // The new academic cycle can be assigned by the administrator before April.
    // March 31 is a read-only preview; the Korean April 1 boundary starts learning.
    const previewStart = Date.UTC(academicYear, 2, 31) - 9 * 3600_000;
    const learningStart = Date.UTC(academicYear, 3, 1) - 9 * 3600_000;
    const opening: EgdOpening = now.getTime() < previewStart ? 'waiting' :
        now.getTime() < learningStart ? 'preview' : 'in-session';
    const current = opening !== 'in-session' ? 4 : calendarMonth === 3 ? 14 : calendarMonth < 3 ? calendarMonth + 12 : calendarMonth;
    return { year: academicYear, month: calendarMonth, current, opening, active: cycle.phase === 'active' };
}

export function egdMonth(code: string): number | null {
    const month = /^0?(\d{1,2})\s*월[_\s-]/u.exec(code)?.[1];
    return month && Number(month) >= 4 && Number(month) <= 14 ? Number(month) : null;
}

export function egdViewerFor(position: string, privileged: boolean): EgdViewer | null {
    if (privileged) return { level: 'F2', privileged: true };
    if (position.toUpperCase() === 'F1') return { level: 'F1', privileged: false };
    if (['F2', 'F2C', 'F2D', 'FCD'].includes(position.toUpperCase())) return { level: 'F2', privileged: false };
    return null;
}

export function egdAccess(viewer: EgdViewer, period: EgdPeriod, level: EgdLevel, month: number, publishedYear: number | null) {
    if (month < 4 || month > 14 || publishedYear === null || publishedYear > period.year) return null;
    if (level === viewer.level) {
        if (publishedYear !== period.year || period.opening === 'waiting') return null;
        if (month === period.current) {
            return { mode: 'current' as const, canComplete: period.active && period.opening === 'in-session' && period.month !== 3 && !viewer.privileged };
        }
        if (month < period.current) return { mode: 'review' as const, canComplete: false };
        return null;
    }
    if (viewer.level === 'F2' && level === 'F1' &&
        (publishedYear < period.year || (period.opening !== 'waiting' && month <= period.current))) {
        return { mode: 'review' as const, canComplete: false };
    }
    return null;
}

export function egdGroupId(level: EgdLevel, month: number): string {
    return level + '-' + month;
}

export function egdMonthLabel(month: number): string {
    return month === 14 ? '14월(02월)' : month === 13 ? '13월(01월)' : String(month).padStart(2, '0') + '월';
}

/** Search only the original educational filename; every whitespace-separated term may match any substring. */
export function filterEgdReviewCases(cases: EgdCase[], query: string): EgdCase[] {
    const terms = query.normalize('NFC').trim().toLowerCase().split(/\s+/u).filter(Boolean);
    if (!terms.length) return cases;
    return cases.filter(entry => {
        const name = entry.originalName?.normalize('NFC').toLowerCase() ?? '';
        return terms.every(term => name.includes(term));
    });
}
