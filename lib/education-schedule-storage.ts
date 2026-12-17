import type { Bucket } from '@google-cloud/storage';
import { EDUCATION_SCHEDULE_PREFIX, latestEducationSchedules, MAX_EDUCATION_SCHEDULE_BYTES,
    type EducationScheduleSheet, type LatestEducationSchedule } from './education-schedule.ts';
import { readEducationScheduleWorkbook } from './education-schedule-workbook.ts';

export interface EducationScheduleEntry {
    schedule: LatestEducationSchedule;
    path: string;
    generation?: string;
    size?: number;
}

export class EducationScheduleReadError extends Error {
    readonly status: 413 | 422;
    constructor(message: string, status: 413 | 422) {
        super(message);
        this.status = status;
    }
}

function objectGeneration(value: unknown) {
    return typeof value === 'string' && /^\d+$/.test(value) ? value : undefined;
}
function objectSize(value: unknown) {
    if (value === undefined || value === null || value === '') return undefined;
    const size = Number(value);
    return Number.isSafeInteger(size) && size >= 0 ? size : undefined;
}

/** Always list the current objects; GCS listing already contains their generation and size. */
export async function listEducationScheduleCatalog(bucket: Bucket): Promise<EducationScheduleEntry[]> {
    const [files] = await bucket.getFiles({ prefix: EDUCATION_SCHEDULE_PREFIX });
    const byPath = new Map(files.map(file => [file.name, file]));
    return latestEducationSchedules(files.map(file => file.name)).map(schedule => {
        const path = EDUCATION_SCHEDULE_PREFIX + schedule.fileName;
        const metadata = byPath.get(path)?.metadata;
        return { schedule, path, generation: objectGeneration(metadata?.generation), size: objectSize(metadata?.size) };
    });
}

const parsedWorkbooks = new Map<string, Promise<EducationScheduleSheet[]>>();
const MAX_CACHED_WORKBOOKS = 6;
const MAX_CACHED_CELLS = 25000;

async function downloadAndRead(bucket: Bucket, path: string, generation?: string) {
    const source = generation ? bucket.file(path, { generation }) : bucket.file(path);
    const [buffer] = await source.download();
    if (buffer.length > MAX_EDUCATION_SCHEDULE_BYTES)
        throw new EducationScheduleReadError('일정표 파일이 10MB를 초과합니다.', 413);
    try { return readEducationScheduleWorkbook(buffer); }
    catch (error) {
        throw new EducationScheduleReadError(error instanceof Error ? error.message : '일정표 내용을 읽을 수 없습니다.', 422);
    }
}

/** Reuse only an immutable GCS generation, never a filename or a timed snapshot. */
export async function readEducationScheduleSheets(bucket: Bucket, entry: EducationScheduleEntry) {
    let { generation, size } = entry;
    if (generation === undefined || size === undefined) {
        const file = generation ? bucket.file(entry.path, { generation }) : bucket.file(entry.path);
        const [metadata] = await file.getMetadata();
        generation ??= objectGeneration(metadata.generation);
        size ??= objectSize(metadata.size);
    }
    if (size !== undefined && size > MAX_EDUCATION_SCHEDULE_BYTES)
        throw new EducationScheduleReadError('일정표 파일이 10MB를 초과합니다.', 413);
    if (!generation || !bucket.name) return downloadAndRead(bucket, entry.path, generation);
    const key = JSON.stringify([bucket.name, entry.path, generation]);
    const cached = parsedWorkbooks.get(key);
    if (cached) {
        parsedWorkbooks.delete(key);
        parsedWorkbooks.set(key, cached);
        return cached;
    }
    const pending = downloadAndRead(bucket, entry.path, generation);
    parsedWorkbooks.set(key, pending);
    while (parsedWorkbooks.size > MAX_CACHED_WORKBOOKS) {
        const oldest = parsedWorkbooks.keys().next().value;
        if (oldest !== undefined) parsedWorkbooks.delete(oldest);
    }
    try {
        const sheets = await pending;
        const cells = sheets.reduce((total, sheet) => total + sheet.rows.reduce((count, row) => count + row.cells.length, 0), 0);
        if (cells > MAX_CACHED_CELLS && parsedWorkbooks.get(key) === pending) parsedWorkbooks.delete(key);
        return sheets;
    } catch (error) {
        if (parsedWorkbooks.get(key) === pending) parsedWorkbooks.delete(key);
        throw error;
    }
}

