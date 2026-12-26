/**
 * EMT Analysis Utilities
 * Helper functions for EMT video and image analysis
 */

import sharp, { type OverlayOptions } from 'sharp';
import * as fs from 'fs/promises';
import { getErrorDetails } from '@/lib/error-handler';

/** Transport failures can be retried; invalid input, authorization and grading profiles cannot. */
export class EmtAnalysisRequestError extends Error {
    constructor(message: string, public readonly retryable: boolean = false) { super(message); }
}

export interface VisualizationFrame {
    frame: number;
    time: number;
    url: string;
    hasMarker: boolean;
}

export interface VideoAnalysisResult {
    passed: boolean;
    score: number;
    message: string;
    duration: number;
    meanG?: number;
    stdG?: number;
    failureReason?: string;
    detectedFrames?: number;
    totalFrames?: number;
    visualizationUrls?: VisualizationFrame[];
    method?: string;
    rollAbsRateP95?: number;
    rollAbsRateP95MinDegPerSecond?: number;
    trackedLinks?: number;
    totalLinks?: number;
    validTrackingFraction?: number;
    quantileMethod?: string;
    includesStillPairs?: boolean;
    analysisProfileId?: string;
    targetAnalysisHz?: number;
    analysisHz?: number;
    pathStepPx?: number;
    turnAngleDegrees?: number;
    trackingMethod?: string;
    turn50Per100Px?: number;
    turn50MaxPer100Px?: number;
    turn50Events?: number;
    exposurePx?: number;
}

export interface ImageGridResult {
    imageBuffer: Buffer;
    imagePath: string;
}

/**
 * Validate image count (supports BMP, PNG, JPG)
 */
export function validateBmpCount(bmpFiles: File[]): { valid: boolean; message: string } {
    const count = bmpFiles.length;
    if (count < 62 || count > 66) {
        return {
            valid: false,
            message: `사진의 숫자가 62장에서 66장을 벗어납니다. 현재: ${count}장`
        };
    }
    return { valid: true, message: '' };
}

/**
 * Validate video duration
 */
export function validateVideoDuration(duration: number, version: string = 'EMT'): { valid: boolean; message: string } {
    const min = version === 'EMT-L' ? 190 : 300; // 3분10초 vs 5분
    const max = version === 'EMT-L' ? 210 : 330; // 3분30초 vs 5분30초
    const rangeText = version === 'EMT-L' ? '3분10초에서 3분30초' : '5분에서 5분30초';

    if (duration < min || duration > max) {
        const minutes = Math.floor(duration / 60);
        const seconds = Math.floor(duration % 60);
        return {
            valid: false,
            message: `동영상의 길이가 ${rangeText}를 벗어납니다. 현재: ${minutes}분 ${seconds}초`
        };
    }
    return { valid: true, message: '' };
}

/**
 * Get service-to-service authentication in Cloud Run, or use the existing
 * authorized local Google Cloud CLI login for this private analysis server.
 */
async function getCloudRunAuthHeaders(audienceUrl: string): Promise<Record<string, string>> {
    const explicitToken = process.env.EMT_ANALYSIS_AUTH_TOKEN?.trim();
    if (explicitToken) {
        return { Authorization: `Bearer ${explicitToken}` };
    }
    const cloudRuntime = Boolean(process.env.K_SERVICE || process.env.FUNCTION_TARGET);
    const localDevelopment = process.env.NODE_ENV === 'development' || process.env.EMT_ANALYSIS_LOCAL_GCLOUD === '1';
    if (!cloudRuntime && localDevelopment && audienceUrl === 'https://emt-video-analysis-481900880726.asia-northeast3.run.app') {
        const { getLocalAnalysisIdentityToken } = await import('./emt-local-auth.ts');
        try {
            return { Authorization: 'Bearer ' + await getLocalAnalysisIdentityToken(audienceUrl) };
        } catch (error) {
            throw new EmtAnalysisRequestError(getErrorDetails(error).message || '로컬 분석 서비스 인증 실패');
        }
    }
    const shouldUseMetadataOidc = cloudRuntime || process.env.EMT_ANALYSIS_USE_OIDC === '1';
    if (!shouldUseMetadataOidc) {
        return {};
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const metadataUrl = `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(audienceUrl)}`;
        const tokenResponse = await fetch(metadataUrl, {
            headers: { 'Metadata-Flavor': 'Google' },
            signal: controller.signal,
        });
        if (!tokenResponse.ok) throw new Error('Metadata OIDC unavailable');
        const token = (await tokenResponse.text()).trim();
        if (!token) throw new Error('Metadata OIDC empty');
        return { Authorization: `Bearer ${token}` };
    } catch {
        throw new EmtAnalysisRequestError('비공개 분석 서버의 서비스 인증에 실패했습니다. Cloud Run 호출 권한을 확인해주세요.', true);
    } finally {
        clearTimeout(timer);
    }
}

/** A read-only authenticated health probe. It never submits media or starts an analysis. */
export async function checkEmtAnalysisServiceHealth() {
    const url=(process.env.EMT_ANALYSIS_SERVICE_URL||'https://emt-video-analysis-481900880726.asia-northeast3.run.app').replace(/\/+$/,'');
    const headers=await getCloudRunAuthHeaders(url);
    const response=await fetch(`${url}/health`,{headers,signal:AbortSignal.timeout(10_000),cache:'no-store'});
    if(!response.ok)throw new Error('Analysis service health check failed');
    const data=await response.json() as {status?:string};
    if(data.status!=='healthy')throw new Error('Analysis service unavailable');
}

/** Apply the fixed EMT image-roll P95 profile; legacy CSV arguments are ignored. */
export async function analyzeVideoWithPython(
    _videoPath: string,
    _xTrainPath: string,
    videoStoragePath?: string,
    _xTrainStoragePath?: string,
    isAdmin?: boolean,
    _version?: string
): Promise<VideoAnalysisResult> {
    void _version; // Retain the legacy call signature; the EMT profile is fixed by the server.
    const cloudRunUrl = (process.env.EMT_ANALYSIS_SERVICE_URL || 'https://emt-video-analysis-481900880726.asia-northeast3.run.app').replace(/\/+$/, '');
    const bucketName = process.env.FIREBASE_STORAGE_BUCKET || process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'amcgi-bulletin.appspot.com';
    if (!videoStoragePath) {
        throw new EmtAnalysisRequestError('videoStoragePath (Firebase Storage path) is required for EMT analysis.');
    }
    if (videoStoragePath.startsWith('/tmp/') || videoStoragePath.startsWith('/var/')) {
        throw new EmtAnalysisRequestError(`Invalid video path: expected Firebase Storage path, got local path: ${videoStoragePath}`);
    }
    const authHeaders = await getCloudRunAuthHeaders(cloudRunUrl);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5 * 60 * 1000);
    let response: Response;
    try {
        response = await fetch(`${cloudRunUrl}/analyze`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({ bucketName, videoPath: videoStoragePath, isAdmin: isAdmin ?? false }),
            signal: controller.signal,
        });
    } catch (fetchError) {
        const fetchErrorDetails = getErrorDetails(fetchError);
        if (fetchErrorDetails.name === 'AbortError') {
            throw new EmtAnalysisRequestError('EMT 분석 서비스 호출이 타임아웃되었습니다.', true);
        }
        throw new EmtAnalysisRequestError(`EMT 분석 서비스 호출 실패: ${fetchErrorDetails.message}`, true);
    } finally {
        clearTimeout(timeoutId);
    }
    if (!response.ok) {
        let errorData: { error?: string };
        try {
            const body = await response.text();
            errorData = body ? JSON.parse(body) : {};
        } catch {
            errorData = {};
        }
        if (!errorData.error && (response.status === 401 || response.status === 403)) {
            throw new EmtAnalysisRequestError(`분석 서버 인증 오류 (HTTP ${response.status}). 로컬 개발에서는 gcloud auth login 및 Cloud Run 호출 권한을 확인해주세요.`);
        }
        throw new EmtAnalysisRequestError(errorData.error || `HTTP ${response.status}: ${response.statusText}`, response.status === 408 || response.status === 429 || response.status >= 500);
    }
    const result = await response.json();
    // A stale SVM server must not silently grade a submission using another profile.
    if (result.analysisProfileId !== 'emt-roll-p95-60hz-v1'
        || result.rollAbsRateP95MinDegPerSecond !== 18.410575358114013
        || !Number.isFinite(result.rollAbsRateP95) || !Number.isFinite(result.score)
        || result.rollAbsRateP95 < 0 || !Number.isFinite(result.duration) || result.duration <= 0
        || typeof result.message !== 'string' || typeof result.passed !== 'boolean') {
        throw new EmtAnalysisRequestError('EMT 분석 서버의 판정 프로필 또는 회전속도 P95 응답이 현재 기준과 일치하지 않습니다.');
    }
    return {
        passed: result.passed,
        score: result.score,
        message: result.message,
        duration: result.duration,
        meanG: result.meanG ?? undefined,
        stdG: result.stdG ?? undefined,
        failureReason: result.failureReason ?? undefined,
        detectedFrames: result.detectedFrames ?? 0,
        totalFrames: result.totalFrames ?? 0,
        visualizationUrls: result.visualizationUrls ?? undefined,
        method: result.method ?? undefined,
        rollAbsRateP95: result.rollAbsRateP95,
        rollAbsRateP95MinDegPerSecond: result.rollAbsRateP95MinDegPerSecond,
        analysisProfileId: result.analysisProfileId,
        targetAnalysisHz: result.targetAnalysisHz ?? undefined,
        analysisHz: result.analysisHz ?? undefined,
        trackingMethod: result.trackingMethod ?? undefined,
        trackedLinks: result.trackedLinks ?? undefined,
        totalLinks: result.totalLinks ?? undefined,
        validTrackingFraction: result.validTrackingFraction ?? undefined,
        quantileMethod: result.quantileMethod ?? undefined,
        includesStillPairs: result.includesStillPairs ?? undefined,
    };
}

/** EMT-L only: whole-view turn50 evaluation via /analyze-emtl, independent from EMT's image-roll P95 profile. */
export async function analyzeVideoWithPythonEMTL(
    videoStoragePath: string,
    isAdmin?: boolean
): Promise<VideoAnalysisResult> {
    const cloudRunUrl = (process.env.EMT_ANALYSIS_SERVICE_URL || 'https://emt-video-analysis-481900880726.asia-northeast3.run.app').replace(/\/+$/, '');
    const bucketName = process.env.FIREBASE_STORAGE_BUCKET || process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'amcgi-bulletin.appspot.com';

    if (!videoStoragePath) {
        throw new EmtAnalysisRequestError('videoStoragePath (Firebase Storage path) is required for EMT-L analysis.');
    }
    if (videoStoragePath.startsWith('/tmp/') || videoStoragePath.startsWith('/var/')) {
        throw new EmtAnalysisRequestError(`Invalid video path: expected Firebase Storage path, got local path: ${videoStoragePath}`);
    }

    const requestBody: Record<string, unknown> = {
        bucketName,
        videoPath: videoStoragePath,
        isAdmin: isAdmin ?? false,
    };

    const authHeaders = await getCloudRunAuthHeaders(cloudRunUrl);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5 * 60 * 1000);

    let response: Response;
    try {
        response = await fetch(`${cloudRunUrl}/analyze-emtl`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify(requestBody),
            signal: controller.signal,
        });
        clearTimeout(timeoutId);
    } catch (fetchError) {
        const fetchErrorDetails = getErrorDetails(fetchError);
        clearTimeout(timeoutId);
        if (fetchErrorDetails.name === 'AbortError') {
            throw new EmtAnalysisRequestError('EMT-L 분석 서비스 호출이 타임아웃되었습니다.', true);
        }
        throw new EmtAnalysisRequestError(`EMT-L 분석 서비스 호출 실패: ${fetchErrorDetails.message}`, true);
    }

    if (!response.ok) {
        let errorData: { error?: string };
        try {
            const text = await response.text();
            errorData = text ? JSON.parse(text) : {};
        } catch {
            errorData = {};
        }
        if (!errorData.error && (response.status === 401 || response.status === 403)) {
            throw new EmtAnalysisRequestError(`분석 서버 인증 오류 (HTTP ${response.status}). 로컬 개발에서는 gcloud auth login 및 Cloud Run 호출 권한을 확인해주세요.`);
        }
        throw new EmtAnalysisRequestError(errorData.error || `HTTP ${response.status}: ${response.statusText}`, response.status === 408 || response.status === 429 || response.status >= 500);
    }

    const result = await response.json();
    if (result.analysisProfileId !== 'emtl-turn50-60hz-v1'
        || result.turn50MaxPer100Px !== 3.58
        || !Number.isFinite(result.turn50Per100Px) || !Number.isFinite(result.score)
        || result.turn50Per100Px < 0 || !Number.isFinite(result.duration) || result.duration <= 0
        || typeof result.message !== 'string' || typeof result.passed !== 'boolean') {
        throw new EmtAnalysisRequestError('EMT-L 분석 서버의 판정 프로필 또는 회전 빈도 응답이 현재 기준과 일치하지 않습니다.');
    }
    return {
        passed: result.passed,
        score: result.score,
        message: result.message,
        duration: result.duration,
        meanG: result.meanG ?? 0,
        stdG: result.stdG ?? 0,
        failureReason: result.failureReason ?? undefined,
        detectedFrames: result.detectedFrames ?? 0,
        totalFrames: result.totalFrames ?? 0,
        visualizationUrls: result.visualizationUrls ?? undefined,
        method: result.method ?? undefined,
        trackedLinks: result.trackedLinks ?? undefined,
        totalLinks: result.totalLinks ?? undefined,
        analysisProfileId: result.analysisProfileId,
        targetAnalysisHz: result.targetAnalysisHz ?? undefined,
        analysisHz: result.analysisHz ?? undefined,
        pathStepPx: result.pathStepPx ?? undefined,
        turnAngleDegrees: result.turnAngleDegrees ?? undefined,
        trackingMethod: result.trackingMethod ?? undefined,
        turn50Per100Px: result.turn50Per100Px,
        turn50MaxPer100Px: result.turn50MaxPer100Px,
        turn50Events: result.turn50Events ?? undefined,
        exposurePx: result.exposurePx ?? undefined,
    };
}

/**
 * Create image grid from image files (BMP, PNG, JPG)
 * Accepts either File[] or file paths (string[])
 * Supports BMP, PNG, and JPG formats
 */
export async function createImageGrid(
    bmpFiles: File[] | string[],
    videoDuration: number,
    result: string,
    score: number,
    photoCount: number,
    meanG: number,
    stdG: number
): Promise<ImageGridResult> {
    // A4 size at 300 DPI
    const a4Width = 2480;
    const a4Height = 3508;
    const imagesPerRow = 8;
    const padding = 20;

    // Calculate single image size
    const singleWidth = Math.floor((a4Width - (padding * (imagesPerRow + 1))) / imagesPerRow);

    // Process and composite images
    const composites: OverlayOptions[] = [];
    let x = padding;
    let y = padding;

    for (let idx = 0; idx < bmpFiles.length; idx++) {
        const bmpFileOrPath = bmpFiles[idx];
        let buffer: Buffer;

        // Check if it's a File object or a file path
        if (typeof bmpFileOrPath === 'string') {
            // It's a file path, read it directly
            buffer = await fs.readFile(bmpFileOrPath);
        } else {
            // It's a File object
            const arrayBuffer = await bmpFileOrPath.arrayBuffer();
            buffer = Buffer.from(arrayBuffer);
        }

        // Resize image and immediately process to reduce memory usage
        const resized = await sharp(buffer)
            .resize(singleWidth, singleWidth, {
                fit: 'inside',
                withoutEnlargement: true
            })
            .toBuffer();

        // Clear original buffer to free memory
        buffer = Buffer.alloc(0);

        composites.push({
            input: resized,
            left: x,
            top: y
        });

        x += singleWidth + padding;
        if ((idx + 1) % imagesPerRow === 0) {
            x = padding;
            y += singleWidth + padding;
        }
    }

    // Add text at the bottom
    const minutes = Math.floor(videoDuration / 60);
    const seconds = Math.floor(videoDuration % 60);
    const durationText = `${minutes} min ${seconds} sec`;
    const text = `Photo number: ${photoCount}\nDuration: ${durationText}\nResult: ${result}\nSVM_value: ${score.toFixed(4)}\nMean distance: ${meanG.toFixed(4)}\nStd distance: ${stdG.toFixed(4)}`;

    // Create SVG text
    const svgText = Buffer.from(`
        <svg width="${a4Width - (padding * 2)}" height="200" xmlns="http://www.w3.org/2000/svg">
            <text x="0" y="30" font-family="Arial, sans-serif" font-size="24" fill="black">
                ${text.split('\n').map((line, i) => `<tspan x="0" dy="${i === 0 ? 0 : 30}">${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</tspan>`).join('')}
            </text>
        </svg>
    `);

    // Create text image
    const textImage = await sharp(svgText)
        .png()
        .toBuffer();

    composites.push({
        input: textImage,
        left: padding,
        top: a4Height - 200 - padding
    });

    // Create base image and composite all images
    const finalImage = await sharp({
        create: {
            width: a4Width,
            height: a4Height,
            channels: 3,
            background: { r: 255, g: 255, b: 255 }
        }
    })
        .composite(composites)
        .png()
        .toBuffer();

    const resizedImage = await sharp(finalImage)
        .resize(a4Width / 2, a4Height / 2)
        .png()
        .toBuffer();

    return {
        imageBuffer: resizedImage,
        imagePath: ''
    };
}

/**
 * Create evaluation report as TXT file
 * @param analysisLogText - Current EMT/EMT-L analysis details; omitted only for archived SVM reports
 */
export function createEvaluationReport(
    position: string,
    name: string,
    hospital: string,
    userEmail: string,
    videoDuration: number,
    photoCount: number,
    result: string,
    score: number,
    meanG: number | undefined,
    stdG: number | undefined,
    videoUrl: string,
    imageUrls: string[],
    failureReason?: string,
    detectedFrames?: number,
    totalFrames?: number,
    analysisLogText?: string
): string {
    const minutes = Math.floor(videoDuration / 60);
    const seconds = Math.floor(videoDuration % 60);
    const durationText = `${minutes}분 ${seconds}초`;
    const date = new Date().toLocaleString('ko-KR');
    const detectionRate = detectedFrames && totalFrames ? ((detectedFrames / totalFrames) * 100).toFixed(1) : 'N/A';

    const analysisSection = analysisLogText != null && analysisLogText !== ''
        ? `분석 결과\n---------\n${analysisLogText}`
        : `분석 결과
---------
평가 결과: ${result}
판단 점수: ${score.toFixed(4)}
Mean G (평균 이동 거리): ${meanG?.toFixed(4) ?? 'N/A'}
Std G (이동 거리 표준편차): ${stdG?.toFixed(4) ?? 'N/A'}

${result === 'Pass'
            ? 'EGD 수행이 적절하게 진행되어 EMT 과정에서 합격하셨습니다. 수고하셨습니다.'
            : `EGD 수행이 적절하게 진행되지 못해 불합격입니다. 다시 도전해 주세요.

불합격 사유
-----------
${failureReason || '상세한 불합격 사유를 확인할 수 없습니다.'}`}`;

    return `EMT 최종 평가서
==================

기본 정보
---------
직위: ${position}
이름: ${name}
병원: ${hospital}
이메일: ${userEmail}
평가 일시: ${date}

동영상 정보
-----------
동영상 길이: ${durationText}
동영상 링크: ${videoUrl}
${detectedFrames !== undefined && totalFrames !== undefined ? `검출된 프레임: ${detectedFrames}/${totalFrames} (${detectionRate}%)` : ''}

이미지 정보
-----------
사진 수: ${photoCount}장
${imageUrls.length > 0 ? `이미지 링크:\n${imageUrls.map((url, idx) => `${idx + 1}. ${url}`).join('\n')}` : '(이미지는 개수 확인용으로만 사용되었습니다)'}

${analysisSection}

==================
`;
}
