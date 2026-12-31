import {styleInactiveReportCells} from './report-export.ts';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { GeoPoint, Timestamp, type Firestore } from 'firebase-admin/firestore';
import type { Bucket } from '@google-cloud/storage';
import { firestoreValue } from './log-archive.ts';
import { archiveRosterForReset } from './roster-history.ts';
import { activeCycleWriters, claimResetWorker, completeOwnedReset, isActiveEmtJob, requireOwnedReset, updateOwnedReset } from './training-cycle.ts';

const COLLECTIONS = ['video_watch_times', 'emtJobs'] as const;
// These are private learner-output roots, never the parent folders containing lectures.
const SUBMISSION_PREFIXES = [
    'Simulator_training/MT/MT_result/', 'Simulator_training/EMT/EMT_result/',
    'Simulator_training/EMT/EMT_visualization/', 'Simulator_training/LHT/LHT_result/',
    'Simulator_training/SHT/SHT_result/',
] as const;
const PREFIXES = ['log/', 'log_EGD_Lesion_Dx/', ...SUBMISSION_PREFIXES];
const VIDEO_EXTENSION = /\.(mp4|avi|mov|wmv|mkv|webm|m4v|mpeg|mpg|m2ts|mxf|3gp|flv|ogv|ts)$/i;
const REPORT_EXTENSION = /\.(txt|csv|tsv|pdf|docx?|xlsx?|json|xml|html?|rtf|ods|odt)$/i;
const COURSE_NAME = /(?:^|[-_\s])(?:demo|lecture|expert|sample|tutorial)(?:[-_\s.]|$)|강의|시범|모범/i;
const safeObject = (name: string) => !name.endsWith('/') && !name.includes('\\') &&
    !name.split('/').some(part => !part || part === '.' || part === '..');
const inSubmissionFolder = (name: string) => safeObject(name) && SUBMISSION_PREFIXES.some(prefix => name.startsWith(prefix));
const submittedObject = (name: string) => inSubmissionFolder(name) &&
    !name.split('/').some(part => COURSE_NAME.test(part));
const videoObject = (name: string, contentType = '') => !REPORT_EXTENSION.test(name) &&
    (VIDEO_EXTENSION.test(name) || contentType.toLowerCase().startsWith('video/'));
const sha = (data: Uint8Array | string) => createHash('sha256').update(data).digest('hex');
// All non-video learner outputs are archived, including legacy reports and report attachments.
const allowedObject = (name: string) => safeObject(name) && !VIDEO_EXTENSION.test(name) &&
    (name.startsWith('log/') || name.startsWith('log_EGD_Lesion_Dx/') || inSubmissionFolder(name));
const allowedDocument = (name: string) => /^(video_watch_times|emtJobs)\/[^/]+$/.test(name);
interface Version { seconds: number; nanoseconds: number }
interface Entry { source: 'storage' | 'firestore'; name: string; revision: string | Version; file: string; bytes: number; sha256: string }
interface FileEntry { file: string; bytes: number; sha256: string }
interface DeleteOnlyVideo { name: string; revision: string; bytes: string; contentType: string }
export interface CycleBackupManifest {
    schemaVersion: 1 | 2; bucket: string; cycleId: string; resetId: string; label: string; createdAt: string;
    inventorySha256: string; entries: Entry[]; reportFiles: FileEntry[]; deleteOnlyVideos?: DeleteOnlyVideo[];
}
export interface CycleReport { tableData: unknown[][]; [key: string]: unknown }
function revision(value: { seconds: number; nanoseconds: number } | undefined): Version {
    if (!value) throw new Error('A learning record has no verifiable revision');
    return { seconds: value.seconds, nanoseconds: value.nanoseconds };
}
function within(root: string, relative: string) {
    const resolved = path.resolve(root, relative);
    if (path.isAbsolute(relative) || !resolved.startsWith(root + path.sep)) throw new Error('Unsafe backup path');
    return resolved;
}
async function ensureFolder(directory: string) {
    await fs.mkdir(directory, { recursive: true });
    if ((await fs.lstat(directory)).isSymbolicLink()) throw new Error('Backup folders must not be junctions or symbolic links');
}
async function inventory(db: Firestore, bucket: Bucket) {
    const files = (await Promise.all(PREFIXES.map(async prefix => (await bucket.getFiles({ prefix }))[0])))
        .flat().filter(file => allowedObject(file.name) || submittedObject(file.name));
    const storage = [];
    const videos: DeleteOnlyVideo[] = [];
    for (const file of files) {
        const metadata = file.metadata?.generation ? file.metadata : (await file.getMetadata())[0];
        const generation = String(metadata.generation ?? '');
        if (!/^\d+$/.test(generation)) throw new Error('A learning log has no verifiable Storage generation');
        if (videoObject(file.name, String(metadata.contentType ?? ''))) {
            if (submittedObject(file.name)) videos.push({ name: file.name, revision: generation,
                bytes: String(metadata.size ?? '0'), contentType: String(metadata.contentType ?? '') });
        } else if (allowedObject(file.name)) storage.push({ name: file.name, revision: generation, metadata });
    }
    const documents = (await Promise.all(COLLECTIONS.map(async name => (await db.collection(name).get()).docs))).flat();
    if (documents.some(doc => doc.ref.parent.id === 'emtJobs' && isActiveEmtJob(doc.data()))) {
        throw new Error('EMT/EMT-L 분석이 진행 중입니다. 분석이 끝난 뒤 다시 시도해 주세요.');
    }
    const signatures = [
        ...storage.map(file => ({ source: 'storage', name: file.name, revision: file.revision })),
        ...documents.map(doc => ({ source: 'firestore', name: doc.ref.path, revision: revision(doc.updateTime) })),
    ];
    return { storage, documents, videos, signatures, sha256: inventoryDigest(signatures) };
}
function inventoryDigest(signatures: Array<Pick<Entry, 'source'|'name'|'revision'> | { source: string; name: string; revision: string | Version }>) {
    return sha(JSON.stringify([...signatures].sort((a,b) => (a.source + a.name).localeCompare(b.source + b.name))));
}
async function saveFile(root: string, relative: string, body: Buffer): Promise<FileEntry> {
    const target = within(root, relative);
    await ensureFolder(path.dirname(target));
    const handle = await fs.open(target, 'wx');
    try { await handle.writeFile(body); await handle.sync(); } finally { await handle.close(); }
    const actual = await fs.readFile(target);
    if (!actual.equals(body)) throw new Error('Backup read-back verification failed');
    return { file: relative, bytes: actual.length, sha256: sha(actual) };
}
function csv(value: unknown) {
    let text = String(value ?? '');
    if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g,'""') + '"';
}

/** Captures all grading records and the actual instructor report, without deleting anything. */
export async function prepareCycleBackup(db: Firestore, bucket: Bucket, destination: string,
    cycle: { cycleId: string; resetId: string; label: string }, report: CycleReport, identities: unknown) {
    if (!report || !Array.isArray(report.tableData) || report.tableData.length < 3 || !report.tableData.every(Array.isArray)) {
        throw new Error('전체 리포트 형식을 확인하지 못했습니다. 기록을 삭제하지 않습니다.');
    }
    if (!path.isAbsolute(destination) || path.parse(destination).root === path.resolve(destination)) throw new Error('A dedicated absolute backup folder is required');
    const directory = path.resolve(destination);
    await ensureFolder(directory);
    const label = cycle.label.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 60) || '교육주기';
    const folder = within(directory, label + '_' + new Date().toISOString().replace(/[:.]/g,'-') + '_' + randomUUID().slice(0,8));
    await ensureFolder(folder);
    const source = await inventory(db, bucket);
    const entries: Entry[] = [];
    const reportFiles: FileEntry[] = [];
    for (const file of source.storage) {
        const [body] = await bucket.file(file.name, { generation: file.revision }).download({ validation: 'crc32c', decompress: false });
        const saved = await saveFile(folder, 'storage/' + sha(file.name) + '.bin', body);
        reportFiles.push(await saveFile(folder, 'storage/' + sha(file.name) + '.metadata.json', Buffer.from(JSON.stringify(file.metadata, null, 2))));
        entries.push({ source: 'storage', name: file.name, revision: file.revision, ...saved });
    }
    for (const doc of source.documents) {
        const payload = Buffer.from(JSON.stringify({ path: doc.ref.path, createTime: doc.createTime ? revision(doc.createTime) : null,
            updateTime: revision(doc.updateTime), data: firestoreValue(doc.data()) }, null, 2));
        const saved = await saveFile(folder, 'firestore/' + doc.ref.parent.id + '/' + sha(doc.ref.path) + '.json', payload);
        entries.push({ source: 'firestore', name: doc.ref.path, revision: revision(doc.updateTime), ...saved });
    }
    reportFiles.push(await saveFile(folder, '전체리포트.json', Buffer.from(JSON.stringify(report, null, 2))));
    reportFiles.push(await saveFile(folder, '전체리포트.csv', Buffer.from('\uFEFF' + report.tableData.map(row => row.map(csv).join(',')).join('\r\n'))));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(report.tableData), 'Report');
    const rawWorkbook=XLSX.write(workbook,{type:'buffer',bookType:'xlsx'});
    const inactive=(report.inapplicableCells??[]) as [number,number][];
    reportFiles.push(await saveFile(folder,'전체리포트.xlsx',inactive.length?Buffer.from(await styleInactiveReportCells(rawWorkbook,inactive)):rawWorkbook));
    reportFiles.push(await saveFile(folder, '학습자식별정보.json', Buffer.from(JSON.stringify(identities, null, 2))));
    const manifest: CycleBackupManifest = { schemaVersion: 2, bucket: bucket.name, ...cycle, createdAt: new Date().toISOString(),
        inventorySha256: source.sha256, entries, reportFiles, deleteOnlyVideos: source.videos };
    const encoded = Buffer.from(JSON.stringify(manifest, null, 2));
    await saveFile(folder, 'manifest.json', encoded);
    const manifestSha256 = sha(encoded);
    await verifyCycleBackup(folder, manifestSha256);
    await saveFile(folder, '백업검증완료.json', Buffer.from(JSON.stringify({ schemaVersion: 1, manifestSha256, records: entries.length, videosExcluded: source.videos.length, verifiedAt: new Date().toISOString() }, null, 2)));
    return { folder, manifestSha256, records: entries.length };
}

/** No network access: every body, metadata file and report is read back from the independent folder. */
export async function verifyCycleBackup(folder: string, expectedSha256: string): Promise<CycleBackupManifest> {
    const encoded = await fs.readFile(path.join(folder, 'manifest.json'));
    if (sha(encoded) !== expectedSha256) throw new Error('Backup manifest integrity check failed');
    const manifest = JSON.parse(encoded.toString('utf8')) as CycleBackupManifest;
    if (![1,2].includes(manifest.schemaVersion) || !Array.isArray(manifest.entries) || !Array.isArray(manifest.reportFiles) ||
        (manifest.schemaVersion === 2 && !Array.isArray(manifest.deleteOnlyVideos))) throw new Error('Invalid backup manifest');
    for (const entry of manifest.entries) {
        if ((entry.source === 'storage' && (!allowedObject(entry.name) || typeof entry.revision !== 'string' || !/^\d+$/.test(entry.revision))) ||
            (entry.source === 'firestore' && (!allowedDocument(entry.name) || typeof entry.revision !== 'object')) ||
            !['storage','firestore'].includes(entry.source)) throw new Error('Backup contains an unauthorized deletion target');
    }
    const files = new Set(manifest.reportFiles.map(entry=>entry.file));
    if (files.size !== manifest.reportFiles.length || !['전체리포트.json','전체리포트.xlsx','전체리포트.csv','학습자식별정보.json'].every(name=>files.has(name))) {
        throw new Error('Archived report files are missing or duplicated');
    }
    for (const entry of manifest.entries) {
        if (entry.source==='storage' && (entry.file !== 'storage/'+sha(entry.name)+'.bin' || !files.has('storage/'+sha(entry.name)+'.metadata.json'))) throw new Error('Archived Storage mapping is incomplete');
        if (entry.source==='firestore' && entry.file !== 'firestore/'+entry.name.split('/')[0]+'/'+sha(entry.name)+'.json') throw new Error('Archived Firestore mapping is invalid');
    }
    if (new Set(manifest.entries.map(entry => entry.source + ':' + entry.name)).size !== manifest.entries.length ||
        inventoryDigest(manifest.entries.map(({source,name,revision})=>({source,name,revision}))) !== manifest.inventorySha256) {
        throw new Error('Backup inventory integrity check failed');
    }
    for (const video of manifest.deleteOnlyVideos ?? []) {
        if (!submittedObject(video.name) || !videoObject(video.name, video.contentType) || !/^\d+$/.test(video.revision) ||
            !/^\d+$/.test(video.bytes) || Object.keys(video).some(key => !['name','revision','bytes','contentType'].includes(key))) {
            throw new Error('Backup contains an unauthorized delete-only video target');
        }
    }
    // The video inventory is metadata only: video bytes are never downloaded into a backup.
    const realFolder = await fs.realpath(folder);
    for (const entry of [...manifest.entries, ...manifest.reportFiles]) {
        const target = within(folder, entry.file);
        if ((await fs.lstat(target)).isSymbolicLink() || (await fs.realpath(target)) !== path.join(realFolder,entry.file)) throw new Error('Unsafe linked backup file');
        const body = await fs.readFile(target);
        if (body.length !== entry.bytes || sha(body) !== entry.sha256) throw new Error('Backup file integrity check failed');
    }
    const storedReport = JSON.parse(await fs.readFile(within(folder, '전체리포트.json'), 'utf8')) as CycleReport;
    if (await fs.readFile(within(folder,'전체리포트.csv'),'utf8') !== '\uFEFF' + storedReport.tableData.map(row=>row.map(csv).join(',')).join('\r\n')) throw new Error('CSV report differs from the source report');
    const workbook = XLSX.read(await fs.readFile(within(folder, '전체리포트.xlsx')), { type: 'buffer' });
    const actual = XLSX.utils.sheet_to_json(workbook.Sheets.Report, { header: 1, defval: '' });
    // The source table is JSON-normalized, including empty cells, before comparing Excel values.
    const width = Math.max(...[...storedReport.tableData, ...actual as unknown[][]].map(row => row.length));
    const normalized = (rows: unknown[][]) => rows.map(row => Array.from({ length: width }, (_, index) => row[index] ?? ''));
    if (JSON.stringify(normalized(actual as unknown[][])) !== JSON.stringify(normalized(storedReport.tableData))) throw new Error('Excel report differs from the source report');
    return manifest;
}

/** Reconstruct typed Firestore values without accessing any live project. */
export function decodeCycleValue(encoded: unknown, reference: (name: string) => unknown = name => ({ path: name })): unknown {
    if (!encoded || typeof encoded !== 'object' || Object.keys(encoded).length !== 1) throw new Error('Invalid archived Firestore value');
    const [type, value] = Object.entries(encoded)[0];
    switch (type) {
        case 'nullValue': return null;
        case 'stringValue': case 'booleanValue': return value;
        case 'integerValue': { const number = BigInt(value); return number >= BigInt(Number.MIN_SAFE_INTEGER) && number <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(number) : number; }
        case 'doubleValue': return Number(value);
        case 'timestampValue': return new Timestamp(value.seconds, value.nanoseconds);
        case 'geoPointValue': return new GeoPoint(value.latitude, value.longitude);
        case 'bytesValue': return Buffer.from(value, 'base64');
        case 'referenceValue': return reference(value);
        case 'arrayValue': return value.map((child: unknown)=>decodeCycleValue(child, reference));
        case 'mapValue': return Object.fromEntries(Object.entries(value).map(([key, child])=>[key,decodeCycleValue(child,reference)]));
        default: throw new Error('Unsupported archived Firestore value');
    }
}

/** Load verified records, preserving original names, bytes, timestamps and typed fields. */
export async function readVerifiedCycleSnapshot(folder: string, expectedSha256: string) {
    const manifest = await verifyCycleBackup(folder, expectedSha256);
    const readJson = async (file: string) => JSON.parse(await fs.readFile(within(folder, file), 'utf8'));
    const storage = new Map<string, { body: Buffer; metadata: Record<string, unknown> }>();
    const documents = new Map<string, { createTime: Version | null; updateTime: Version; encoded: unknown; data: Record<string, unknown> }>();
    for (const entry of manifest.entries) {
        if (entry.source === 'storage') {
            const metadata = await readJson('storage/' + sha(entry.name) + '.metadata.json');
            if (String(metadata.generation) !== entry.revision) throw new Error('Archived metadata revision mismatch');
            storage.set(entry.name, { body: await fs.readFile(within(folder, entry.file)), metadata });
        } else {
            const record = await readJson(entry.file);
            if (record.path !== entry.name || JSON.stringify(record.updateTime) !== JSON.stringify(entry.revision)) throw new Error('Archived document revision mismatch');
            documents.set(entry.name, { createTime: record.createTime, updateTime: record.updateTime, encoded: record.data, data: decodeCycleValue(record.data) as Record<string, unknown> });
        }
    }
    return { manifest, storage, documents, report: await readJson('전체리포트.json') as CycleReport, identities: await readJson('학습자식별정보.json') };
}

/** Deletion resumes only from the original complete archive, with a matching live subset. */
export async function deleteVerifiedCycleRecords(db: Firestore, bucket: Bucket, folder: string, manifestSha256: string, ownerUid: string, workerId?: string, finishAccounts?: () => Promise<unknown>) {
    const manifest = await verifyCycleBackup(folder, manifestSha256);
    if (manifest.schemaVersion !== 2) throw new Error('이전 형식 백업은 검증만 가능합니다. 최신 초기화로 새 백업을 만들어 주세요.');
    if (manifest.bucket !== bucket.name) throw new Error('Backup belongs to a different Storage bucket');
    const receipt = JSON.parse(await fs.readFile(within(folder,'백업검증완료.json'),'utf8'));
    if (receipt.manifestSha256 !== manifestSha256 || receipt.records !== manifest.entries.length) throw new Error('Verified backup receipt is missing or invalid');
    const ownedWorker = workerId ? undefined : await claimResetWorker(db, manifest.resetId, ownerUid);
    try {
        return await deleteCycleInventory(db,bucket,folder,manifestSha256,ownerUid,workerId ?? ownedWorker!.id,manifest,finishAccounts);
    } finally { await ownedWorker?.release(); }
}

async function deleteCycleInventory(db: Firestore, bucket: Bucket, folder: string, manifestSha256: string, ownerUid: string, workerId: string, manifest: CycleBackupManifest, finishAccounts?: () => Promise<unknown>) {
    const state = await requireOwnedReset(db, manifest.resetId, ownerUid, workerId);
    if (state.cycleId !== manifest.cycleId) throw new Error('The training cycle changed');
    if (await activeCycleWriters(db)) throw new Error('진행 중인 학습 저장이 남아 있습니다.');
    const live = await inventory(db, bucket);
    const original = new Map(manifest.entries.map(entry=>[entry.source+':'+entry.name,entry]));
    const unchanged = live.signatures.every(item=>JSON.stringify(original.get(item.source+':'+item.name)?.revision)===JSON.stringify(item.revision));
    if (!unchanged || (!state.deletionStarted && live.sha256 !== manifest.inventorySha256)) throw new Error('백업 후 원본 기록이 변경되었습니다. 삭제하지 않았습니다.');
    if (state.deletionStarted) {
        if (state.backupPath !== folder || state.backupSha256 !== manifestSha256) throw new Error('최초 검증 백업과 일치하지 않습니다.');
    } else {
        await archiveRosterForReset(db, manifest.resetId, ownerUid);
    }
    await updateOwnedReset(db, manifest.resetId, ownerUid, { phase: 'deleting', deletionStarted: true, backupPath: folder, backupSha256: manifestSha256 }, workerId);
    const remainingNames = new Set(live.signatures.map(item=>item.source+':'+item.name));
    for (const entry of manifest.entries.filter(item=>remainingNames.has(item.source+':'+item.name))) {
        await requireOwnedReset(db, manifest.resetId, ownerUid, workerId);
        if (entry.source === 'storage') {
            await bucket.file(entry.name).delete({ ifGenerationMatch: entry.revision as string, ignoreNotFound: false });
        } else {
            const version = entry.revision as Version;
            await db.doc(entry.name).delete({ lastUpdateTime: new Timestamp(version.seconds, version.nanoseconds) });
        }
    }
    const deletedVideos: DeleteOnlyVideo[] = [];
    const alreadyAbsentVideos: DeleteOnlyVideo[] = [];
    const liveVideoNames = new Set(live.videos.map(video=>video.name));
    const previouslyAbsentVideos = state.deletionStarted ? (manifest.deleteOnlyVideos ?? []).filter(video=>!liveVideoNames.has(video.name)) : [];
    // Lifecycle expiry may remove videos during backup. Relist each pass and condition every delete
    // on its current generation. Late uploads are removed too; a persistent race blocks completion.
    for (let pass = 0; pass < 3; pass++) {
        const current = await inventory(db, bucket);
        if (current.storage.length || current.documents.length) throw new Error('남은 학습 기록이 있어 새 교육주기를 시작하지 않았습니다.');
        if (!current.videos.length) break;
        await saveFile(folder, `제출영상삭제계획-${randomUUID()}-${pass + 1}.json`, Buffer.from(JSON.stringify({
            resetId: manifest.resetId, payloadBackedUp: false, videos: current.videos,
        }, null, 2)));
        for (const video of current.videos) {
            await requireOwnedReset(db, manifest.resetId, ownerUid, workerId);
            try {
                await bucket.file(video.name).delete({ ifGenerationMatch: video.revision, ignoreNotFound: false });
                deletedVideos.push(video);
            } catch (error) {
                const code = Number((error as { code?: number | string }).code);
                if (code === 404) alreadyAbsentVideos.push(video);
                else if (code !== 412) throw error; // A replaced version must be relisted before a retry.
            }
        }
    }
    const remaining = await inventory(db, bucket);
    if (remaining.storage.length || remaining.documents.length || remaining.videos.length) throw new Error('남은 학습 기록이 있어 새 교육주기를 시작하지 않았습니다.');
    const accountCleanup = finishAccounts ? await finishAccounts() : undefined;
    const receipt = { accountCleanup, resetId: manifest.resetId, deleted: manifest.entries.length, previouslyAbsentRecords: manifest.entries.length - remainingNames.size, videosDeleted: deletedVideos.length,
        videoPayloadBackedUp: false, deletedVideos, alreadyAbsentVideos, previouslyAbsentVideos,
        expiredBeforeDeletion: (manifest.deleteOnlyVideos ?? []).filter(video =>
            !deletedVideos.some(item => item.name === video.name) && !alreadyAbsentVideos.some(item => item.name === video.name) && !previouslyAbsentVideos.some(item=>item.name===video.name)),
        manifestSha256, completedAt: new Date().toISOString() };
    const receiptPath = within(folder, '초기화완료.json');
    let completed = receipt;
    try {
        completed = JSON.parse(await fs.readFile(receiptPath, 'utf8')) as typeof receipt;
        if (completed.resetId !== manifest.resetId || completed.manifestSha256 !== manifestSha256 || completed.deleted !== manifest.entries.length) throw new Error('Invalid previous completion receipt');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        const temporary = await saveFile(folder, '초기화완료-' + randomUUID() + '.tmp', Buffer.from(JSON.stringify(receipt, null, 2)));
        await fs.rename(within(folder, temporary.file), receiptPath);
    }
    await completeOwnedReset(db, manifest.resetId, ownerUid, folder, manifestSha256, workerId, Boolean(finishAccounts), (accountCleanup as {institutions?:string[]}|undefined)?.institutions);
    return completed;
}
