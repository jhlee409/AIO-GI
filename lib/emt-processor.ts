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
import { findSimulatorResultRecipients } from '@/lib/instructor-utils';
import { isAdminEmail } from '@/lib/auth-server';
import type { Bucket } from '@google-cloud/storage';
import { EMT_IMAGE_POLICY_ID, EMT_IMAGE_RULE_MESSAGE, type EmtImageValidationSummary } from '@/lib/emt-image-policy';
import { getErrorDetails } from '@/lib/error-handler';
import { writeOwnedLearningLog } from '@/lib/owned-learning-log';
import { emtReportLink } from '@/lib/emt-report-access';
import { deleteUploadObject, submittedVideoLink, type UploadRecord } from '@/lib/private-upload';

export interface EmtJobData {
    videoPath: string;
    upload?: UploadRecord;
    imageCount: number;
    imageValidation?: EmtImageValidationSummary;
    userEmail: string;
    ownerUid?: string;
    position: string;
    name: string;
    hospital: string;
    isAdmin?: boolean;  // 관리자 여부
    version?: string;   // EMT 버전 (EMT 또는 EMT-L)
    createdAt?: string;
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
    retryable?: boolean;
    resultRecipientSelfOnly?: boolean;
}

export interface EmtJobExecution {
    checkpoint?: VideoAnalysisResult;
    saveAnalysis(result: VideoAnalysisResult): Promise<void>;
    progress(progress: number, message?: string): Promise<void>;
    assertCurrent(): Promise<void>;
}

/**
 * Process EMT analysis job
 * This function performs the actual analysis work
 */
/** Remove only the proven owner's earlier successful, verified uploaded videos. */
async function deletePreviousEmtPassVideosForUser(bucket: Bucket, jobId: string, upload?: UploadRecord) {
    if(!upload) return;
    try {
        const db=getAdminDb();
        const snapshot=await db.collection('admin_jobs/private_uploads/upload_intents').where('ownerUid','==',upload.ownerUid).get();
        for(const doc of snapshot.docs){
            const prior=doc.data() as UploadRecord;
            if(prior.id===upload.id || prior.scope!=='EMT' || prior.state!=='submitted' ||
                prior.ownerEmail!==upload.ownerEmail || prior.createdAt>=upload.createdAt) continue;
            await deleteUploadObject(bucket,prior).catch(()=>undefined);
        }
    }catch{ console.warn('[emt-processor] Cannot clean earlier passing videos',jobId); }
}

async function deleteUploadedEmtVideoIfSafe(bucket:Bucket,jobId:string,upload?:UploadRecord){
    if(!upload)return;
    try{await deleteUploadObject(bucket,upload);}catch{console.warn('[emt-processor] Cannot clean verified upload',jobId);}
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

/** Terminal cleanup executes only after a queued job has saved its result checkpoint. */
export async function cleanupEmtJobVideos(bucket: Bucket, jobId: string, job: EmtJobData, result: EmtJobResult) {
    const passed = result.success && result.analysisPassed === true;
    if (passed) await deletePreviousEmtPassVideosForUser(bucket, jobId, job.upload);
    if (!passed || job.userEmail.toLowerCase() === 'jhlee409@gmail.com') {
        await deleteUploadedEmtVideoIfSafe(bucket, jobId, job.upload);
    }
}

export async function processEmtJob(jobId: string, jobData: EmtJobData, execution?: EmtJobExecution): Promise<EmtJobResult> {
    // The durable worker owns a cycle-wide lease that also covers finalization.
    if (execution) return processEmtJobWithinCycle(jobId, jobData, execution);
    return withCycleWriteLease(getAdminDb(), () => processEmtJobWithinCycle(jobId, jobData));
}

async function processEmtJobWithinCycle(jobId: string, jobData: EmtJobData, execution?: EmtJobExecution): Promise<EmtJobResult> {
    console.time(`[emt-processor:${jobId}] Total processing time`);

    const adminStorage = getAdminStorage();
    const adminDb = getAdminDb();
    const bucket = adminStorage.bucket();

    const { videoPath, imageCount, userEmail, position, name, hospital, isAdmin: isUserAdmin = false, version = 'EMT' } = jobData;

    // 기존 계정의 영상 삭제 동작만 유지한다.
    const isJhlee409 = userEmail.toLowerCase() === 'jhlee409@gmail.com';

    // 관리자 확인 (서버 측에서도 확인)
    const isAdminUser = await isAdminEmail(userEmail) || isUserAdmin;
    let analysisPassed = false;
    let analysisCompleted = false;
    const progress = (value: number, message?: string) => execution
        ? execution.progress(value, message) : updateJobProgress(jobId, value, message);

    try {
        if (!execution) {
            await adminDb.collection('emtJobs').doc(jobId).update({
                status: 'processing',
                updatedAt: new Date(),
            });
        }

        // 동영상이 없는 경우 오류 처리 (모든 사용자 동일하게 적용)
        if (!videoPath) {
            await progress(100, '오류: 동영상이 없습니다');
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
        await progress(40, '동영상 분석 시작 중...');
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
            await progress(45, '동영상 분석 중...');

            if (execution?.checkpoint) {
                analysisResult = execution.checkpoint;
            } else if (version === 'EMT-L') {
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

            analysisCompleted = true;
            if (execution && !execution.checkpoint) {
                await execution.saveAnalysis(analysisResult);
            }
            await progress(70, '동영상 분석 완료, 결과 처리 중...');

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
        await progress(75, '평가서 생성 중...');
        console.time(`[emt-processor:${jobId}] Report generation`);
        console.log(`[emt-processor:${jobId}] Creating evaluation report`, { analysisPassed, version });
        let reportUrl = '';
        if (analysisPassed) {
            try {
                if (!execution) await deletePreviousEmtPassVideosForUser(bucket, jobId, jobData.upload);

                // jhlee409: 동영상 업로드 안 함 → URL 표시하지 않음, 이후 동영상 삭제
                const videoUrl = jobData.upload ? submittedVideoLink(jobData.upload.id) : 'N/A';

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
                if (execution) {
                    // A retried job must not overwrite its own report, or a newer job's report.
                    await execution.assertCurrent();
                    let prior: import('@google-cloud/storage').FileMetadata | undefined;
                    try {
                        [prior] = await reportFileRef.getMetadata();
                    } catch (error) {
                        if (Number((error as { code?: number }).code) !== 404) throw error;
                    }
                    const priorJob = prior?.metadata?.aioEmtJobId;
                    const priorTime = Date.parse(String(prior?.metadata?.aioEmtJobCreatedAt || ''));
                    const jobTime = Date.parse(jobData.createdAt || '');
                    if (priorJob !== jobId && !(Number.isFinite(priorTime) && Number.isFinite(jobTime) && priorTime > jobTime)) {
                        await execution.assertCurrent();
                        await reportFileRef.save(reportBuffer, {
                            metadata: {
                                contentType: 'text/plain; charset=utf-8',
                                metadata: { aioEmtJobId: jobId, aioEmtJobCreatedAt: jobData.createdAt || '' },
                            },
                            preconditionOpts: { ifGenerationMatch: prior?.generation ?? 0 },
                        });
                    }
                } else {
                    await reportFileRef.save(reportBuffer, {
                        metadata: { contentType: 'text/plain; charset=utf-8' },
                    });
                }

                // Stable link authenticates the recipient and reads the current private report.
                reportUrl = emtReportLink(reportFileName);
                console.log(`[emt-processor:${jobId}] Evaluation report created successfully`, { hasReportUrl: Boolean(reportUrl) });
            } catch (error) {
                const errorDetails = getErrorDetails(error);
                console.error(`[emt-processor:${jobId}] Error creating report file:`, {
                    message: errorDetails.message,
                    stack: errorDetails.stack?.substring(0, 500)
                });
                if (execution) throw error;
                // Retain the legacy direct-processor behavior.
            }
        }
        console.timeEnd(`[emt-processor:${jobId}] Report generation`);

        // 3. Resolve the result recipients without changing the analysis outcome.
        await progress(85, '결과 수신자 조회 중...');
        console.time(`[emt-processor:${jobId}] Instructor lookup`);
        let instructors: Array<{ email: string; name: string }> = [];
        try {
            instructors = await findSimulatorResultRecipients(userEmail, { name, hospital }, isAdminUser);
        } catch {
            console.warn(`[emt-processor:${jobId}] Could not verify result recipients`);
        }
        console.timeEnd(`[emt-processor:${jobId}] Instructor lookup`);

        // 3.5. EMT/EMT-L 불합격 시 Firebase에서 동영상 삭제
        if (!execution && !analysisPassed && videoPath) {
            await progress(88, '불합격 동영상 삭제 중...');
            console.log(`[emt-processor:${jobId}] ${version} failed: Deleting video from Firebase Storage`, { videoPath });
            await deleteUploadedEmtVideoIfSafe(bucket, jobId, jobData.upload);
        }

        // 3.6. jhlee409@gmail.com: 동영상 업로드 안 함 → 분석 후 Storage에서 동영상 삭제
        if (!execution && isJhlee409 && videoPath) {
            await progress(87, '동영상 삭제 중...');
            await deleteUploadedEmtVideoIfSafe(bucket, jobId, jobData.upload);
        }

        // 4. Create log file only if analysis passed
        await progress(90, '로그 파일 생성 중...');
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

                await execution?.assertCurrent();
                await writeOwnedLearningLog(bucket,logFileName,position+'-'+name+'-',userEmail,logBuffer);
            } catch (error) {
                console.error(`[emt-processor:${jobId}] Error creating log file:`, error);
                throw new Error('합격 완료 로그 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
            }
        }
        console.timeEnd(`[emt-processor:${jobId}] Log file creation`);

        await progress(95, '최종 처리 중...');
        console.timeEnd(`[emt-processor:${jobId}] Total processing time`);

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
            instructors,
            resultRecipientSelfOnly:isAdminUser,
        };
    } catch (error) {
        const errorDetails = getErrorDetails(error);
        console.timeEnd(`[emt-processor:${jobId}] Total processing time`);
        console.error(`[emt-processor:${jobId}] Processing error:`, {
            message: errorDetails.message,
            stack: errorDetails.stack?.substring(0, 1000),
        });

        if (!execution && !analysisPassed && videoPath) {
            await progress(88, '오류로 업로드된 동영상 삭제 중...');
            await deleteUploadedEmtVideoIfSafe(bucket, jobId, jobData.upload);
        }

        return {
            success: false,
            error: errorDetails.message || 'EMT 분석 처리 중 오류가 발생했습니다.',
            ...(execution ? {
                retryable: analysisCompleted || !(error && typeof error === 'object' &&
                    'retryable' in error && error.retryable === false),
            } : {}),
        };
    }
}

