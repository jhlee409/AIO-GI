import { withCycleWriteLease } from './training-cycle.ts';
/**
 * EMT Analysis Processor
 * Background job processor for EMT video analysis
 * This will be moved to a Cloud Function later
 */

import { getAdminStorage, getAdminDb } from '@/lib/firebase-admin';
import {
    analyzeVideoWithPython,
    analyzeVideoWithPythonEMTL,
    createEvaluationReport,
    VideoAnalysisResult
} from '@/lib/emt-analysis';
import { findAllInstructorsByHospital } from '@/lib/instructor-utils';
import { isAdminEmail } from '@/lib/auth-server';
import type { Bucket } from '@google-cloud/storage';
import { EMT_IMAGE_POLICY_ID, EMT_IMAGE_RULE_MESSAGE, type EmtImageValidationSummary } from '@/lib/emt-image-policy';
import { getErrorDetails } from '@/lib/error-handler';

export interface EmtJobData {
    videoPath: string;
    imageCount: number;
    imageValidation?: EmtImageValidationSummary;
    userEmail: string;
    position: string;
    name: string;
    hospital: string;
    isAdmin?: boolean;  // 관리자 여부
    version?: string;   // EMT 버전 (EMT 또는 EMT-L)
}

export interface VisualizationFrame {
    frame: number;
    time: number;
    url: string;
    hasMarker: boolean;
}

export interface EmtJobResult extends Partial<Omit<VideoAnalysisResult, 'passed' | 'score' | 'message' | 'duration'>> {
    success: boolean;
    analysisPassed?: boolean;
    imageRulesPassed?: boolean;
    imagePolicyId?: string;
    analysisMessage?: string;
    analysisScore?: number;
    meanG?: number;
    stdG?: number;
    videoDuration?: number;
    detectedFrames?: number;
    totalFrames?: number;
    visualizationUrls?: VisualizationFrame[];
    reportUrl?: string;
    instructors?: Array<{ email: string; name: string }>;
    error?: string;
}

/**
 * Process EMT analysis job
 * This function performs the actual analysis work
 */
const EMT_RESULT_STORAGE_FOLDER = 'Simulator_training/EMT/EMT_result/';

/** 직위-이름-EMT-{숫자타임스탬프}.{확장자} 형태의 합격 동영상만 매칭 (평가서 txt 등 제외) */
const EMT_PASS_VIDEO_SUFFIX = /^\d+\.[a-zA-Z0-9]+$/;
const EMT_UPLOADED_VIDEO_PATH_PATTERN = /^Simulator_training\/EMT\/EMT_result\/.+-EMT-\d+\.[a-zA-Z0-9]+$/;

/**
 * 동일 사용자의 이전 EMT/EMT-L 합격 동영상(Storage 객체)을 삭제하고 현재 제출분만 남깁니다.
 */
async function deletePreviousEmtPassVideosForUser(
    bucket: Bucket,
    jobId: string,
    position: string,
    name: string,
    keepPath: string
): Promise<void> {
    const prefix = `${EMT_RESULT_STORAGE_FOLDER}${position}-${name}-EMT-`;
    if (!keepPath.startsWith(prefix)) {
        console.warn(`[emt-processor:${jobId}] Skip EMT pass video cleanup: path mismatch`, { keepPath, prefix });
        return;
    }
    try {
        const [files] = await bucket.getFiles({ prefix });
        for (const file of files) {
            if (file.name === keepPath) continue;
            const suffix = file.name.slice(prefix.length);
            if (!EMT_PASS_VIDEO_SUFFIX.test(suffix)) continue;
            await file.delete();
            console.log(`[emt-processor:${jobId}] Deleted previous EMT pass video: ${file.name}`);
        }
    } catch (error) {
        const errorDetails = getErrorDetails(error);
        console.error(`[emt-processor:${jobId}] Error deleting previous EMT pass videos:`, {
            message: errorDetails.message,
            stack: errorDetails.stack?.substring(0, 500),
        });
    }
}

async function deleteUploadedEmtVideoIfSafe(
    bucket: Bucket,
    jobId: string,
    videoPath: string,
    reason: string
): Promise<void> {
    if (!videoPath || !EMT_UPLOADED_VIDEO_PATH_PATTERN.test(videoPath)) {
        console.warn(`[emt-processor:${jobId}] Skip uploaded EMT video cleanup: unsafe path`, { videoPath, reason });
        return;
    }

    try {
        const videoFileRef = bucket.file(videoPath);
        const [exists] = await videoFileRef.exists();
        if (exists) {
            await videoFileRef.delete();
            console.log(`[emt-processor:${jobId}] Deleted uploaded EMT video from Firebase Storage`, { videoPath, reason });
        } else {
            console.log(`[emt-processor:${jobId}] Uploaded EMT video already absent, skipping cleanup`, { videoPath, reason });
        }
    } catch (error) {
        const errorDetails = getErrorDetails(error);
        console.error(`[emt-processor:${jobId}] Error cleaning up uploaded EMT video:`, {
            videoPath,
            reason,
            message: errorDetails.message,
            stack: errorDetails.stack?.substring(0, 500),
        });
    }
}

// Helper function to update job progress
async function updateJobProgress(jobId: string, progress: number, message?: string) {
    try {
        const adminDb = getAdminDb();
        const updateData: { progress: number; updatedAt: Date; progressMessage?: string } = {
            progress,
            updatedAt: new Date(),
        };
        if (message) {
            updateData.progressMessage = message;
        }
        await adminDb.collection('emtJobs').doc(jobId).update(updateData);
    } catch (error) {
        console.error(`[emt-processor:${jobId}] Error updating progress:`, error);
    }
}

export async function processEmtJob(jobId: string, jobData: EmtJobData): Promise<EmtJobResult> {
    return withCycleWriteLease(getAdminDb(), () => processEmtJobWithinCycle(jobId, jobData));
}

async function processEmtJobWithinCycle(jobId: string, jobData: EmtJobData): Promise<EmtJobResult> {
    console.time(`[emt-processor:${jobId}] Total processing time`);

    const adminStorage = getAdminStorage();
    const adminDb = getAdminDb();
    const bucket = adminStorage.bucket();

    const { videoPath, imageCount, userEmail, position, name, hospital, isAdmin: isUserAdmin = false, version = 'EMT' } = jobData;

    // jhlee409@gmail.com: 교육자 대신 본인에게만 합격 성공 메일 전송
    const isJhlee409 = userEmail.toLowerCase() === 'jhlee409@gmail.com';

    // 관리자 확인 (서버 측에서도 확인)
    const isAdminUser = await isAdminEmail(userEmail) || isUserAdmin;
    let analysisPassed = false;

    try {
        // Update status to processing
        await adminDb.collection('emtJobs').doc(jobId).update({
            status: 'processing',
            updatedAt: new Date(),
        });

        // 동영상이 없는 경우 오류 처리 (모든 사용자 동일하게 적용)
        if (!videoPath) {
            await updateJobProgress(jobId, 100, '오류: 동영상이 없습니다');
            return {
                success: false,
                error: '동영상 파일이 필요합니다.',
            };
        }

        if (imageCount > 0 && (jobData.imageValidation?.policyId !== EMT_IMAGE_POLICY_ID
            || jobData.imageValidation.count !== imageCount)) {
            return { success: true, analysisPassed: false, imageRulesPassed: false,
                imagePolicyId: EMT_IMAGE_POLICY_ID, analysisMessage: EMT_IMAGE_RULE_MESSAGE,
                analysisScore: 0, videoDuration: 0, reportUrl: '', instructors: [] };
        }

        // 1. Analyze video using Python Cloud Run service
        await updateJobProgress(jobId, 40, '동영상 분석 시작 중...');
        console.time(`[emt-processor:${jobId}] Python analysis`);
        console.log(`[emt-processor:${jobId}] Starting Python analysis`, {
            videoPath,
            imageCount,
            version,
            isAdmin: isAdminUser,
            timestamp: new Date().toISOString()
        });

        let analysisResult: VideoAnalysisResult;

        try {
            await updateJobProgress(jobId, 45, '동영상 분석 중...');

            if (version === 'EMT-L') {
                // EMT-L: whole-view tracking and distance-normalized 50-degree turns.
                console.log(`[emt-processor:${jobId}] Calling EMT-L analyzeVideoWithPythonEMTL`);
                analysisResult = await analyzeVideoWithPythonEMTL(videoPath, false);
            } else {
                // EMT: fixed whole-view image-roll P95, independent from archived SVM CSVs.
                console.log(`[emt-processor:${jobId}] Calling analyzeVideoWithPython (EMT)`);
                analysisResult = await analyzeVideoWithPython(
                    '',
                    '',
                    videoPath,
                    undefined,
                    false,
                    'EMT'
                );
            }

            await updateJobProgress(jobId, 70, '동영상 분석 완료, 결과 처리 중...');

            // 동영상 길이 검증 정보 상세 로깅
            if (analysisResult.duration !== undefined) {
                const minutes = Math.floor(analysisResult.duration / 60);
                const seconds = Math.floor(analysisResult.duration % 60);
                const videoMin = version === 'EMT-L' ? 190 : 300;
                const videoMax = version === 'EMT-L' ? 210 : 330;
                const rangeText = version === 'EMT-L' ? '3분10초-3분30초' : '5분-5분30초';
                const isValid = analysisResult.duration >= videoMin && analysisResult.duration <= videoMax;

                console.log(`[emt-processor:${jobId}] === Video Duration Validation ===`);
                console.log(`[emt-processor:${jobId}]   Version: ${version}`);
                console.log(`[emt-processor:${jobId}]   Duration: ${analysisResult.duration.toFixed(2)}s (${minutes}분 ${seconds}초)`);
                console.log(`[emt-processor:${jobId}]   Expected range: ${videoMin}-${videoMax}s (${rangeText})`);
                console.log(`[emt-processor:${jobId}]   Validation: ${isValid ? 'PASSED' : 'FAILED'}`);
                console.log(`[emt-processor:${jobId}]   Is Admin: ${isAdminUser}`);
                console.log(`[emt-processor:${jobId}] ====================================`);
            }

            console.log(`[emt-processor:${jobId}] Python analysis completed`, {
                passed: analysisResult.passed,
                score: analysisResult.score,
                duration: analysisResult.duration,
                version,
                isAdmin: isAdminUser,
            });
        } catch (error) {
            const errorDetails = getErrorDetails(error);
            console.timeEnd(`[emt-processor:${jobId}] Python analysis`);
            console.error(`[emt-processor:${jobId}] Python analysis error:`, {
                message: errorDetails.message,
                version,
                stack: errorDetails.stack?.substring(0, 500),
            });

            // 동영상 길이 검증 오류인 경우 버전 정보 확인
            if (errorDetails.message && errorDetails.message.includes('동영상의 길이가')) {
                console.error(`[emt-processor:${jobId}] Duration validation error - version=${version}, error message: ${errorDetails.message}`);

                // 버전 정보가 제대로 전달되지 않은 경우 오류 메시지에 버전 정보 추가
                if (!errorDetails.message.includes(version)) {
                    const videoMin = version === 'EMT-L' ? 190 : 300;
                    const videoMax = version === 'EMT-L' ? 210 : 330;
                    const rangeText = version === 'EMT-L' ? '3분10초에서 3분30초' : '5분에서 5분30초';
                    console.warn(`[emt-processor:${jobId}] Version mismatch detected! Expected version=${version}, but Python server may have used different version. Expected range: ${rangeText} (${videoMin}-${videoMax}s)`);
                }
            }

            // 모든 사용자에 대해 동일하게 오류 처리 (관리자 모드 특별 처리 제거)
            throw error;
        }
        console.timeEnd(`[emt-processor:${jobId}] Python analysis`);

        // 모든 사용자에 대해 실제 분석 결과(사진 수, 동영상 길이, 판별 점수)를 기준으로 합격 여부 판정
        // 로그인한 사람과 무관하게 점수만 보고 판정
        analysisPassed = analysisResult.passed;
        const analysisMessage = analysisResult.message;

        // 관리자 모드의 강제 통과 처리 제거 - 모든 사용자는 실제 점수 기준으로 판정

        // Actual image pixels were verified and certified before this job was created.
        const imageMin = version === 'EMT-L' ? 42 : 62;
        const imageMax = version === 'EMT-L' ? 48 : 66;
        console.log(`[emt-processor:${jobId}] Image count validated`, {
            imageCount,
            version,
            min: imageMin,
            max: imageMax,
            isValid: imageCount >= imageMin && imageCount <= imageMax,
            isAdmin: isAdminUser
        });

        // 2. Create evaluation report (txt file) for passing cases only
        // EMT-L 불합격 시 리포트 생성하지 않음
        // 모든 사용자는 실제 분석 결과 기준으로만 리포트 생성
        await updateJobProgress(jobId, 75, '평가서 생성 중...');
        console.time(`[emt-processor:${jobId}] Report generation`);
        console.log(`[emt-processor:${jobId}] Creating evaluation report`, { analysisPassed, version });
        let reportUrl = '';
        if (analysisPassed) {
            try {
                await deletePreviousEmtPassVideosForUser(bucket, jobId, position, name, videoPath);

                // jhlee409: 동영상 업로드 안 함 → URL 표시하지 않음, 이후 동영상 삭제
                const videoFileRef = bucket.file(videoPath);
                let videoUrl = 'N/A';
                if (!isJhlee409) {
                    try {
                        const [url] = await videoFileRef.getSignedUrl({
                            action: 'read',
                            expires: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
                        });
                        videoUrl = url;
                    } catch (error) {
                        console.error(`[emt-processor:${jobId}] Error generating signed URL for video:`, error);
                    }
                }

                // Current profiles supply their own units/criterion instead of archived SVM labels.
                const isRollProfile = analysisResult.analysisProfileId === 'emt-roll-p95-60hz-v1';
                const analysisLogText = version === 'EMT-L' || isRollProfile ? analysisResult.message : undefined;
                const reportContent = createEvaluationReport(
                    position,
                    name,
                    hospital,
                    userEmail,
                    analysisResult.duration,
                    imageCount,
                    'Pass',
                    analysisResult.score,
                    analysisResult.meanG,
                    analysisResult.stdG,
                    isJhlee409 ? '(업로드하지 않음)' : (videoUrl || 'N/A'),
                    [],
                    analysisResult.failureReason,
                    isRollProfile ? undefined : analysisResult.detectedFrames,
                    isRollProfile ? undefined : analysisResult.totalFrames,
                    analysisLogText
                );

                const utf8BOM = Buffer.from([0xEF, 0xBB, 0xBF]);
                const reportBuffer = Buffer.concat([utf8BOM, Buffer.from(reportContent, 'utf-8')]);

                const resultSuffix = version === 'EMT-L' ? 'EMT-L_result' : 'EMT_result';
                const reportFileName = `Simulator_training/EMT/EMT_result/${position}-${name}-${resultSuffix}.txt`;
                const reportFileRef = bucket.file(reportFileName);
                await reportFileRef.save(reportBuffer, {
                    metadata: {
                        contentType: 'text/plain; charset=utf-8',
                    },
                });

                // Get report download URL (7-day limit matches V4 signing max; never downgrade ACL via makePublic).
                try {
                    const [reportUrlResult] = await reportFileRef.getSignedUrl({
                        action: 'read',
                        expires: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
                    });
                    reportUrl = reportUrlResult;
                } catch (signError) {
                    console.error(`[emt-processor:${jobId}] Failed to sign evaluation report URL (kept private):`, signError);
                }
                console.log(`[emt-processor:${jobId}] Evaluation report created successfully`, { hasReportUrl: Boolean(reportUrl) });
            } catch (error) {
                const errorDetails = getErrorDetails(error);
                console.error(`[emt-processor:${jobId}] Error creating report file:`, {
                    message: errorDetails.message,
                    stack: errorDetails.stack?.substring(0, 500)
                });
                // Continue even if report file creation fails
            }
        }
        console.timeEnd(`[emt-processor:${jobId}] Report generation`);

        // 3. Find all instructors for the hospital
        await updateJobProgress(jobId, 85, '교육자 정보 조회 중...');
        console.time(`[emt-processor:${jobId}] Instructor lookup`);
        console.log(`[emt-processor:${jobId}] Finding instructors`, { hospital });
        const instructors = await findAllInstructorsByHospital(hospital);
        console.timeEnd(`[emt-processor:${jobId}] Instructor lookup`);

        // 3.5. EMT/EMT-L 불합격 시 Firebase에서 동영상 삭제
        if (!analysisPassed && videoPath) {
            await updateJobProgress(jobId, 88, '불합격 동영상 삭제 중...');
            console.log(`[emt-processor:${jobId}] ${version} failed: Deleting video from Firebase Storage`, { videoPath });
            await deleteUploadedEmtVideoIfSafe(bucket, jobId, videoPath, 'analysis failed');
        }

        // 3.6. jhlee409@gmail.com: 동영상 업로드 안 함 → 분석 후 Storage에서 동영상 삭제
        if (isJhlee409 && videoPath) {
            await updateJobProgress(jobId, 87, '동영상 삭제 중...');
            await deleteUploadedEmtVideoIfSafe(bucket, jobId, videoPath, 'jhlee409 special handling');
        }

        // 4. Create log file only if analysis passed
        await updateJobProgress(jobId, 90, '로그 파일 생성 중...');
        console.time(`[emt-processor:${jobId}] Log file creation`);
        console.log(`[emt-processor:${jobId}] Creating log file`, { analysisPassed, version });
        if (analysisPassed) {
            try {
                const logFileName = `${position}-${name}-EMT`;
                const metricLog = analysisResult.rollAbsRateP95 !== undefined
                    ? `Analysis Profile: ${analysisResult.analysisProfileId}
Roll absolute rate P95: ${analysisResult.rollAbsRateP95} degrees/second
Minimum P95: ${analysisResult.rollAbsRateP95MinDegPerSecond} degrees/second
Analysis Hz: ${analysisResult.analysisHz}
Tracked pairs: ${analysisResult.trackedLinks}/${analysisResult.totalLinks}`
                    : analysisResult.turn50Per100Px !== undefined
                    ? `Analysis Profile: ${analysisResult.analysisProfileId}
Turn 50 frequency: ${analysisResult.turn50Per100Px} turns/100px
Maximum turn 50 frequency: ${analysisResult.turn50MaxPer100Px} turns/100px
Analysis Hz: ${analysisResult.analysisHz}
Turn 50 events: ${analysisResult.turn50Events ?? 'N/A'}
Exposure: ${analysisResult.exposurePx ?? 'N/A'} px`
                    : `Mean G: ${analysisResult.meanG}
Std G: ${analysisResult.stdG}`;
                const logContent = `Position: ${position}
Name: ${name}
Hospital: ${hospital}
Email: ${userEmail}
Category: Basic course
Action: EMT Video Upload
Version: ${version}
Result: Pass
Score: ${analysisResult.score}
${metricLog}
Video Duration: ${analysisResult.duration} seconds
Image Count: ${imageCount}
Report URL: ${reportUrl || 'N/A'}
Timestamp: ${new Date().toISOString()}
Date: ${new Date().toLocaleString('ko-KR')}`;

                const utf8BOM = Buffer.from([0xEF, 0xBB, 0xBF]);
                const logBuffer = Buffer.concat([utf8BOM, Buffer.from(logContent, 'utf-8')]);

                const logFile = bucket.file(`log/${logFileName}`);
                await logFile.save(logBuffer, {
                    metadata: {
                        contentType: 'text/plain; charset=utf-8',
                    },
                });
            } catch (error) {
                console.error(`[emt-processor:${jobId}] Error creating log file:`, error);
                throw new Error('합격 완료 로그 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
            }
        }
        console.timeEnd(`[emt-processor:${jobId}] Log file creation`);

        await updateJobProgress(jobId, 95, '최종 처리 중...');
        console.timeEnd(`[emt-processor:${jobId}] Total processing time`);

        // jhlee409@gmail.com: 교육자 목록 대신 본인 한 명만 수신자로 반환.
        const instructorsToReturn = isJhlee409
            ? [{ email: 'jhlee409@gmail.com', name: name || 'jhlee409' }]
            : instructors;

        const analysisDetails: Partial<VideoAnalysisResult> = {};
        for (const key of [
            'method', 'meanG', 'stdG', 'analysisProfileId', 'targetAnalysisHz', 'analysisHz',
            'trackingMethod', 'rollAbsRateP95', 'rollAbsRateP95MinDegPerSecond',
            'trackedLinks', 'totalLinks', 'validTrackingFraction', 'quantileMethod', 'includesStillPairs',
            'pathStepPx', 'turnAngleDegrees', 'turn50Per100Px', 'turn50MaxPer100Px', 'turn50Events', 'exposurePx',
        ] as const) {
            const value = analysisResult[key];
            if (value !== undefined && value !== null) Object.assign(analysisDetails, { [key]: value });
        }
        return {
            ...analysisDetails,
            success: true,
            ...(imageCount > 0 ? { imageRulesPassed: true, imagePolicyId: EMT_IMAGE_POLICY_ID } : {}),
            analysisPassed,
            analysisMessage,
            analysisScore: analysisResult?.score || 0,
            videoDuration: analysisResult?.duration || 0,
            detectedFrames: analysisResult?.detectedFrames,
            totalFrames: analysisResult?.totalFrames,
            visualizationUrls: analysisResult?.visualizationUrls,
            reportUrl,
            instructors: instructorsToReturn,
        };
    } catch (error) {
        const errorDetails = getErrorDetails(error);
        console.timeEnd(`[emt-processor:${jobId}] Total processing time`);
        console.error(`[emt-processor:${jobId}] Processing error:`, {
            message: errorDetails.message,
            stack: errorDetails.stack?.substring(0, 1000),
        });

        if (!analysisPassed && videoPath) {
            await updateJobProgress(jobId, 88, '오류로 업로드된 동영상 삭제 중...');
            await deleteUploadedEmtVideoIfSafe(bucket, jobId, videoPath, 'processing error before pass result');
        }

        return {
            success: false,
            error: errorDetails.message || 'EMT 분석 처리 중 오류가 발생했습니다.',
        };
    }
}

