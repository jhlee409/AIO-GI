import type { Bucket, File, FileMetadata } from '@google-cloud/storage';
import type { Firestore } from 'firebase-admin/firestore';
import { VIDEO_UPLOAD_PATHS } from './video-upload-utils.ts';
import { isSubmissionVideoPath, UPLOAD_COLLECTION, validUploadId } from './private-upload-policy.ts';
import { isActiveEmtJob, parseJobTimestampMs } from './training-cycle.ts';
import { isQueuedEmtJob } from './emt-queue-policy.ts';

export const SUBMITTED_VIDEO_AGE_MS = 5 * 24 * 60 * 60 * 1000;
export const VISUALIZATION_AGE_MS = 3 * 60 * 60 * 1000;
export const VISUALIZATION_PREFIX = 'Simulator_training/EMT/EMT_visualization/';
const VIDEO_PREFIXES = Object.values(VIDEO_UPLOAD_PATHS).map(path => path + '/');
const COURSE_REFERENCE = /(?:^|[-_\s])(?:demo|lecture|expert|sample|tutorial)(?:[-_\s.]|$)|강의|시범|모범/i;
const TEMPORARY_STATES = ['issued', 'cancelled', 'failed'];

type CleanupCounts = {
    examined: number; eligible: number; deleted: number; alreadyAbsent: number;
    changed: number; protected: number; invalidMetadata: number; failed: number;
};
const counts = (): CleanupCounts => ({ examined: 0, eligible: 0, deleted: 0, alreadyAbsent: 0,
    changed: 0, protected: 0, invalidMetadata: 0, failed: 0 });

function safeStoragePath(name: string) {
    return !name.includes('\\') && !name.split('/').some(part => !part || part === '.' || part === '..' || COURSE_REFERENCE.test(part));
}

export function isExpiredSubmissionPath(name: string) {
    return safeStoragePath(name) && isSubmissionVideoPath(name) && /\.(mp4|avi)$/i.test(name);
}

export function isVisualizationFramePath(name: string) {
    return name.startsWith(VISUALIZATION_PREFIX) && safeStoragePath(name) &&
        /^frame_\d+\.(?:jpe?g|png)$/i.test(name.split('/').at(-1) || '');
}

function temporaryIntentExpired(data: Record<string, unknown> | undefined, now: number) {
    if (!data || !TEMPORARY_STATES.includes(String(data.state))) return false;
    const expires = parseJobTimestampMs(data.expiresAt);
    return expires !== null && expires <= now;
}

function code(error: unknown) { return Number((error as { code?: unknown })?.code); }

async function cleanFiles(bucket: Bucket, files: File[], age: number, eligiblePath: (name: string) => boolean,
    dryRun: boolean, now: number, protect?: (file: File, meta: FileMetadata) => Promise<boolean>) {
    const result = counts();
    for (const file of files) {
        result.examined++;
        if (!eligiblePath(file.name)) { result.protected++; continue; }
        try {
            const metadata = file.metadata?.timeCreated && file.metadata?.generation
                ? file.metadata : (await file.getMetadata())[0];
            const timeCreated = Date.parse(String(metadata.timeCreated || ''));
            const generation = String(metadata.generation || '');
            if (!Number.isFinite(timeCreated) || !/^\d+$/.test(generation) || generation === '0') {
                result.invalidMetadata++; continue;
            }
            if (timeCreated > now - age) continue;
            if (protect && await protect(file, metadata)) { result.protected++; continue; }
            result.eligible++;
            if (dryRun) continue;
            // A replaced object is a different upload. Never delete it using stale list metadata.
            await bucket.file(file.name).delete({ ifGenerationMatch: generation, ignoreNotFound: false });
            result.deleted++;
        } catch (error) {
            if (code(error) === 404) result.alreadyAbsent++;
            else if (code(error) === 412) result.changed++;
            else result.failed++;
        }
    }
    return result;
}

export async function cleanVisualizationFrames(bucket: Bucket, dryRun: boolean, now = Date.now()) {
    const [files] = await bucket.getFiles({ prefix: VISUALIZATION_PREFIX });
    return cleanFiles(bucket, files, VISUALIZATION_AGE_MS, isVisualizationFramePath, dryRun, now);
}

export async function cleanTemporaryUploadIntents(db: Firestore, dryRun: boolean, now = Date.now()) {
    const result = counts();
    const snapshot = await db.collection(UPLOAD_COLLECTION).where('state', 'in', TEMPORARY_STATES).get();
    for (const doc of snapshot.docs) {
        result.examined++;
        if (!temporaryIntentExpired(doc.data(), now)) continue;
        result.eligible++;
        if (dryRun) continue;
        try {
            const removed = await db.runTransaction(async tx => {
                const latest = await tx.get(doc.ref);
                // Recheck state AND expiry in the transaction; a claim may have won the race.
                if (!temporaryIntentExpired(latest.data(), now)) return false;
                tx.delete(doc.ref);
                return true;
            });
            if (removed) result.deleted++; else result.changed++;
        } catch { result.failed++; }
    }
    return result;
}

/** Caller must hold the same training-cycle writer lease as uploads and grading. */
export async function runAutomaticCleanup(db: Firestore, bucket: Bucket, dryRun: boolean, now = Date.now()) {
    const [groups, jobs] = await Promise.all([
        Promise.all(VIDEO_PREFIXES.map(async prefix => (await bucket.getFiles({ prefix }))[0])),
        db.collection('emtJobs').where('status', 'in', ['pending', 'processing']).get(),
    ]);
    const activeVideos = new Set(jobs.docs.map(doc => doc.data()).filter(data =>
        isActiveEmtJob(data, now) || (isQueuedEmtJob(data) && Number(data.queueDeadlineAt) > now))
        .map(data => String(data.videoPath || '')));
    const videos = await cleanFiles(bucket, groups.flat(), SUBMITTED_VIDEO_AGE_MS, isExpiredSubmissionPath, dryRun, now,
        async (file, metadata) => {
            if (activeVideos.has(file.name)) return true;
            const id = metadata.metadata?.aioUploadId;
            if (!id) return false; // Older submissions predate upload intents.
            if (!validUploadId(id)) return true;
            const intent = (await db.collection(UPLOAD_COLLECTION).doc(id).get()).data();
            // Valid owned submissions stay protected while actively processing. Keep the ownership
            // record itself, including completed submissions, even after the video expires.
            return !!intent && (intent.path !== file.name || intent.state === 'processing' ||
                (!!intent.generation && String(intent.generation) !== String(metadata.generation)));
        });
    const visualization = await cleanVisualizationFrames(bucket, dryRun, now);
    const temporaryUploads = await cleanTemporaryUploadIntents(db, dryRun, now);
    return { dryRun, videos, visualization, temporaryUploads };
}
