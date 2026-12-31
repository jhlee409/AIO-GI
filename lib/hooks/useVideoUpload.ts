/**
 * Video Upload Hook
 * 
 * 동영상 업로드를 위한 재사용 가능한 React Hook
 * Storage 직접 업로드 방식을 사용하여 타임아웃 문제를 해결합니다.
 * 
 * 사용 예시:
 * ```tsx
 * const { uploadVideo, uploading, progress } = useVideoUpload({
 *   videoType: 'SHT',
 *   user,
 *   userProfile,
 *   maxFileSize: 200 * 1024 * 1024, // 200MB
 *   onSuccess: (result) => {
 *     console.log('Upload successful:', result);
 *   },
 *   onError: (error) => {
 *     console.error('Upload failed:', error);
 *   },
 * });
 * 
 * await uploadVideo(file);
 * ```
 */

import { useState, useCallback } from 'react';
import { VideoUploadType } from '@/lib/video-upload-utils';
import { requestPrivateUpload, uploadPrivateFile, cancelPrivateFile, type UploadSession } from '@/lib/client-private-upload';
import type { ResultMailStatus } from '@/lib/simulator-result-mail';
import { recordLearningLogAttempt, setActiveLearningAttempt, trackedLearningFetch } from '@/lib/learning-session';
import { getErrorDetails } from '@/lib/error-handler';
import {reportClientFailure} from '@/lib/client-operations-reporter';
import type {UploadStage} from '@/lib/client-incident-policy';

export interface UserProfile {
    position: string;
    name: string;
    hospital: string;
}

export interface User {
    email?: string | null;
}

export interface VideoUploadResult {
    videoUrl: string;
    uploadId?: string;
    notification?: ResultMailStatus;
    logPath?: string;
    pending?: boolean;
}

export interface UseVideoUploadOptions {
    videoType: VideoUploadType;
    user: User | null;
    userProfile: UserProfile | null;
    maxFileSize?: number; // bytes, 기본값: 200MB
    apiEndpoint: string; // 예: '/api/sht-video-upload'
    onSuccess?: (result: VideoUploadResult) => void;
    onError?: (error: Error) => void;
    onProgress?: (progress: number) => void; // 0-100
}

export interface UseVideoUploadReturn {
    uploadVideo: (file: File) => Promise<VideoUploadResult>;
    uploading: boolean;
    progress: number; // 0-100
    error: Error | null;
}

const ALLOWED_EXTENSIONS = ['.avi', '.mp4', '.mpeg4', '.m4v'];
const ALLOWED_TYPES = ['video/avi', 'video/mp4', 'video/mpeg4', 'video/x-msvideo', 'video/quicktime'];

/**
 * 파일 검증
 */
function validateFile(file: File, maxFileSize: number): { valid: boolean; error?: string } {
    const fileName = file.name.toLowerCase();
    const fileExtension = fileName.substring(fileName.lastIndexOf('.'));
    
    const isValidExtension = ALLOWED_EXTENSIONS.includes(fileExtension);
    const isValidType = ALLOWED_TYPES.includes(file.type);
    
    if (!isValidType && !isValidExtension) {
        return {
            valid: false,
            error: 'AVI, MP4 또는 MPEG4 파일만 업로드 가능합니다.',
        };
    }
    
    if (file.size > maxFileSize) {
        const maxSizeMB = (maxFileSize / 1024 / 1024).toFixed(0);
        return {
            valid: false,
            error: `파일 크기는 ${maxSizeMB}MB 이하여야 합니다.`,
        };
    }
    
    return { valid: true };
}

export function useVideoUpload(options: UseVideoUploadOptions): UseVideoUploadReturn {
    const {
        videoType,
        user,
        userProfile,
        maxFileSize = 200 * 1024 * 1024, // 기본값: 200MB
        apiEndpoint,
        onSuccess,
        onError,
        onProgress,
    } = options;

    const [uploading, setUploading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [error, setError] = useState<Error | null>(null);

    const uploadVideo = useCallback(async (file: File): Promise<VideoUploadResult> => {
        // 사용자 정보 검증
        if (!user || !userProfile) {
            const error = new Error('사용자 정보를 불러올 수 없습니다. 잠시 후 다시 시도해주세요.');
            setError(error);
            onError?.(error);
            throw error;
        }

        setUploading(true);
        setProgress(0);
        setError(null);

        let session: UploadSession | undefined;
        let incidentStage:UploadStage='prepare',incidentStatus:number|undefined;
        let validSubmission=false,registered=false;
        try {
            // 파일 검증
            const validation = validateFile(file, maxFileSize);
            if (!validation.valid) {
                const error = new Error(validation.error || '파일 검증에 실패했습니다.');
                setError(error);
                onError?.(error);
                throw error;
            }

            validSubmission=true;
            recordLearningLogAttempt({
                email: user.email,
                key: `log/${userProfile.position}-${userProfile.name}-${videoType.toUpperCase()}`,
                label: `${videoType.toUpperCase()} 동영상 업로드`,
                completedLocally: false,
            });
            if (user.email) setActiveLearningAttempt({
                kind: 'log', email: user.email,
                key: `log/${userProfile.position}-${userProfile.name}-${videoType.toUpperCase()}`,
                label: `${videoType.toUpperCase()} 동영상 업로드`,
            });

            session=await requestPrivateUpload(file,videoType);
            incidentStage='transfer';
            await uploadPrivateFile(session,file,value=>{setProgress(value);onProgress?.(value);});
            incidentStage='submit';
            const response=await trackedLearningFetch(apiEndpoint,{
                method:'POST',headers:{'Content-Type':'application/json'},
                body:JSON.stringify({uploadId:session.uploadId,userEmail:user.email||'',
                    position:userProfile.position,name:userProfile.name,hospital:userProfile.hospital}),
            });

            incidentStatus=response.status;
            registered=response.ok;
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({ error: '메타데이터 저장에 실패했습니다.' }));
                const error = new Error(errorData.error || '메타데이터 저장에 실패했습니다.');
                setError(error);
                onError?.(error);
                throw error;
            }

            const result: VideoUploadResult = await response.json();
            
            setProgress(100);
            onSuccess?.(result);
            
            return result;
        } catch (err) {
            if(validSubmission&&!registered)reportClientFailure(err,{kind:'upload',module:videoType,stage:incidentStage,status:incidentStatus});
            if(session) await cancelPrivateFile(session).catch(()=>undefined);
            const error = err instanceof Error ? err : new Error(getErrorDetails(err).message || '업로드에 실패했습니다.');
            setError(error);
            onError?.(error);
            throw error;
        } finally {
            setUploading(false);
        }
    }, [videoType, user, userProfile, maxFileSize, apiEndpoint, onSuccess, onError, onProgress]);

    return {
        uploadVideo,
        uploading,
        progress,
        error,
    };
}

