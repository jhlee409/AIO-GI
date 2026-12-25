import { createHash } from 'node:crypto';
import type { Bucket } from '@google-cloud/storage';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { egdStoragePath, f1ImageFileName, readPilotGeometry, type F1PilotAnnotation } from './egd-f1-pilot.ts';

const COLLECTION = 'egdDxAnnotations';
const PILOT = 'advanced-f1-pilot';
const CASE_PREFIX = 'advanced-f1-case:';
const IMAGE_PREFIX = 'advanced-f1-image:sha256:';
const digestCache = new Map<string, Promise<string>>();

type LegacyAnnotation = F1PilotAnnotation & { zoom?: unknown };
export type ImageAnnotation = LegacyAnnotation & { imageHash: string; schemaVersion: 2; migratedFrom?: string };
export interface F1ImageIdentity { imageName: string; imageRevision: string; imageHash: string }
interface LoadedAnnotation { identity: F1ImageIdentity; record: ImageAnnotation | null; warning?: string }
interface LegacyCandidate { ref: DocumentReference; record: LegacyAnnotation }

export class AnnotationConflict extends Error {}

function missingObject(cause: unknown) {
    return Number((cause as { code?: unknown })?.code) === 404;
}

function checkedRecord(value: unknown, imageHash: string): ImageAnnotation {
    const record = value as ImageAnnotation;
    if (!record || record.imageHash !== imageHash || record.schemaVersion !== 2
        || !Number.isSafeInteger(record.editVersion) || record.editVersion < 1 || !readPilotGeometry(record)) {
        throw new Error('Invalid saved image annotation');
    }
    return record;
}

function checkedLegacy(value: unknown): LegacyAnnotation {
    const record = value as LegacyAnnotation;
    if (!record || !f1ImageFileName(record.imageName, record.imageRevision)
        || !Number.isSafeInteger(record.editVersion) || record.editVersion < 1 || !readPilotGeometry(record)) {
        throw new Error('Invalid legacy image annotation');
    }
    return record;
}

export const imageAnnotationDocument = (hash: string) => IMAGE_PREFIX + hash;

/** Hash the exact immutable Storage generation, never a client-supplied hash. */
export async function identifyF1Image(bucket: Bucket, imageName: string, imageRevision: string): Promise<F1ImageIdentity> {
    const fileName = f1ImageFileName(imageName, imageRevision);
    if (!fileName) throw new AnnotationConflict('증례 사진 정보를 확인해 주세요.');
    const generation = imageRevision.slice(0, imageRevision.indexOf(':'));
    const path = egdStoragePath('F1', 'images', fileName);
    if (!path) throw new AnnotationConflict('증례 월 정보를 확인해 주세요.');
    const cacheKey = JSON.stringify([bucket.name, path, generation]);
    let pending = digestCache.get(cacheKey);
    if (!pending) {
        pending = (async () => {
            const hash = createHash('sha256');
            for await (const chunk of bucket.file(path, { generation }).createReadStream()) hash.update(chunk);
            return hash.digest('hex');
        })();
        digestCache.set(cacheKey, pending);
        if (digestCache.size > 128) digestCache.delete(digestCache.keys().next().value!);
    }
    try {
        return { imageName, imageRevision, imageHash: await pending };
    } catch (cause) {
        if (digestCache.get(cacheKey) === pending) digestCache.delete(cacheKey);
        throw cause;
    }
}

export async function assertCurrentF1Image(bucket: Bucket, imageName: string, imageRevision: string) {
    const fileName = f1ImageFileName(imageName, imageRevision);
    if (!fileName) throw new AnnotationConflict('증례 사진 정보를 확인해 주세요.');
    const path = egdStoragePath('F1', 'images', fileName);
    if (!path) throw new AnnotationConflict('증례 월 정보를 확인해 주세요.');
    try {
        const [metadata] = await bucket.file(path).getMetadata();
        if (String(metadata.generation) + ':' + fileName === imageRevision) return;
    } catch (cause) {
        if (!missingObject(cause)) throw cause;
    }
    throw new AnnotationConflict('증례 사진이 변경됐습니다. 증례를 다시 열어 확인해 주세요.');
}

async function legacyForCase(db: Firestore, imageName: string): Promise<LegacyCandidate | null> {
    const collection = db.collection(COLLECTION);
    const perCase = await collection.doc(CASE_PREFIX + imageName).get();
    // A deliberate deletion in a case record also suppresses the older pilot.
    if (perCase.exists) return { ref: perCase.ref, record: checkedLegacy(perCase.data()) };
    const pilot = await collection.doc(PILOT).get();
    if (pilot.data()?.imageName !== imageName) return null;
    return { ref: pilot.ref, record: checkedLegacy(pilot.data()) };
}

function converted(candidate: LegacyCandidate, identity: F1ImageIdentity): ImageAnnotation {
    return {
        ...readPilotGeometry(candidate.record)!, ...identity, schemaVersion: 2,
        editVersion: candidate.record.editVersion, migratedFrom: candidate.ref.id,
        ...(candidate.record.zoom === undefined ? {} : { zoom: candidate.record.zoom }),
    };
}

/** Create the content record once. Original documents are never rewritten or removed. */
async function importLegacy(db: Firestore, identity: F1ImageIdentity, candidates: LegacyCandidate[]) {
    const ref = db.collection(COLLECTION).doc(imageAnnotationDocument(identity.imageHash));
    return db.runTransaction(async tx => {
        const existing = await tx.get(ref);
        if (existing.exists) return { record: checkedRecord(existing.data(), identity.imageHash), created: false };
        for (const candidate of candidates) {
            const fresh = await tx.get(candidate.ref);
            if (JSON.stringify(fresh.data()) !== JSON.stringify(candidate.record)) {
                throw new AnnotationConflict('이전 표시가 변경됐습니다. 다시 시도해 주세요.');
            }
            if (candidate.ref.id === PILOT) {
                const perCase = await tx.get(db.collection(COLLECTION).doc(CASE_PREFIX + candidate.record.imageName));
                if (perCase.exists) throw new AnnotationConflict('이 증례의 표시가 변경됐습니다. 다시 열어 주세요.');
            }
        }
        const record = converted(candidates[0], identity);
        tx.create(ref, record);
        return { record, created: true };
    });
}

export async function loadF1Annotation(db: Firestore, bucket: Bucket, imageName: string, imageRevision: string): Promise<LoadedAnnotation> {
    let identity: F1ImageIdentity;
    try {
        identity = await identifyF1Image(bucket, imageName, imageRevision);
    } catch (cause) {
        if (missingObject(cause)) throw new AnnotationConflict('증례 사진이 변경됐습니다. 증례를 다시 열어 주세요.');
        throw cause;
    }
    const snapshot = await db.collection(COLLECTION).doc(imageAnnotationDocument(identity.imageHash)).get();
    if (snapshot.exists) return { identity, record: checkedRecord(snapshot.data(), identity.imageHash) };

    const legacy = await legacyForCase(db, imageName);
    if (legacy) {
        try {
            const original = await identifyF1Image(bucket, legacy.record.imageName, legacy.record.imageRevision);
            if (original.imageHash === identity.imageHash) {
                return { identity, record: (await importLegacy(db, identity, [legacy])).record };
            }
        } catch (cause) {
            if (!missingObject(cause)) throw cause;
        }
    }
    return {
        identity, record: null,
        ...(legacy ? { warning: '이 이름의 이전 표시는 보관되어 있습니다. 원래 사진과 일치하는지 확인되지 않아 현재 사진에 자동으로 연결하지 않았습니다.' } : {}),
    };
}

export async function saveF1Annotation(db: Firestore, bucket: Bucket, imageName: string, imageRevision: string,
    editVersion: number, shapes: F1PilotAnnotation['shapes']) {
    await assertCurrentF1Image(bucket, imageName, imageRevision);
    const { identity } = await loadF1Annotation(db, bucket, imageName, imageRevision);
    await assertCurrentF1Image(bucket, imageName, imageRevision);
    const ref = db.collection(COLLECTION).doc(imageAnnotationDocument(identity.imageHash));
    return db.runTransaction(async tx => {
        const snapshot = await tx.get(ref);
        const record = snapshot.exists ? checkedRecord(snapshot.data(), identity.imageHash) : null;
        if ((record?.editVersion ?? 0) !== editVersion) {
            throw new AnnotationConflict('이 사진의 저장된 표시가 변경됐습니다. 편집을 다시 열어 주세요.');
        }
        const annotation: ImageAnnotation = {
            ...identity, shapes, schemaVersion: 2, editVersion: editVersion + 1,
            ...(record?.migratedFrom ? { migratedFrom: record.migratedFrom } : {}),
            ...(record?.zoom === undefined ? {} : { zoom: record.zoom }),
        };
        tx.set(ref, annotation);
        return annotation;
    });
}

/** Dry-run by default. Ambiguous legacy overlays remain untouched for review. */
export async function migrateF1Annotations(db: Firestore, bucket: Bucket, apply = false) {
    const snapshot = await db.collection(COLLECTION).get();
    const cases = new Set(snapshot.docs.filter(doc => doc.id.startsWith(CASE_PREFIX)).map(doc => doc.id));
    const groups = new Map<string, { identity: F1ImageIdentity; candidates: LegacyCandidate[] }>();
    const report = { legacy: 0, ready: 0, migrated: 0, existing: 0, unavailable: [] as string[], conflicts: [] as string[], invalid: [] as string[] };
    for (const doc of snapshot.docs) {
        if (!doc.id.startsWith(CASE_PREFIX) && doc.id !== PILOT) continue;
        if (doc.id === PILOT && cases.has(CASE_PREFIX + doc.data().imageName)) continue;
        report.legacy++;
        let record: LegacyAnnotation;
        try { record = checkedLegacy(doc.data()); } catch { report.invalid.push(doc.id); continue; }
        try {
            const identity = await identifyF1Image(bucket, record.imageName, record.imageRevision);
            const group = groups.get(identity.imageHash) ?? { identity, candidates: [] };
            group.candidates.push({ ref: doc.ref, record });
            groups.set(identity.imageHash, group);
        } catch (cause) {
            if (!missingObject(cause)) throw cause;
            report.unavailable.push(doc.id);
        }
    }
    for (const { identity, candidates } of groups.values()) {
        const existing = await db.collection(COLLECTION).doc(imageAnnotationDocument(identity.imageHash)).get();
        if (existing.exists) { checkedRecord(existing.data(), identity.imageHash); report.existing++; continue; }
        const variants = new Set(candidates.map(candidate => JSON.stringify(readPilotGeometry(candidate.record))));
        if (variants.size > 1) { report.conflicts.push(...candidates.map(candidate => candidate.ref.id)); continue; }
        report.ready++;
        if (apply && (await importLegacy(db, identity, candidates)).created) report.migrated++;
    }
    return report;
}
