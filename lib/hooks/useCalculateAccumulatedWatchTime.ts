/**
 * Hook for calculating accumulated watch time
 * Fetches and aggregates video watch times from Firestore for report generation
 */
import type { Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import {
    ELAPSED_PLAYBACK_TRACKING_METHOD,
    GENERAL_VIDEO_REPORT_CATEGORY,
    WATCH_TIME_COMPLETION_THRESHOLD_PERCENT,
    mergeWatchedSegments,
    sumWatchedSegments,
    type WatchedSegment,
} from '@/lib/report-watch-time';

export interface AccumulatedWatchTime {
    totalPercentage: number;
    duration: number;
    category?: string;
    videoUrl?: string;
    /** Most recent eligible viewing activity. */
    lastUpdated?: Date;
    /** Earliest dated evidence that the watched coverage reached the completion threshold. */
    completedAt?: Date;
}

type CompletionEvidence = { at?: Date; percentage: number; segments: unknown[] | null };

function firstWatchCompletion(evidence: CompletionEvidence[], duration: number): Date | undefined {
    evidence.sort((a, b) => (a.at?.getTime() ?? -Infinity) - (b.at?.getTime() ?? -Infinity));
    let merged: WatchedSegment[] = [];
    for (const entry of evidence) {
        if (entry.percentage >= WATCH_TIME_COMPLETION_THRESHOLD_PERCENT) return entry.at;
        if (entry.segments && duration > 0) {
            merged = mergeWatchedSegments(merged, entry.segments, duration);
            if (sumWatchedSegments(merged) * 100 >= duration * WATCH_TIME_COMPLETION_THRESHOLD_PERCENT) return entry.at;
        }
    }
    return undefined;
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

    // Aliases depend only on these three stored fields, not on the learner or
    // session. Reuse them within this request; never cache watch records globally.
    const aliasesByCategory = new Map<string, Map<string, Map<string, string[]>>>();
    for (const email of emails) {
        const userWatchTimes = new Map<string, AccumulatedWatchTime>();
        const segmentsByKey = new Map<string, WatchedSegment[]>();
        const segmentDurationByKey = new Map<string, number>();
        const completionEvidenceByKey = new Map<string, CompletionEvidence[]>();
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
                let aliasesByTitle = aliasesByCategory.get(watchCategory);
                if (!aliasesByTitle) aliasesByCategory.set(watchCategory, aliasesByTitle = new Map());
                let aliasesByUrl = aliasesByTitle.get(videoTitle);
                if (!aliasesByUrl) aliasesByTitle.set(videoTitle, aliasesByUrl = new Map());
                let keys = aliasesByUrl.get(videoUrl);
                if (!keys) {
                    keys = [];
                    aliasesByUrl.set(videoUrl, keys);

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

                }

                const lastUpdatedRaw = data.lastUpdated;
                const date = lastUpdatedRaw?.toDate?.() ?? (lastUpdatedRaw instanceof Date ? lastUpdatedRaw : undefined);
                const lastUpdated = date && Number.isFinite(date.getTime()) ? date : undefined;
                const rawSegments = Array.isArray(data.watchedSegments) && data.watchedSegments.length > 0
                    ? data.watchedSegments
                    : null;

                // Aggregate each session once. Keep the best single-session percentage for
                // legacy records without intervals, and union non-overlapping watchedSegments
                // across split sessions without double-counting re-watched intervals.
                const sessionPercentage = (watchedTime * 100) / duration;
                const totalPercentage = sessionPercentage > 0 ? sessionPercentage : 0;
                const evidence = { at: lastUpdated, percentage: totalPercentage, segments: rawSegments };
                keys.forEach(key => {
                    if (!completionEvidenceByKey.has(key)) completionEvidenceByKey.set(key, []);
                    completionEvidenceByKey.get(key)!.push(evidence);
                    const accumulated = userWatchTimes.get(key);
                    if (accumulated) {
                        if (totalPercentage > accumulated.totalPercentage) {
                            accumulated.totalPercentage = totalPercentage;
                        }
                        if (lastUpdated && (!accumulated.lastUpdated || lastUpdated > accumulated.lastUpdated)) {
                            accumulated.lastUpdated = lastUpdated;
                        }
                    } else {
                        userWatchTimes.set(key, {
                            totalPercentage,
                            duration,
                            category: watchCategory,
                            videoUrl,
                            lastUpdated: lastUpdated || undefined,
                        });
                    }
                    if (rawSegments) {
                        const segDuration = Math.max(segmentDurationByKey.get(key) || 0, duration);
                        segmentDurationByKey.set(key, segDuration);
                        segmentsByKey.set(
                            key,
                            mergeWatchedSegments(segmentsByKey.get(key), rawSegments, segDuration)
                        );
                    }
                });
            }
        });

        userWatchTimes.forEach((value, key) => {
            const segments = segmentsByKey.get(key);
            if (segments && segments.length > 0) {
                const segDuration = segmentDurationByKey.get(key) || value.duration;
                if (segDuration > 0) {
                    const unionPercentage = (sumWatchedSegments(segments) * 100) / segDuration;
                    if (unionPercentage > value.totalPercentage) {
                        value.totalPercentage = unionPercentage;
                    }
                }
            }
            value.totalPercentage = Math.min(value.totalPercentage, 100);
            if (value.totalPercentage >= WATCH_TIME_COMPLETION_THRESHOLD_PERCENT) {
                value.completedAt = firstWatchCompletion(completionEvidenceByKey.get(key) ?? [], segmentDurationByKey.get(key) ?? value.duration);
            }
        });
        watchTimeMap.set(email, userWatchTimes);
    }

    return watchTimeMap;
}

