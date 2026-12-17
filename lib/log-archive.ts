import { createHash, randomUUID } from 'node:crypto';
import type { Bucket, File } from '@google-cloud/storage';
import type { Auth } from 'firebase-admin/auth';
import { Timestamp, GeoPoint, DocumentReference, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import JSZip from 'jszip';
import { EGD_LOG_PREFIX, readEgdCompletionFile } from './egd-completion.ts';
import { getReportAccountIds, getReportLearners, normalizeLearnerEmail } from './report-learners.ts';
import { getRosterEmail } from './user-roster.ts';

const LOG_PREFIX = 'log/';
const BACKUP_PREFIX = '이전_log/';
const MAX_BACKUP_BYTES = 128 * 1024 * 1024;

export type LogArchiveSelection = { all: true } | {
    all: false;
    users: Record<string, unknown>[];
    extraPositions: string[];
};

type StorageRecord = { name: string; generation: string; entry: string; sha256: string };
type PreparedArchive = { zip: JSZip; records: StorageRecord[]; name: string };

export class UnsafeBackupAccess extends Error {}

function errorCode(error: unknown): number {
    return Number((error as { code?: number | string } | null)?.code);
}

// A client-authenticated request must be denied on this prefix before saving any real backup.
export async function requirePrivateLogArchive(bucket: Bucket, idToken: string): Promise<void> {
    const probe = bucket.file(BACKUP_PREFIX + '.access-check-' + randomUUID());
    await probe.save('archive access check', { resumable: false, preconditionOpts: { ifGenerationMatch: 0 } });
    try {
        const endpoint = 'https://firebasestorage.googleapis.com/v0/b/' + encodeURIComponent(bucket.name) +
            '/o/' + encodeURIComponent(probe.name) + '?alt=media';
        const response = await fetch(endpoint, {
            headers: { Authorization: 'Firebase ' + idToken },
            signal: AbortSignal.timeout(10000),
            redirect: 'error',
        });
        if (response.body) await response.body.cancel();
        if (response.status !== 403) {
            throw new UnsafeBackupAccess('이전_log 폴더를 서버 전용으로 보호하는 Storage 규칙을 먼저 적용해 주세요.');
        }
    } finally {
        await probe.delete({ ignoreNotFound: true });
    }
}

function timestamp(value: Timestamp | undefined) {
    return value ? { seconds: value.seconds, nanoseconds: value.nanoseconds } : null;
}

// Preserve Firestore value types so the JSON files can be used to reconstruct records.
export function firestoreValue(value: unknown): unknown {
    if (value === null) return { nullValue: null };
    if (value instanceof Timestamp) return { timestampValue: timestamp(value) };
    if (value instanceof Date) return { timestampValue: timestamp(Timestamp.fromDate(value)) };
    if (value instanceof GeoPoint) return { geoPointValue: { latitude: value.latitude, longitude: value.longitude } };
    if (value instanceof DocumentReference) return { referenceValue: value.path };
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) return { bytesValue: Buffer.from(value).toString('base64') };
    if (typeof value === 'string') return { stringValue: value };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (typeof value === 'bigint' || (typeof value === 'number' && Number.isSafeInteger(value))) return { integerValue: String(value) };
    if (typeof value === 'number') return { doubleValue: Number.isFinite(value) ? value : String(value) };
    if (Array.isArray(value)) return { arrayValue: value.map(firestoreValue) };
    if (typeof value === 'object' && value) {
        return { mapValue: Object.fromEntries(Object.entries(value).map(([key, child]) => [key, firestoreValue(child)])) };
    }
    throw new Error('Unsupported Firestore backup value');
}

function sha256(data: Buffer): string {
    return createHash('sha256').update(data).digest('hex');
}

function archiveEntry(name: string): string {
    const unsafe = name.split('/').some(part => !part || part === '.' || part === '..' || /[\\:<>"|?*\u0000-\u001F]/.test(part));
    return unsafe ? 'objects/' + sha256(Buffer.from(name)) + '.bin' : name;
}

async function storeVerifiedArchive(bucket: Bucket, archive: PreparedArchive) {
    const content = await archive.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const backup = bucket.file(archive.name);
    await backup.save(content, {
        resumable: false,
        validation: 'crc32c',
        contentType: 'application/zip',
        metadata: { cacheControl: 'private, no-store' },
        preconditionOpts: { ifGenerationMatch: 0 },
    });
    const [stored] = await backup.download({ validation: 'crc32c' });
    if (!stored.equals(content)) throw new Error('The stored ZIP differs from the backup');
    await JSZip.loadAsync(stored, { checkCRC32: true });
    return { path: archive.name, sha256: sha256(stored), bytes: stored.length };
}

export async function backupAndDeleteLogs(
    db: Firestore,
    bucket: Bucket,
    auth: Auth,
    selection: LogArchiveSelection,
    now = new Date(),
) {
    const users = selection.all ? [] : selection.users;
    const emails = new Set(users.map(getRosterEmail).map(normalizeLearnerEmail).filter(Boolean));
    const exactEmails = [...new Set([...users.map(getRosterEmail).filter(Boolean), ...emails])];
    const prefixOwners = new Map<string, Set<string>>();
    if (!selection.all) {
        const names = new Map<string, Set<string>>();
        for (const learner of [...await getReportLearners(db), ...users]) {
            const name = String(learner['이름'] || learner['성명'] || learner.name || '').trim().toLowerCase();
            const email = normalizeLearnerEmail(getRosterEmail(learner));
            if (!name || !email) continue;
            const owners = names.get(name) ?? new Set<string>();
            owners.add(email);
            names.set(name, owners);
        }

        const extras = selection.extraPositions.flatMap(position =>
            position.toUpperCase() === 'F2' ? ['F2', 'F2D', 'F2C', 'FCD'] : [position]);
        for (const user of users) {
            const name = String(user['이름'] || user['성명'] || user.name || '').trim();
            const email = normalizeLearnerEmail(getRosterEmail(user));
            const position = String(user['직위'] || user.position || '').trim();
            if (!name || !email || names.get(name.toLowerCase())?.size !== 1) continue;
            for (const current of [position, ...extras].filter(Boolean)) {
                const prefix = (current + '-' + name + '-').toLowerCase();
                const owners = prefixOwners.get(prefix) ?? new Set<string>();
                owners.add(email);
                prefixOwners.set(prefix, owners);
            }
        }
    }

    const readFirestoreRecords = async () => {
        const watch = db.collection('video_watch_times');
        const emtL = db.collection('emtJobs').where('version', '==', 'EMT-L');
        if (selection.all) {
            const [watchSnapshot, emtSnapshot] = await Promise.all([watch.get(), emtL.get()]);
            return [watchSnapshot.docs, emtSnapshot.docs] as const;
        }
        const watchDocs: QueryDocumentSnapshot[] = [];
        const emtDocs: QueryDocumentSnapshot[] = [];
        for (let start = 0; start < exactEmails.length; start += 30) {
            const batch = exactEmails.slice(start, start + 30);
            const [watchSnapshot, emtSnapshot] = await Promise.all([
                watch.where('email', 'in', batch).get(),
                emtL.where('userEmail', 'in', batch).get(),
            ]);
            watchDocs.push(...watchSnapshot.docs);
            emtDocs.push(...emtSnapshot.docs);
        }
        return [watchDocs, emtDocs] as const;
    };

    const [[regularFiles], [egdFiles], [watchDocs, emtDocs]] = await Promise.all([
        bucket.getFiles({ prefix: LOG_PREFIX }),
        bucket.getFiles({ prefix: EGD_LOG_PREFIX }),
        readFirestoreRecords(),
    ]);
    const egdUids = selection.all ? [] : egdFiles.flatMap(file => {
        const uid = readEgdCompletionFile(file.name)?.uid;
        return uid ? [uid] : [];
    });
    const uidOwners = egdUids.length && emails.size ? await getReportAccountIds(db, auth, egdUids) : new Map<string, string>();
    const date = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).format(now).replace(' ', '_').replace(/:/g, '-');
    const suffix = '_' + date + '_' + randomUUID().slice(0, 8) + '.zip';
    const general: PreparedArchive = { zip: new JSZip(), records: [], name: BACKUP_PREFIX + 'log' + suffix };
    const egd: PreparedArchive = { zip: new JSZip(), records: [], name: BACKUP_PREFIX + 'log_EGD_Lesion_Dx' + suffix };
    let bytes = 0;

    const reserve = (size: number) => {
        if (!Number.isFinite(size) || size < 0 || bytes + size > MAX_BACKUP_BYTES) {
            throw new Error('Archive exceeds available memory');
        }
        bytes += size;
    };

    const prepareStorage = async (files: File[], prefix: string, archive: PreparedArchive) => {
        const candidates = files.filter(file => file.name.startsWith(prefix) && !file.name.endsWith('/'));
        for (let start = 0; start < candidates.length; start += 12) {
            await Promise.all(candidates.slice(start, start + 12).map(async file => {
                const base = file.name.split('/').pop() ?? '';
                const uid = prefix === EGD_LOG_PREFIX ? readEgdCompletionFile(file.name)?.uid : undefined;
                const owner = uid ? uidOwners.get(uid) : undefined;
                const matchingPrefixes = !selection.all && !uid
                    ? Array.from(prefixOwners, ([key, matching]) => base.toLowerCase().startsWith(key) ? [...matching] : []).flat()
                    : [];
                if (!selection.all && uid && (!owner || !emails.has(owner))) return;
                // Raw bodies supply the owner for legacy filenames when the title is ambiguous.
                const metadata = file.metadata?.generation ? file.metadata : (await file.getMetadata())[0];
                const generation = String(metadata.generation ?? '');
                if (!/^\d+$/.test(generation) || !Number.isSafeInteger(Number(generation))) {
                    throw new Error('Source log generation cannot be verified');
                }
                const listedSize = Number(metadata.size);
                reserve(listedSize);
                const [body] = await bucket.file(file.name, { generation }).download({ validation: 'crc32c', decompress: false });
                if (body.length > listedSize) reserve(body.length - listedSize);
                if (!selection.all) {
                    const loggedEmail = /^[ \t]*Email:[ \t]*([^\r\n]+)/im.exec(body.toString('utf8').replace(/^\uFEFF/, ''))?.[1];
                    const match = uid ? owner : loggedEmail ? normalizeLearnerEmail(loggedEmail)
                        : new Set(matchingPrefixes).size === 1 ? matchingPrefixes[0] : undefined;
                    if (!match || !emails.has(match)) {
                        bytes -= Math.max(listedSize, body.length);
                        return;
                    }
                }
                const entry = archiveEntry(file.name);
                archive.zip.file(entry, body);
                archive.records.push({ name: file.name, generation, entry, sha256: sha256(body) });
            }));
        }
    };
    await prepareStorage(regularFiles, LOG_PREFIX, general);
    await prepareStorage(egdFiles, EGD_LOG_PREFIX, egd);
    const docRecords = [...watchDocs, ...emtDocs];
    const finalizedEmtDocs = emtDocs.filter(document => !['pending', 'processing'].includes(String(document.get('status'))));
    const documentsToDelete = [...watchDocs, ...finalizedEmtDocs];
    for (const document of docRecords) {
        if (!document.updateTime) throw new Error('Source Firestore revision cannot be verified');
        const encoded = Buffer.from(JSON.stringify({
            path: document.ref.path,
            createTime: timestamp(document.createTime),
            updateTime: timestamp(document.updateTime),
            data: firestoreValue(document.data()),
        }, null, 2));
        reserve(encoded.length);
        general.zip.file(archiveEntry('firestore/' + document.ref.path + '.json'), encoded);
    }
    for (const archive of [general, egd]) {
        archive.records.sort((a, b) => a.name.localeCompare(b.name));
        archive.zip.file('manifest.json', JSON.stringify({
            version: 1,
            createdAt: now.toISOString(),
            scope: selection.all ? 'all' : 'selected',
            storage: archive.records,
            firestore: archive === general ? {
                video_watch_times: watchDocs.length,
                emtJobs_EMT_L: emtDocs.length,
                emtJobs_EMT_L_retainedInProgress: emtDocs.length - finalizedEmtDocs.length,
            } : {},
        }, null, 2));
    }

    // Both backups must survive a read-back before any source deletion starts.
    const archives = [await storeVerifiedArchive(bucket, general), await storeVerifiedArchive(bucket, egd)];
    const storageRecords = [...general.records, ...egd.records];
    const deleted = { log: 0, egd: 0, watchTime: 0, emtL: 0 };
    let changedOrMissing = 0;
    let failed = 0;
    const remove = async (task: () => Promise<unknown>, kind: keyof typeof deleted) => {
        try {
            await task();
            deleted[kind]++;
        } catch (error) {
            if ([5, 9, 404, 412].includes(errorCode(error))) changedOrMissing++;
            else failed++;
        }
    };
    for (let start = 0; start < storageRecords.length; start += 16) {
        await Promise.all(storageRecords.slice(start, start + 16).map(record => {
            // Pass the exact generation string as a delete query precondition.
            const options = { ifGenerationMatch: record.generation, ignoreNotFound: false };
            return remove(() => bucket.file(record.name).delete(options),
                record.name.startsWith(LOG_PREFIX) ? 'log' : 'egd');
        }));
    }
    for (let start = 0; start < documentsToDelete.length; start += 16) {
        await Promise.all(documentsToDelete.slice(start, start + 16).map(document =>
            remove(() => document.ref.delete({ lastUpdateTime: document.updateTime! }),
                document.ref.parent.id === 'video_watch_times' ? 'watchTime' : 'emtL')));
    }
    return {
        archives,
        backedUp: { log: general.records.length, egd: egd.records.length, watchTime: watchDocs.length, emtL: emtDocs.length },
        deleted, changedOrMissing, failed, emtLInProgressRetained: emtDocs.length - finalizedEmtDocs.length,
    };
}
