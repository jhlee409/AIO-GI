export const EDUCATION_SCHEDULE_PREFIX = 'education_schedule/';
export const MAX_EDUCATION_SCHEDULE_BYTES = 10 * 1024 * 1024;

export interface EducationScheduleFile {
    fileName: string;
    year: string;
    institution: string;
    version: string;
}

export interface LatestEducationSchedule extends EducationScheduleFile {
    versionCount: number;
}

export interface EducationScheduleCell {
    column: number;
    text: string;
    fill?: string;
    rowSpan?: number;
    colSpan?: number;
}

export interface EducationScheduleSheet {
    name: string;
    columns: { label: string; width: number }[];
    rows: { number: number; height: number; cells: EducationScheduleCell[] }[];
    notes: { rowNumber: number; text: string }[];
    isAnnualSchedule: boolean;
}

export interface EducationScheduleView {
    schedule: LatestEducationSchedule | null;
    sheets: EducationScheduleSheet[];
    schedules: LatestEducationSchedule[];
}

/** Mark the right edge of each month, including extended academic-year labels. */
export function annualScheduleMonthEnds(sheet: EducationScheduleSheet): Set<number> {
    const months: (string | undefined)[] = Array(sheet.columns.length);
    for (const cell of sheet.rows[0]?.cells ?? []) {
        const month = cell.column >= 4 ? /^(\d{1,2})\s*월/.exec(cell.text.trim())?.[1] : undefined;
        if (month) months.fill(month, cell.column, cell.column + (cell.colSpan ?? 1));
    }
    return new Set(months.flatMap((month, index) => month && month !== months[index + 1] ? [index] : []));
}

/** Fit calendar columns to the visible grid content, independent of Excel footer notes. */
export function measureAnnualScheduleColumns(
    sheet: EducationScheduleSheet,
    measureText: (text: string, header: boolean) => number,
): number[] {
    const widths = sheet.columns.map(column => Math.max(24, Math.ceil(measureText(column.label, true)) + 8));
    const merged: { start: number; end: number; width: number }[] = [];
    for (const row of sheet.rows) {
        for (const cell of row.cells) {
            const padding = cell.column < 4 ? 8 : 4;
            const textWidth = Math.max(...cell.text.split(/\r?\n/).map(line => measureText(line, row.number === 1)));
            const required = Math.ceil(textWidth) + padding + 4;
            const span = cell.colSpan ?? 1;
            if (span === 1) widths[cell.column] = Math.max(widths[cell.column], required);
            else merged.push({ start: cell.column, end: Math.min(widths.length, cell.column + span), width: required });
        }
    }
    for (const cell of merged) {
        const available = widths.slice(cell.start, cell.end).reduce((sum, value) => sum + value, 0);
        if (available < cell.width) widths[cell.end - 1] += cell.width - available;
    }
    return widths;
}

/** Storage and upload files use the existing Korean filename convention. */
export function parseEducationScheduleName(fileName: string): EducationScheduleFile | null {
    if (fileName.length > 240 || /[\/\\\x00-\x1f]/.test(fileName)) return null;
    const match = /^연간일정_(.+)_(\d{4})_v(\d{1,9}(?:\.\d{1,9})*)\.xlsx$/i.exec(fileName.normalize('NFC'));
    if (!match || !match[1].trim() || match[1] !== match[1].trim()) return null;
    return { fileName, institution: match[1], year: match[2], version: match[3] };
}

/** Compare each dotted version component numerically, including leading zeros. */
export function compareEducationScheduleVersions(left: string, right: string): number {
    const a = left.split('.').map(Number);
    const b = right.split('.').map(Number);
    for (let index = 0; index < Math.max(a.length, b.length); index++) {
        const difference = (a[index] ?? 0) - (b[index] ?? 0);
        if (difference) return difference;
    }
    return 0;
}

export function latestEducationSchedules(paths: string[]): LatestEducationSchedule[] {
    const groups = new Map<string, LatestEducationSchedule>();
    for (const path of paths) {
        if (!path.startsWith(EDUCATION_SCHEDULE_PREFIX)) continue;
        const parsed = parseEducationScheduleName(path.slice(EDUCATION_SCHEDULE_PREFIX.length));
        if (!parsed) continue;
        const key = JSON.stringify([parsed.year, parsed.institution]);
        const previous = groups.get(key);
        if (!previous) {
            groups.set(key, { ...parsed, versionCount: 1 });
            continue;
        }
        const comparison = compareEducationScheduleVersions(parsed.version, previous.version);
        // Equal versions may already exist in Storage. Choose deterministically.
        const latest = comparison > 0 || (comparison === 0 && parsed.fileName > previous.fileName)
            ? parsed : previous;
        groups.set(key, { ...latest, versionCount: previous.versionCount + 1 });
    }
    return [...groups.values()].sort((a, b) => b.year.localeCompare(a.year) || a.institution.localeCompare(b.institution, 'ko'));
}
