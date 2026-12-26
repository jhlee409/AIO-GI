/**
 * API Route: EMT Job Creation
 * Creates a job in Firestore and returns jobId immediately
 * Actual processing happens asynchronously
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminStorage, getAdminDb } from '@/lib/firebase-admin';
import { processEmtJob } from '@/lib/emt-processor';
import { isAdminEmail } from '@/lib/auth-server';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { getVerifiedUserProfile } from '@/lib/verified-user-profile';
import { claimPrivateUpload, ensureEmtAnalysisRead, getOwnedUpload, cancelPrivateUpload, deleteUploadObject, finishPrivateUpload, UploadAccessError, type UploadRecord } from '@/lib/private-upload';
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
        const isAdminUser = await isAdminEmail(access.email);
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

        // Claim the exact verified object generation for this analysis job.
        const jobId = verifiedImages ? emtImageJobId(access.uid, verifiedImages.sessionId) : `emt-${Date.now()}-${Math.random().toString(36).substring(2,9)}`;
        if (videoPath && issuedUpload) {
            const permittedGeneration = await ensureEmtAnalysisRead(bucket, issuedUpload);
            claimedUpload = await claimPrivateUpload(adminDb,bucket,uploadId,access,'EMT',jobId,videoPath,permittedGeneration);
        }
        const jobData = {
            videoPath: videoPath || '',  // 관리자는 비어있을 수 있음
            ...(claimedUpload ? {upload: claimedUpload} : {}),
            imageCount,
            userEmail,
            position,
            name,
            hospital,
            isAdmin: isAdminUser,  // 관리자 여부 저장
            version: version || 'EMT',  // EMT 버전 저장
            ...(verifiedImages ? { imageValidation: verifiedImages } : {}),
            status: 'pending',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
        };

        const jobRef = adminDb.collection('emtJobs').doc(jobId);
        if (verifiedImages) {
            try {
                await jobRef.create(jobData);
            } catch (error: unknown) {
                const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
                if (code !== 6 && code !== 'already-exists') throw error;
                const existing = (await jobRef.get()).data();
                if (String(existing?.userEmail || '').toLowerCase() === userEmail.toLowerCase() && existing?.videoPath === jobData.videoPath
                    && existing?.imageValidation?.digest === verifiedImages.digest) {
                    return NextResponse.json({ success: true, jobId }, { headers: corsHeaders });
                }
                return NextResponse.json({ error: '이미지 검사를 다시 진행해주세요.' }, { status: 409, headers: corsHeaders });
            }
        } else {
            await jobRef.set(jobData);
        }
        jobPersisted=true;

        // Start processing asynchronously (don't await)
        processEmtJob(jobId, jobData).then(async (result) => {
            const updateData: { status: string; updatedAt: string; completedAt: string; progress?: number; progressMessage?: string; result?: Record<string, unknown>; error?: string } = {
                status: result.success ? 'completed' : 'failed',
                updatedAt: new Date().toISOString(),
                completedAt: new Date().toISOString(),
            };

            // undefined가 아닌 값만 추가
            if (result.success) {
                updateData.progress = 100;
                updateData.progressMessage = '분석 완료!';

                updateData.result = {
                    analysisPassed: result.analysisPassed,
                    analysisMessage: result.analysisMessage,
                    analysisScore: result.analysisScore,
                    videoDuration: result.videoDuration,
                    reportUrl: result.reportUrl,
                    instructors: result.instructors,
                };

                // Retain the actual grading profile/units; never send undefined values to Firestore.
                for (const key of [
                    'imageRulesPassed', 'imagePolicyId',
                    'method', 'meanG', 'stdG', 'detectedFrames', 'totalFrames',
                    'analysisProfileId', 'targetAnalysisHz', 'analysisHz', 'trackingMethod',
                    'rollAbsRateP95', 'rollAbsRateP95MinDegPerSecond', 'trackedLinks', 'totalLinks',
                    'validTrackingFraction', 'quantileMethod', 'includesStillPairs',
                    'pathStepPx', 'turnAngleDegrees', 'turn50Per100Px', 'turn50MaxPer100Px', 'turn50Events', 'exposurePx',
                ] as const) {
                    const value = result[key];
                    if (value !== undefined && value !== null) updateData.result[key] = value;
                }

                // visualizationUrls가 있는 경우에만 추가 (undefined 방지)
                if (result.visualizationUrls !== undefined && result.visualizationUrls !== null && result.visualizationUrls.length > 0) {
                    updateData.result.visualizationUrls = result.visualizationUrls;
                }
            } else {
                updateData.error = result.error;
            }

            if(claimedUpload){
                if(!result.success || result.analysisPassed !== true) await deleteUploadObject(bucket,claimedUpload).catch(()=>undefined);
                await finishPrivateUpload(adminDb,claimedUpload,result.success && result.analysisPassed===true);
            }

            await adminDb.collection('emtJobs').doc(jobId).update(updateData);
            console.log(`[emt-upload] Job ${jobId} completed`, { status: updateData.status });
        }).catch(async (error) => {
            console.error(`[emt-upload] Job ${jobId} processing error:`, error);
            if(claimedUpload){
                await deleteUploadObject(bucket,claimedUpload).catch(()=>undefined);
                await finishPrivateUpload(adminDb,claimedUpload,false).catch(()=>undefined);
            }
            await adminDb.collection('emtJobs').doc(jobId).update({
                status: 'failed',
                progress: 0,
                progressMessage: '오류 발생',
                error: error.message || 'Unknown error',
                updatedAt: new Date().toISOString(),
                completedAt: new Date().toISOString(),
            });
        });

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
