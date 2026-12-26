/**
 * API Route: EMT Job Creation
 * Creates a job in Firestore and returns jobId immediately
 * Actual processing happens asynchronously
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminStorage, getAdminDb } from '@/lib/firebase-admin';
import { createHash, randomUUID } from 'node:crypto';
import { dispatchEmtJob } from '@/lib/emt-job-worker';
import { getEmtQueueMode } from '@/lib/emt-cloud-tasks';
import { newEmtQueueFields } from '@/lib/emt-queue-policy';
import { readTrainingCycle } from '@/lib/training-cycle';
import { administratorRole, readAdministratorDirectory } from '@/lib/auth-server';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { getVerifiedUserProfile } from '@/lib/verified-user-profile';
import { claimPrivateUpload, ensureEmtAnalysisRead, getOwnedUpload, cancelPrivateUpload, UploadAccessError, type UploadRecord } from '@/lib/private-upload';
import { verifyEmtImageSubmission, emtImageJobId, EmtImageCheckUnavailable } from '@/lib/emt-image-check';
import { EMT_IMAGE_RULE_MESSAGE, EMT_IMAGE_RULE_CODE, type EmtImageValidationSummary } from '@/lib/emt-image-policy';
import { getErrorDetails } from '@/lib/error-handler';

// CORS headers for external access
const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// Handle OPTIONS request for CORS preflight
export async function OPTIONS() {
    return new NextResponse(null, {
        status: 200,
        headers: corsHeaders,
    });
}

// Runtime config
export const runtime = 'nodejs';
export const maxDuration = 60; // Reduced timeout - job creation should be fast

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    return withTrainingCycleWrite(async () => {
    console.time('[emt-upload] Job creation');
    console.log('[emt-upload] START', { timestamp: new Date().toISOString() });

    const adminStorage = getAdminStorage();
    const adminDb = getAdminDb();
    const bucket = adminStorage.bucket();
    let claimedUpload: UploadRecord | undefined;
    let issuedUpload: UploadRecord | undefined;
    let pendingUploadId: string | undefined;
    let jobPersisted = false;

    try {
        // Parse JSON body
        let body;
        try {
            body = await request.json();
            console.log('[emt-upload] Request body parsed', {
                hasVideoPath: !!body.videoPath,
                imageCount: body.imageCount,
                hasUserEmail: !!body.userEmail,
                version: body.version || 'EMT'
            });
        } catch (parseError) {
            console.error('[emt-upload] Error parsing request body:', parseError);
            return NextResponse.json(
                { error: 'Invalid request body format' },
                { status: 400, headers: corsHeaders }
            );
        }

        const {
            uploadId,
            videoPath,      // Firebase Storage path for video
            imageCount,     // Image count (images are not stored in Storage)
            userEmail,
            version = 'EMT',  // EMT 버전 (EMT 또는 EMT-L)
            imageValidation,
        } = body;
        if (typeof userEmail !== 'string' || userEmail.toLowerCase() !== access.email.toLowerCase()) {
            return NextResponse.json({ error: 'Upload identity does not match the signed-in user' }, { status: 403, headers: corsHeaders });
        }
        const profile = access.profile ?? await getVerifiedUserProfile(access.email);
        if (!profile?.position || !profile.name || !profile.hospital) {
            return NextResponse.json({ error: 'User profile is incomplete' }, { status: 403, headers: corsHeaders });
        }
        const { position, name, hospital } = profile;
        const isAdminUser = administratorRole(await readAdministratorDirectory(adminDb), access.email) === 'admin';
        if (videoPath) {
            issuedUpload=await getOwnedUpload(adminDb,uploadId,access,'EMT');
            if(typeof videoPath!=='string'||issuedUpload.path!==videoPath)
                return NextResponse.json({error:'Video path does not belong to the signed-in user'},{status:403,headers:corsHeaders});
            pendingUploadId=issuedUpload.id;
        }
        if ((!videoPath&&!isAdminUser)||imageCount===undefined||!userEmail||!position||!name||!hospital) {
            if(pendingUploadId) await cancelPrivateUpload(adminDb,bucket,access,pendingUploadId).catch(()=>undefined);
            return NextResponse.json({error:'Missing required fields'},{status:400,headers:corsHeaders});
        }

        if ((version !== 'EMT' && version !== 'EMT-L') || !Number.isSafeInteger(imageCount) || imageCount < 0 || imageCount > 66) {
            return NextResponse.json({ error: EMT_IMAGE_RULE_MESSAGE, code: EMT_IMAGE_RULE_CODE, analysisPassed: false }, { status: 422, headers: corsHeaders });
        }

        // Validate image count - 버전별 검증 기준 적용, 관리자는 검증 건너뛰기
        const imageMin = version === 'EMT-L' ? 42 : 62;
        const imageMax = version === 'EMT-L' ? 48 : 66;
        if (!isAdminUser && (imageCount < imageMin || imageCount > imageMax)) {
            if(pendingUploadId) await cancelPrivateUpload(adminDb,bucket,access,pendingUploadId).catch(()=>undefined);
            return NextResponse.json(
                { error: `이미지는 ${imageMin}개에서 ${imageMax}개 사이여야 합니다. 현재: ${imageCount}개` },
                { status: 400, headers: corsHeaders }
            );
        }

        let verifiedImages: EmtImageValidationSummary | undefined;
        if (imageCount > 0) {
            try {
                verifiedImages = verifyEmtImageSubmission(imageValidation, { uid: access.uid, version, videoPath: videoPath || '', count: imageCount });
            } catch (error) {
                if (error instanceof EmtImageCheckUnavailable) {
                    return NextResponse.json({ error: '이미지 검사를 실행할 수 없습니다. 잠시 후 다시 시도해주세요.' }, { status: 503, headers: corsHeaders });
                }
                return NextResponse.json({ success: false, analysisPassed: false, code: EMT_IMAGE_RULE_CODE, error: EMT_IMAGE_RULE_MESSAGE }, { status: 422, headers: corsHeaders });
            }
        }

        // Deterministic IDs prevent a lost response or a repeated image receipt from creating two jobs.
        const jobId = verifiedImages ? emtImageJobId(access.uid, verifiedImages.sessionId)
            : issuedUpload ? 'emt-' + createHash('sha256').update(access.uid + ':' + issuedUpload.id).digest('hex')
                : 'emt-' + randomUUID().replace(/-/g, '');
        const jobRef = adminDb.collection('emtJobs').doc(jobId);
        const matchesSubmission = (existing: FirebaseFirestore.DocumentData | undefined) => Boolean(
            existing && String(existing.userEmail || '').trim().toLowerCase() === access.email.trim().toLowerCase() &&
            (!existing.ownerUid || existing.ownerUid === access.uid) &&
            existing.videoPath === (videoPath || '') && existing.version === version &&
            existing.imageCount === imageCount &&
            existing.upload?.id === issuedUpload?.id &&
            existing.imageValidation?.digest === verifiedImages?.digest
        );
        const previous = (await jobRef.get()).data();
        if (previous) {
            if (!matchesSubmission(previous)) {
                return NextResponse.json({ error: '이미지 검사를 다시 진행해주세요.' }, { status: 409, headers: corsHeaders });
            }
            jobPersisted = true;
            await dispatchEmtJob(adminDb, jobId).catch(() => undefined);
            return NextResponse.json({ success: true, jobId }, { headers: corsHeaders });
        }

        // Claim the exact verified object generation only for the new job.
        if (videoPath && issuedUpload) {
            const permittedGeneration = await ensureEmtAnalysisRead(bucket, issuedUpload);
            claimedUpload = await claimPrivateUpload(adminDb, bucket, uploadId, access, 'EMT', jobId, videoPath, permittedGeneration);
        }
        const now = new Date().toISOString();
        const cycleId = claimedUpload?.cycleId || (await readTrainingCycle(adminDb)).cycleId;
        const jobData = {
            videoPath: videoPath || '',
            ...(claimedUpload ? { upload: claimedUpload } : {}),
            imageCount,
            userEmail: access.email,
            ownerUid: access.uid,
            position,
            name,
            hospital,
            isAdmin: isAdminUser,
            version,
            ...(verifiedImages ? { imageValidation: verifiedImages } : {}),
            status: 'pending',
            createdAt: now,
            updatedAt: now,
            ...newEmtQueueFields(cycleId, getEmtQueueMode()),
        };
        try {
            await jobRef.create(jobData);
        } catch (error: unknown) {
            const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
            if (code !== 6 && code !== 'already-exists') throw error;
            if (!matchesSubmission((await jobRef.get()).data())) {
                return NextResponse.json({ error: '이미지 검사를 다시 진행해주세요.' }, { status: 409, headers: corsHeaders });
            }
        }
        jobPersisted = true;

        // The job exists before dispatch; an enqueue failure is reconciled using this durable outbox.
        await dispatchEmtJob(adminDb, jobId).catch(() => undefined);

        console.timeEnd('[emt-upload] Job creation');
        console.log('[emt-upload] END - Job created', {
            jobId,
            timestamp: new Date().toISOString()
        });

        return NextResponse.json({
            success: true,
            jobId,
            message: 'EMT 분석 작업이 생성되었습니다. 상태를 확인해주세요.',
        }, {
            headers: corsHeaders,
        });
    } catch (error) {
        const errorDetails = getErrorDetails(error);
        if(!jobPersisted && pendingUploadId && !claimedUpload) await cancelPrivateUpload(adminDb,bucket,access,pendingUploadId).catch(()=>undefined);
        if(error instanceof UploadAccessError) return NextResponse.json({error:error.message},{status:error.status,headers:corsHeaders});
        console.timeEnd('[emt-upload] Job creation');
        console.error('[emt-upload] UNHANDLED ERROR:', {
            message: errorDetails.message,
            stack: errorDetails.stack?.substring(0, 1000),
            name: errorDetails.name,
            timestamp: new Date().toISOString()
        });

        return NextResponse.json(
            {
                error: errorDetails.message || 'Failed to create analysis job',
                stage: 'job_creation'
            },
            {
                status: 500,
                headers: corsHeaders,
            }
        );
    }
    });
}
