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
import * as os from 'os';
import type { Bucket } from '@google-cloud/storage';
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

const EMT_UPLOADED_VIDEO_PATH_PATTERN = /^Simulator_training\/EMT\/EMT_result\/.+-EMT-\d+\.[a-zA-Z0-9]+$/;

async function deleteUploadedEmtVideoIfSafe(
    bucket: Bucket,
    videoPath: unknown,
    reason: string
): Promise<void> {
    if (typeof videoPath !== 'string' || !EMT_UPLOADED_VIDEO_PATH_PATTERN.test(videoPath)) {
        console.warn('[emt-upload] Skip uploaded EMT video cleanup: unsafe path', { videoPath, reason });
        return;
    }

    try {
        const videoFileRef = bucket.file(videoPath);
        const [exists] = await videoFileRef.exists();
        if (exists) {
            await videoFileRef.delete();
            console.log('[emt-upload] Deleted uploaded EMT video from Firebase Storage', { videoPath, reason });
        } else {
            console.log('[emt-upload] Uploaded EMT video already absent, skipping cleanup', { videoPath, reason });
        }
    } catch (error) {
        const errorDetails = getErrorDetails(error);
        console.error('[emt-upload] Error cleaning up uploaded EMT video:', {
            videoPath,
            reason,
            message: errorDetails.message,
            stack: errorDetails.stack?.substring(0, 500),
        });
    }
}

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    return withTrainingCycleWrite(async () => {
    console.time('[emt-upload] Job creation');
    console.log('[emt-upload] START', { timestamp: new Date().toISOString() });

    const adminStorage = getAdminStorage();
    const adminDb = getAdminDb();
    const bucket = adminStorage.bucket();
    let cleanupVideoPath: string | undefined;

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
            videoPath,      // Firebase Storage path for video
            imageCount,     // Image count (images are not stored in Storage)
            userEmail,
            version = 'EMT',  // EMT 버전 (EMT 또는 EMT-L)
            imageValidation,
        } = body;
        if (typeof userEmail !== 'string' || userEmail.toLowerCase() !== access.email.toLowerCase()) {
            return NextResponse.json({ error: 'Upload identity does not match the signed-in user' }, { status: 403, headers: corsHeaders });
        }
        const profile = await getVerifiedUserProfile(access.email);
        if (!profile?.position || !profile.name || !profile.hospital) {
            return NextResponse.json({ error: 'User profile is incomplete' }, { status: 403, headers: corsHeaders });
        }
        const { position, name, hospital } = profile;
        const isAdminUser = await isAdminEmail(access.email);
        if (videoPath) {
            const expectedPrefix = `Simulator_training/EMT/EMT_result/${position}-${name}-EMT-`;
            if (typeof videoPath !== 'string' || !videoPath.startsWith(expectedPrefix) || !EMT_UPLOADED_VIDEO_PATH_PATTERN.test(videoPath)) {
                return NextResponse.json({ error: 'Video path does not belong to the signed-in user' }, { status: 403, headers: corsHeaders });
            }
            cleanupVideoPath = videoPath;
        }

        // Validate required fields (관리자는 videoPath 없어도 가능)
        if ((!videoPath && !isAdminUser) || imageCount === undefined || !userEmail || !position || !name || !hospital) {
            await deleteUploadedEmtVideoIfSafe(bucket, cleanupVideoPath, 'missing required fields');
            return NextResponse.json(
                { error: 'Missing required fields: videoPath, imageCount, userEmail, position, name, hospital' },
                { status: 400, headers: corsHeaders }
            );
        }

        // Validate that videoPath is a Firebase Storage path (not local path)
        if (videoPath && (videoPath.startsWith('/tmp/') || videoPath.startsWith('/var/') || videoPath.startsWith(os.tmpdir()))) {
            return NextResponse.json(
                { error: 'Invalid videoPath: Must be a Firebase Storage path (bucket object name)' },
                { status: 400, headers: corsHeaders }
            );
        }

        if ((version !== 'EMT' && version !== 'EMT-L') || !Number.isSafeInteger(imageCount) || imageCount < 0 || imageCount > 66) {
            return NextResponse.json({ error: EMT_IMAGE_RULE_MESSAGE, code: EMT_IMAGE_RULE_CODE, analysisPassed: false }, { status: 422, headers: corsHeaders });
        }

        // Validate image count - 버전별 검증 기준 적용, 관리자는 검증 건너뛰기
        const imageMin = version === 'EMT-L' ? 42 : 62;
        const imageMax = version === 'EMT-L' ? 48 : 66;
        if (!isAdminUser && (imageCount < imageMin || imageCount > imageMax)) {
            await deleteUploadedEmtVideoIfSafe(bucket, cleanupVideoPath, 'invalid image count');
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

        // Verify video file exists in Storage (동영상이 있는 경우만)
        if (videoPath) {
            console.time('[emt-upload] Video existence check');
            const videoFileRef = bucket.file(videoPath);
            const [videoExists] = await videoFileRef.exists();
            console.timeEnd('[emt-upload] Video existence check');

            if (!videoExists) {
                return NextResponse.json(
                    { error: `Video file not found in storage: ${videoPath}` },
                    { status: 404, headers: corsHeaders }
                );
            }
        }

        // Create job in Firestore
        console.time('[emt-upload] Firestore job creation');
        const jobId = verifiedImages ? emtImageJobId(access.uid, verifiedImages.sessionId) : `emt-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
        const jobData = {
            videoPath: videoPath || '',  // 관리자는 비어있을 수 있음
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
                if (existing?.userEmail === userEmail && existing?.videoPath === jobData.videoPath
                    && existing?.imageValidation?.digest === verifiedImages.digest) {
                    return NextResponse.json({ success: true, jobId }, { headers: corsHeaders });
                }
                return NextResponse.json({ error: '이미지 검사를 다시 진행해주세요.' }, { status: 409, headers: corsHeaders });
            }
        } else {
            await jobRef.set(jobData);
        }
        console.timeEnd('[emt-upload] Firestore job creation');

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

            if (!result.success || result.analysisPassed !== true) {
                await deleteUploadedEmtVideoIfSafe(
                    bucket,
                    cleanupVideoPath,
                    result.success ? 'analysis completed without pass result' : 'processing returned failure'
                );
            }

            await adminDb.collection('emtJobs').doc(jobId).update(updateData);
            console.log(`[emt-upload] Job ${jobId} completed`, { status: updateData.status });
        }).catch(async (error) => {
            console.error(`[emt-upload] Job ${jobId} processing error:`, error);
            await deleteUploadedEmtVideoIfSafe(bucket, cleanupVideoPath, 'background processing rejected before pass result');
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
        await deleteUploadedEmtVideoIfSafe(bucket, cleanupVideoPath, 'job creation error');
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
                details: errorDetails.stack ? errorDetails.stack.substring(0, 1000) : undefined,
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
