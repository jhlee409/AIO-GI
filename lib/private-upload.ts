import { randomUUID, createHash } from 'node:crypto';
import type { Bucket, FileMetadata } from '@google-cloud/storage';
import type { Firestore } from 'firebase-admin/firestore';
import type { ApiUser } from './api-auth';
import { readTrainingCycle } from './training-cycle.ts';
import { UPLOAD_COLLECTION, validUploadId, safeNamePart, uploadFileSpec, isSubmissionVideoPath, isContentObjectPath, type UploadScope, type ContentMedia } from './private-upload-policy.ts';
import { VIDEO_UPLOAD_PATHS } from './video-upload-utils.ts';
import { isInstitutionHospital } from './automatic-education.ts';
import { requiredUploadReaders, runtimeIdentityProfile, type RuntimeIdentityProfile } from './runtime-identities.ts';

export class UploadAccessError extends Error {
    status: number;
    constructor(message: string, status = 403) { super(message); this.status=status; }
}
export interface SimulatorCompletion {
    mode: 'cloud' | 'local'; requestedAt: string; position: string; name: string; hospital: string; selfOnly: boolean;
}
export interface UploadRecord {
    id: string; ownerUid: string; ownerEmail: string; hospital: string; position: string; name: string;
    scope: UploadScope; media: ContentMedia | null; path: string; contentType: string; size: number;
    cycleId: string; submitBy: number; expiresAt?: Date | null;
    state: 'issued' | 'processing' | 'submitted' | 'cancelled' | 'failed';
    claim?: string; generation?: string; createdAt: number; resultRecipientSelfOnly?: boolean;
    simulatorCompletion?: SimulatorCompletion; simulatorWorkKey?: string | null; simulatorLogPath?: string; simulatorNextAt?: number; simulatorFinalizeAttempts?: number;
}
const emailKey = (value: string) => value.trim().toLowerCase();
const uploadRef = (db: Firestore, id: string) => db.collection(UPLOAD_COLLECTION).doc(id);
export const submittedVideoLink = (id: string) => 'https://amcgi-bulletin.web.app/submitted-video?video=' + encodeURIComponent(id);
export const legacyVideoId = (path: string) => createHash('sha256').update(path).digest('hex');
const noRecord = () => new UploadAccessError('업로드 권한 또는 항목을 확인할 수 없습니다.');
const expiry = 2 * 60 * 60 * 1000;

export async function issuePrivateUpload(db: Firestore, bucket: Bucket, access: ApiUser, input: Record<string, unknown>, origin: string) {
    const spec = uploadFileSpec(input.scope, input.fileName, input.fileSize, input.fileType, input.media);
    if (!spec) throw new UploadAccessError('파일 형식 또는 크기를 확인해주세요.', 400);
    if (spec.scope !== 'content' && (!access.profile?.position || !access.profile.name || !access.profile.hospital)) throw noRecord();
    const id = randomUUID().replace(/-/g,'');
    const now = Date.now();
    const profile = access.profile;
    const position = safeNamePart(profile?.position || 'Admin'), name = safeNamePart(profile?.name || 'Admin');
    // Keep the legacy result folders and timestamp-only suffix shape for analysis and cleanup.
    const suffix = String(now) + BigInt('0x' + id).toString(10).padStart(39,'0');
    const path = spec.scope === 'content' ? 'contents/' + spec.media + '/' + id + '.' + spec.extension
        : VIDEO_UPLOAD_PATHS[spec.scope] + '/' + position + '-' + name + '-' + spec.scope + '-' + suffix + '.' + spec.extension;
    const cycle = await readTrainingCycle(db);
    if (cycle.phase !== 'active' && spec.scope !== 'content') throw new UploadAccessError('교육주기 초기화 중입니다.', 503);
    const record: UploadRecord = { id, ownerUid: access.uid, ownerEmail: emailKey(access.email), hospital: profile?.hospital || '', position, name,
        scope: spec.scope, media: spec.media, path, contentType: spec.contentType, size: spec.size, cycleId: cycle.cycleId,
        state: 'issued', submitBy: now + expiry, createdAt: now,
        expiresAt: new Date(now + 7*86400000) };
    const ref = uploadRef(db,id);
    await ref.create(record);
    try {
        const [uploadUrl] = await bucket.file(path).createResumableUpload({
            origin,
            predefinedAcl: 'private',
            preconditionOpts: { ifGenerationMatch: 0 },
            metadata: { contentType: record.contentType, contentLength: record.size, cacheControl: 'private, no-store',
                metadata: { aioUploadId: id, aioOwnerUid: access.uid, aioOwnerEmail: record.ownerEmail, aioScope: record.scope } },
        });
        return { uploadId: id, uploadUrl, path, fileName: path.split('/').at(-1)!, contentType: record.contentType };
    } catch (error) {
        await ref.delete();
        throw error;
    }
}
function own(record: UploadRecord | undefined, access: ApiUser, scope?: UploadScope): record is UploadRecord {
    return Boolean(record && record.ownerUid === access.uid && record.ownerEmail === emailKey(access.email) && (!scope || scope === record.scope));
}
function validPath(record: UploadRecord) {
    return record.scope === 'content' ? !!record.media && isContentObjectPath(record.path, record.media)
        : isSubmissionVideoPath(record.path) && record.path.startsWith(VIDEO_UPLOAD_PATHS[record.scope] + '/');
}
export function matchesUploadObject(record: UploadRecord, metadata: FileMetadata) {
    return validPath(record) && metadata.name === record.path && Number(metadata.size) === record.size && metadata.contentType === record.contentType &&
        metadata.metadata?.aioUploadId === record.id && metadata.metadata?.aioOwnerUid === record.ownerUid &&
        metadata.metadata?.aioOwnerEmail === record.ownerEmail && metadata.metadata?.aioScope === record.scope &&
        typeof metadata.generation === 'string' && /^\d+$/.test(metadata.generation) &&
        (!record.generation || metadata.generation === record.generation);
}
export async function getOwnedUpload(db: Firestore, id: unknown, access: ApiUser, scope: UploadScope) {
    if (!validUploadId(id)) throw noRecord();
    const record = (await uploadRef(db,id).get()).data() as UploadRecord | undefined;
    if (!own(record,access,scope) || !validPath(record) || !['issued','processing','submitted'].includes(record.state)) throw noRecord();
    return record;
}
/** A local Firebase Admin uploader owns its private object. Give the server
 * read access only to an exact, verified object generation. */
export async function ensureUploadServiceRead(bucket: Bucket, record: UploadRecord, metadata: FileMetadata,profile:RuntimeIdentityProfile=runtimeIdentityProfile()): Promise<string> {
    if (!matchesUploadObject(record, metadata)) throw noRecord();
    const generation = String(metadata.generation);
    const generationNumber = Number(generation);
    if (!Number.isSafeInteger(generationNumber) || generationNumber <= 0) throw noRecord();
    // A preexisting broader ACL must not be treated as a verified private upload.
    if (metadata.acl?.some(acl => ['allUsers', 'allAuthenticatedUsers'].includes(acl.entity || ''))) throw noRecord();
    const readers=requiredUploadReaders(record.scope,profile);
    const hasReader = (meta: FileMetadata,reader:string) => meta.owner?.entity === reader ||
        meta.acl?.some(acl => acl.entity === reader && ['READER', 'OWNER'].includes(acl.role || ''));
    let shared=metadata;
    for(const reader of readers){
        if(hasReader(shared,reader))continue;
        const file = bucket.file(record.path, { generation: generationNumber });
        try {
            await file.acl.add({ entity: reader, role: 'READER', generation: generationNumber });
        } catch (error) {
            // A concurrent idempotent retry may have already added the same entry.
            if (Number((error as { code?: number }).code) !== 409) throw error;
        }
        [shared] = await file.getMetadata({ projection: 'full' });
        if (!matchesUploadObject(record, shared) || shared.generation !== generation ||
            shared.acl?.some(acl => ['allUsers', 'allAuthenticatedUsers'].includes(acl.entity || '')) ||
            !hasReader(shared,reader)) throw new UploadAccessError('비공개 파일의 서버 읽기 권한을 확인하지 못했습니다.', 503);
    }
    if(!readers.every(reader=>hasReader(shared,reader)))throw new UploadAccessError('비공개 파일의 서버 읽기 권한을 확인하지 못했습니다.',503);
    return generation;
}

export async function ensureEmtAnalysisRead(bucket: Bucket, record: UploadRecord): Promise<string> {
    if (record.scope !== 'EMT' || !validPath(record) || !['issued', 'processing', 'submitted'].includes(record.state))
        throw noRecord();
    const [metadata] = await bucket.file(record.path).getMetadata({ projection: 'full' });
    return ensureUploadServiceRead(bucket, record, metadata);
}

export async function claimPrivateUpload(db: Firestore, bucket: Bucket, id: unknown, access: ApiUser, scope: UploadScope, claim: string, expectedPath?: string, expectedGeneration?: string, simulatorCompletion?: SimulatorCompletion) {
    const record = await getOwnedUpload(db,id,access,scope);
    if (expectedPath !== undefined && record.path !== expectedPath) throw noRecord();
    const cycle = await readTrainingCycle(db);
    if (record.scope !== 'content' && record.cycleId !== cycle.cycleId) throw noRecord();
    if (record.state === 'issued' && record.submitBy < Date.now()) throw new UploadAccessError('업로드 시간이 지났습니다. 다시 선택해주세요.', 409);
    const file = bucket.file(record.path);
    let metadata: FileMetadata;
    try { [metadata] = await file.getMetadata({ projection: 'full' }); } catch (error) {
        if (Number((error as {code?:number}).code) === 404) throw new UploadAccessError('업로드를 완료하지 못했습니다.', 409);
        throw error;
    }
    if (!matchesUploadObject(record,metadata) || (expectedGeneration && metadata.generation !== expectedGeneration)) throw noRecord();
    await ensureUploadServiceRead(bucket, record, metadata);
    const ref = uploadRef(db,record.id);
    return db.runTransaction(async tx => {
        const current = (await tx.get(ref)).data() as UploadRecord | undefined;
        if (!own(current,access,scope) || current.path !== record.path || !matchesUploadObject(current,metadata)) throw noRecord();
        const completion = simulatorCompletion && ['MT','SHT','LHT'].includes(scope) && !current.simulatorCompletion
            ? { simulatorCompletion, simulatorWorkKey: simulatorCompletion.mode+':'+current.cycleId, simulatorNextAt:Date.now(), resultRecipientSelfOnly: simulatorCompletion.selfOnly } : {};
        if (current.state === 'issued' && current.submitBy >= Date.now()) {
            const updated: UploadRecord = { ...current, state: 'processing', claim, generation: String(metadata.generation), expiresAt: null, ...completion };
            tx.update(ref,{state:updated.state,claim,generation:updated.generation,expiresAt:null,...completion});
            return updated;
        }
        if (current.state === 'processing' && current.claim === claim && current.generation === metadata.generation) {
            if (Object.keys(completion).length) tx.update(ref,completion);
            return {...current,...completion};
        }
        if (current.state === 'submitted' && current.claim === claim && current.generation === metadata.generation) return current;
        throw new UploadAccessError('이미 처리되었거나 취소된 업로드입니다.',409);
    });
}
export async function finishPrivateUpload(db: Firestore, record: UploadRecord, success: boolean, resultRecipientSelfOnly = false) {
    const ref=uploadRef(db,record.id);
    await db.runTransaction(async tx=>{
        const current=(await tx.get(ref)).data() as UploadRecord | undefined;
        if (current?.state==='processing' && current.claim===record.claim && current.generation===record.generation)
            tx.update(ref,{state:success?'submitted':'failed',expiresAt:success?null:new Date(Date.now()+7*86400000),...(success && resultRecipientSelfOnly?{resultRecipientSelfOnly:true}:{})});
    });
}
export async function deleteUploadObject(bucket: Bucket, record: UploadRecord) {
    const file=bucket.file(record.path);
    try {
        const [metadata]=await file.getMetadata();
        if (!matchesUploadObject(record,metadata)) throw noRecord();
        await file.delete({ifGenerationMatch:metadata.generation});
    } catch(error) { if(Number((error as {code?:number}).code)!==404) throw error; }
}
/** User cancellation cannot destroy a submitted or actively analyzed video. */
export async function cancelPrivateUpload(db: Firestore,bucket: Bucket,access: ApiUser,id: unknown) {
    if(!validUploadId(id)) throw noRecord();
    const ref=uploadRef(db,id);
    const record=await db.runTransaction(async tx=>{
        const prior=(await tx.get(ref)).data() as UploadRecord | undefined;
        if(!own(prior,access)||!validPath(prior)) throw noRecord();
        if(prior.state==='issued') tx.update(ref,{state:'cancelled',expiresAt:new Date(Date.now()+7*86400000)});
        else if(prior.state!=='cancelled') throw new UploadAccessError('처리 중이거나 제출된 영상은 삭제할 수 없습니다.',409);
        return prior;
    });
    await deleteUploadObject(bucket,record);
}
export function canViewSubmittedVideo(access: ApiUser, isAdmin: boolean, record: Pick<UploadRecord,'ownerUid'|'ownerEmail'|'hospital'>) {
    return isAdmin || (!!record.ownerEmail && record.ownerEmail===emailKey(access.email) &&
        (!record.ownerUid || record.ownerUid===access.uid)) ||
        Boolean(access.profile?.isInstructor && access.profile.hospital && record.hospital && isInstitutionHospital(access.profile.hospital,record.hospital));
}
export async function privateVideoReadUrl(bucket: Bucket, record: UploadRecord) {
    if(record.state!=='submitted' || record.scope==='content') throw noRecord();
    const file=bucket.file(record.path);
    const [metadata]=await file.getMetadata();
    if(!matchesUploadObject(record,metadata)) throw noRecord();
    const [url]=await bucket.file(record.path,{generation:Number(record.generation)}).getSignedUrl({version:'v4',action:'read',expires:Date.now()+30*60000,queryParams:{generation:String(record.generation)}});
    return url;
}
