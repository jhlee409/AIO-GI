import type { Bucket, File } from '@google-cloud/storage';

interface ReportLog {
    path: string;
    text: string;
    createdAt?: Date;
}

const MAX_CONCURRENT_READS = 24;
const MAX_CACHED_BODIES = 4096;
const MAX_CACHED_BODY_LENGTH = 8192;
const bodies = new Map<string, Promise<string>>();

async function downloadText(file: File): Promise<string> {
    const [data] = await file.download();
    if (!Buffer.isBuffer(data)) throw new Error('Learning log download did not return file contents');
    return data.toString('utf8').replace(/^\uFEFF/, '');
}

function readBody(bucket: Bucket, file: File, generation?: string | number): Promise<string> {
    if (!generation) return downloadText(file);

    // A report always lists current objects. Only reuse the exact listed revision.
    const key = JSON.stringify([bucket.name, file.name, String(generation)]);
    const cached = bodies.get(key);
    if (cached) {
        bodies.delete(key);
        bodies.set(key, cached);
        return cached;
    }

    const pending = downloadText(bucket.file(file.name, { generation }));
    const discard = () => {
        if (bodies.get(key) === pending) bodies.delete(key);
    };
    bodies.set(key, pending);
    if (bodies.size > MAX_CACHED_BODIES) {
        const oldest = bodies.keys().next().value;
        if (oldest !== undefined) bodies.delete(oldest);
    }
    void pending.then(text => {
        if (text.length > MAX_CACHED_BODY_LENGTH) discard();
    }, discard);
    return pending;
}

async function readLog(bucket: Bucket, file: File): Promise<ReportLog> {
    let metadata = file.metadata?.timeCreated ? file.metadata : (await file.getMetadata())[0];
    let text: string;
    try {
        text = await readBody(bucket, file, metadata.generation);
    } catch (error) {
        if (!metadata.generation || Number((error as { code?: number } | null)?.code) !== 404) throw error;
        // A completion can replace a listed object before its body is downloaded.
        metadata = (await file.getMetadata())[0];
        text = await readBody(bucket, file, metadata.generation);
    }
    return {
        path: file.name,
        text,
        createdAt: metadata.timeCreated ? new Date(metadata.timeCreated) : undefined,
    };
}

export async function readReportLogs(bucket: Bucket, files: File[]): Promise<ReportLog[]> {
    const logs = new Array<ReportLog>(files.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_READS, files.length) }, async () => {
        while (next < files.length) {
            const index = next++;
            logs[index] = await readLog(bucket, files[index]);
        }
    }));
    return logs;
}
