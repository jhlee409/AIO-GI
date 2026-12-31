import { displayEgdMonthCode, filterEgdCaseNames, type EgdLevel } from './egd-completion.ts';

export type EgdViewer = { level: EgdLevel; privileged: boolean };
export type EgdCycle = { rosterYear?: number; archivedRosterYear?: number; phase: string };
export type EgdOpening = 'waiting' | 'in-session';
export type EgdPeriod = { year: number; month: number; current: number; opening: EgdOpening; active: boolean; now?: number; refreshAt?: number };
export type EgdCase = { code: string; originalName: string | null };
export type EgdGroup = { id: string; level: EgdLevel; month: number; mode: 'current' | 'review'; cases: EgdCase[] };
export type EgdCatalogue = { courseLevel: EgdLevel; defaultGroup: string; groups: EgdGroup[]; opening: EgdOpening; canComplete: boolean; canBrowseAll?: boolean; policyKey?: string; serverTime?: number; refreshAt?: number };

/** Next monthly KST boundary, including the March 31 opening. Shared by UI and signed media. */
export function egdNextBoundary(now = new Date()): number {
    const korean = new Date(now.getTime() + 9 * 3600_000);
    const year = korean.getUTCFullYear(), month = korean.getUTCMonth();
    const nextMonth = Date.UTC(year, month + 1, 1) - 9 * 3600_000;
    const opening = Date.UTC(year, 2, 31) - 9 * 3600_000;
    return month === 2 && now.getTime() < opening ? opening : nextMonth;
}

export function egdCalendar(cycle: EgdCycle, now = new Date()): EgdPeriod {
    const korean = new Date(now.getTime() + 9 * 3600_000);
    const year = korean.getUTCFullYear(), calendarMonth = korean.getUTCMonth() + 1;
    const calendarYear = year - Number(calendarMonth < 3);
    // The screen rolls over without writing/resetting the stored cycle or scores.
    // An early manual reset may already have prepared a later educational year.
    const academicYear = Math.max(calendarYear, cycle.rosterYear ?? calendarYear);
    const learningStart = Date.UTC(academicYear, 2, 31) - 9 * 3600_000;
    const opening: EgdOpening = now.getTime() < learningStart ? 'waiting' : 'in-session';
    const current = opening === 'waiting' || calendarMonth === 3 ? 4 : calendarMonth < 3 ? calendarMonth + 12 : calendarMonth;
    const active = cycle.phase === 'active' && (cycle.rosterYear === undefined || cycle.rosterYear === academicYear);
    return { year: academicYear, month: calendarMonth, current, opening, active, now: now.getTime(), refreshAt: egdNextBoundary(now) };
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
    if (month < 4 || month > 14 || publishedYear === null) return null;
    // Staff inspect every published month/year, including the annual waiting period.
    if (viewer.privileged) {
        const current = level === viewer.level && publishedYear === period.year && month === period.current && period.opening === 'in-session';
        return { mode: current ? 'current' as const : 'review' as const, canComplete: false };
    }
    // F1 references are an independent complete library for F2, never a monthly rollout.
    if (viewer.level === 'F2' && level === 'F1') return { mode: 'review' as const, canComplete: false };
    if (level !== viewer.level || publishedYear !== period.year || period.opening === 'waiting') return null;
    if (month === period.current) return { mode: 'current' as const, canComplete: period.active };
    return month < period.current ? { mode: 'review' as const, canComplete: false } : null;
}

/** Presentation of an already authorized case, shared by the course list and diagnostic gallery. */
export function egdCourseDisplayMode(viewer: EgdViewer, period: EgdPeriod, courseLevel: EgdLevel, level: EgdLevel, month: number): EgdGroup['mode'] {
    return period.opening === 'in-session' && month === period.current && level === courseLevel
        && (viewer.privileged || viewer.level === courseLevel) ? 'current' : 'review';
}

export function egdGroupId(level: EgdLevel, month: number): string {
    return level + '-' + month;
}

export function egdMonthLabel(month: number): string {
    return String(month).padStart(2, '0') + '월';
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

/** Current learning conceals the diagnosis; review uses the published original filename. */
export function egdCaseDisplayName(group: EgdGroup, entry: EgdCase): string {
    return group.mode === 'current' ? displayEgdMonthCode(entry.code) : entry.originalName ?? '정식 파일명 매칭정보 미등록';
}

export function filterEgdGroupCases(group: EgdGroup, query: string): EgdCase[] {
    if (group.mode === 'review') return filterEgdReviewCases(group.cases, query);
    const matches = new Set(filterEgdCaseNames(group.cases.map(entry => entry.code), query));
    return group.cases.filter(entry => matches.has(entry.code));
}
