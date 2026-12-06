/**
 * Hook for calculating accumulated watch time
 * Fetches and aggregates video watch times from Firestore for report generation
 */
import type { Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { ELAPSED_PLAYBACK_TRACKING_METHOD, GENERAL_VIDEO_REPORT_CATEGORY } from '@/lib/report-watch-time';

export interface AccumulatedWatchTime {
    totalPercentage: number;
    duration: number;
    category?: string;
    videoUrl?: string;
    /** 가장 최근 시청 기록의 lastUpdated (24시간 이내 변경 감지용) */
    lastUpdated?: Date;
}

export async function calculateAccumulatedWatchTime(
    userEmails: Array<{ email: string; userName: string }>,
    adminDb: Firestore
): Promise<Map<string, Map<string, AccumulatedWatchTime>>> {
    const watchTimeMap = new Map<string, Map<string, AccumulatedWatchTime>>();

    if (userEmails.length === 0) {
        return watchTimeMap;
    }

    const watchTimeRef = adminDb.collection('video_watch_times');

    const requestedEmails = userEmails.map(user => user.email.trim());
    const emails = [...new Set(requestedEmails.map(email => email.toLowerCase()))];
    const queryEmails = [...new Set([...requestedEmails, ...emails])];
    const groups: string[][] = [];
    for (let offset = 0; offset < queryEmails.length; offset += 30) {
        groups.push(queryEmails.slice(offset, offset + 30));
    }

    const documentsByEmail = new Map<string, QueryDocumentSnapshot[]>();
    for (let offset = 0; offset < groups.length; offset += 4) {
        const snapshots = await Promise.all(groups.slice(offset, offset + 4).map(emails =>
            watchTimeRef.where('email', 'in', emails).get()
        ));
        for (const snapshot of snapshots) {
            for (const doc of snapshot.docs) {
                const email = String(doc.data().email || '').trim().toLowerCase();
                if (!documentsByEmail.has(email)) documentsByEmail.set(email, []);
                documentsByEmail.get(email)!.push(doc);
            }
        }
    }

    for (const email of emails) {
        const userWatchTimes = new Map<string, AccumulatedWatchTime>();
        const recordsByKey = new Map<string, Array<{
            watchedTime: number;
            duration: number;
            category?: string;
            videoUrl?: string;
            lastUpdated?: Date;
        }>>();

        (documentsByEmail.get(email) ?? []).forEach(doc => {
            const data = doc.data();
            const videoTitle = data.videoTitle || '';
            const watchedTime = data.watchedTime || 0;
            const duration = data.duration || 0;
            const videoUrl = data.videoUrl || '';
            const watchCategory = data.category || '';
            const sessionType = data.sessionType || 'final';

            const hasElapsedCheckpoint = sessionType === 'checking' &&
                data.trackingMethod === ELAPSED_PLAYBACK_TRACKING_METHOD;
            if (duration > 0 && (sessionType === 'final' || hasElapsedCheckpoint)) {
                const keys: string[] = [];

                if (watchCategory === GENERAL_VIDEO_REPORT_CATEGORY) {
                    if (videoTitle) keys.push(watchCategory + '::' + videoTitle);
                } else {
                    if (videoTitle) {
                        // 원본 videoTitle 추가
                        keys.push(videoTitle);
                        // 소문자 버전도 추가 (매칭을 위해)
                        const videoTitleLower = videoTitle.toLowerCase().trim();
                        if (videoTitleLower !== videoTitle) {
                            keys.push(videoTitleLower);
                        }
                        if (watchCategory) {
                            keys.push(`${watchCategory}::${videoTitle}`);
                            keys.push(`${watchCategory}::${videoTitleLower}`);
                        }
                    }
                    if (videoUrl) {
                        keys.push(videoUrl);

                        try {
                            const urlParts = videoUrl.split('/');
                            const fileNameWithParams = urlParts[urlParts.length - 1] || '';
                            // URL 파라미터 제거 (예: Complication_Sedation.mp4?GoogleAccessId=...)
                            const fileName = fileNameWithParams.split('?')[0];

                            // 확장자 제거
                            const fileNameWithoutExt = fileName.replace(/\.(mp4|avi|mov|wmv|flv|webm)$/i, '');

                            // 파일명 자체를 키로 추가 (Complication_Sedation 등)
                            if (fileNameWithoutExt) {
                                keys.push(fileNameWithoutExt);
                                keys.push(fileNameWithoutExt.toLowerCase().trim());
                                if (watchCategory) {
                                    keys.push(`${watchCategory}::${fileNameWithoutExt}`);
                                    keys.push(`${watchCategory}::${fileNameWithoutExt.toLowerCase().trim()}`);
                                }
                            }

                            // 코드 형식인 경우 (A1, B1 등)
                            const codeFromUrl = fileNameWithoutExt;
                            if (codeFromUrl && /^[A-Z]\d+$/i.test(codeFromUrl)) {
                                keys.push(codeFromUrl);
                                if (watchCategory) {
                                    keys.push(`${watchCategory}::${codeFromUrl}`);
                                }
                            }
                        } catch (e) {
                            console.error('[calculateAccumulatedWatchTime] Error parsing videoUrl:', e);
                        }
                    }
                }

                const lastUpdatedRaw = data.lastUpdated;
                const lastUpdated = lastUpdatedRaw?.toDate?.() ?? (lastUpdatedRaw instanceof Date ? lastUpdatedRaw : undefined);

                keys.forEach(key => {
                    if (!recordsByKey.has(key)) {
                        recordsByKey.set(key, []);
                    }
                    recordsByKey.get(key)!.push({
                        watchedTime,
                        duration,
                        category: watchCategory,
                        videoUrl,
                        lastUpdated
                    });
                });
            }
        });

        recordsByKey.forEach((records, key) => {
            if (records.length > 0) {
                const duration = records[0].duration;
                // Use the best saved session or elapsed-time checkpoint.
                // Why: 같은 동영상을 반복 재생할 때 SUM 방식은 같은 구간을 중복 카운트해
                //      실제로 보지 않은 분량까지 누적되는 문제가 있었음.
                let maxPercentage = 0;
                let maxLastUpdated: Date | undefined;

                records.forEach(record => {
                    if (record.duration > 0) {
                        const sessionPercentage = (record.watchedTime * 100) / record.duration;
                        if (sessionPercentage > maxPercentage) {
                            maxPercentage = sessionPercentage;
                        }
                    }
                    if (record.lastUpdated && (!maxLastUpdated || record.lastUpdated > maxLastUpdated)) {
                        maxLastUpdated = record.lastUpdated;
                    }
                });

                const totalPercentage = Math.min(maxPercentage, 100);

                userWatchTimes.set(key, {
                    totalPercentage,
                    duration,
                    category: records[0].category,
                    videoUrl: records[0].videoUrl,
                    lastUpdated: maxLastUpdated
                });
            }
        });

        watchTimeMap.set(email, userWatchTimes);
    }

    return watchTimeMap;
}

