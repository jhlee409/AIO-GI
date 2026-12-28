/**
 * Hook for tracking video watch time
 * Manages client-side logic for tracking video watch time
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { useSaveVideoWatchTime, UseSaveVideoWatchTimeOptions } from './useSaveVideoWatchTime';
import { getVideoAttemptId, recordVideoProgress, startVideoAttempt } from '@/lib/learning-session';
import {
    hasMetVideoWatchThreshold,
    mergeWatchedSegments,
    normalizeWatchedSegments,
    sumWatchedSegments,
    type WatchedSegment,
} from '@/lib/report-watch-time';

export interface UseVideoWatchTimeOptions extends UseSaveVideoWatchTimeOptions {
    onThresholdReached?: () => void;
    enabled?: boolean;
}

const MAX_CONTINUOUS_STEP_SECONDS = 5;
const MIN_BACKWARD_JITTER_SECONDS = -0.5;
const END_EXTENSION_TOLERANCE_SECONDS = 3;

export function useVideoWatchTime(options: UseVideoWatchTimeOptions) {
    const { onThresholdReached, enabled = true, ...saveOptions } = options;
    const { saveWatchTime } = useSaveVideoWatchTime(saveOptions);

    const elapsedPlaybackSecondsRef = useRef(0);
    const playbackStartedAtMsRef = useRef<number | null>(null);
    const [elapsedPlaybackSeconds, setElapsedPlaybackSeconds] = useState(0);
    const [totalDuration, setTotalDuration] = useState(0);
    const totalDurationRef = useRef(0);
    const [thresholdReached, setThresholdReached] = useState(false);
    const thresholdReachedRef = useRef(false);
    const lastCheckTimeRef = useRef<number>(0);

    // Split-session interval tracking: records actually played [startSec, endSec] intervals.
    const sessionSegmentsRef = useRef<WatchedSegment[]>([]);
    const activeSegmentStartRef = useRef<number | null>(null);
    const activeSegmentEndRef = useRef<number | null>(null);
    const priorSegmentsRef = useRef<WatchedSegment[]>([]);
    const priorPercentageRef = useRef(0);
    const [cumulativePercentage, setCumulativePercentage] = useState(0);

    const getNowMs = useCallback(() => {
        if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
            return performance.now();
        }
        return Date.now();
    }, []);

    const getElapsedPlaybackSeconds = useCallback(() => {
        const startedAtMs = playbackStartedAtMsRef.current;
        if (startedAtMs === null) {
            return elapsedPlaybackSecondsRef.current;
        }

        const runningSeconds = Math.max(0, (getNowMs() - startedAtMs) / 1000);
        return elapsedPlaybackSecondsRef.current + runningSeconds;
    }, [getNowMs]);

    const syncElapsedPlaybackSeconds = useCallback(() => {
        const elapsedSeconds = getElapsedPlaybackSeconds();
        setElapsedPlaybackSeconds(elapsedSeconds);
        return elapsedSeconds;
    }, [getElapsedPlaybackSeconds]);

    const flushActiveSegment = useCallback((durationHint?: number) => {
        const start = activeSegmentStartRef.current;
        const end = activeSegmentEndRef.current;
        if (start !== null && end !== null && end > start) {
            const dur = durationHint && durationHint > 0
                ? durationHint
                : Math.max(totalDurationRef.current, end);
            if (dur > 0) {
                sessionSegmentsRef.current = mergeWatchedSegments(
                    sessionSegmentsRef.current,
                    [[start, end]],
                    dur
                );
            }
        }
        activeSegmentStartRef.current = null;
        activeSegmentEndRef.current = null;
    }, []);

    const getCurrentSessionSegments = useCallback((duration: number): WatchedSegment[] => {
        const start = activeSegmentStartRef.current;
        const end = activeSegmentEndRef.current;
        if (start !== null && end !== null && end > start) {
            return mergeWatchedSegments(sessionSegmentsRef.current, [[start, end]], duration);
        }
        return normalizeWatchedSegments(sessionSegmentsRef.current, duration);
    }, []);

    const setPriorWatchedProgress = useCallback((
        segments: WatchedSegment[],
        durationSec?: number,
        initialPercent?: number,
        alreadyCompleted?: boolean
    ) => {
        const refDuration = durationSec && durationSec > 0 ? durationSec : totalDurationRef.current;
        if (refDuration > 0) {
            priorSegmentsRef.current = normalizeWatchedSegments(segments, refDuration);
        } else if (Array.isArray(segments)) {
            priorSegmentsRef.current = segments
                .filter((item): item is WatchedSegment =>
                    Array.isArray(item) && item.length === 2 &&
                    Number.isFinite(item[0]) && Number.isFinite(item[1]) && item[1] > item[0]
                )
                .map(([s, e]) => [s, e]);
        } else {
            priorSegmentsRef.current = [];
        }

        const safeInitialPercent = typeof initialPercent === 'number' && Number.isFinite(initialPercent)
            ? Math.min(100, Math.max(0, initialPercent))
            : 0;
        priorPercentageRef.current = safeInitialPercent;

        if (alreadyCompleted) {
            thresholdReachedRef.current = true;
            setThresholdReached(true);
        }

        if (refDuration > 0) {
            const combined = mergeWatchedSegments(
                priorSegmentsRef.current,
                getCurrentSessionSegments(refDuration),
                refDuration
            );
            const unionPct = Math.min(100, (sumWatchedSegments(combined) * 100) / refDuration);
            setCumulativePercentage(Math.max(safeInitialPercent, unionPct));
        } else {
            setCumulativePercentage(safeInitialPercent);
        }
    }, [getCurrentSessionSegments]);

    const markPlaybackStarted = useCallback(() => {
        if (!enabled) return;
        if (playbackStartedAtMsRef.current === null) {
            if (elapsedPlaybackSecondsRef.current === 0 && saveOptions.userEmail &&
                !getVideoAttemptId(saveOptions.userEmail, saveOptions.videoUrl, saveOptions.category)) {
                startVideoAttempt({
                    email: saveOptions.userEmail,
                    videoUrl: saveOptions.videoUrl,
                    videoTitle: saveOptions.videoTitle,
                    category: saveOptions.category,
                });
            }
            playbackStartedAtMsRef.current = getNowMs();
        }
    }, [enabled, getNowMs, saveOptions.userEmail, saveOptions.videoUrl, saveOptions.videoTitle, saveOptions.category]);

    const markPlaybackStopped = useCallback(() => {
        flushActiveSegment();
        if (playbackStartedAtMsRef.current !== null) {
            elapsedPlaybackSecondsRef.current = getElapsedPlaybackSeconds();
            playbackStartedAtMsRef.current = null;
            setElapsedPlaybackSeconds(elapsedPlaybackSecondsRef.current);
        }
    }, [flushActiveSegment, getElapsedPlaybackSeconds]);

    useEffect(() => {
        elapsedPlaybackSecondsRef.current = 0;
        playbackStartedAtMsRef.current = null;
        sessionSegmentsRef.current = [];
        activeSegmentStartRef.current = null;
        activeSegmentEndRef.current = null;
        priorSegmentsRef.current = [];
        priorPercentageRef.current = 0;
        totalDurationRef.current = 0;
        setElapsedPlaybackSeconds(0);
        setTotalDuration(0);
        setCumulativePercentage(0);
        setThresholdReached(false);
        thresholdReachedRef.current = false;
        lastCheckTimeRef.current = 0;
    }, [saveOptions.videoUrl]);

    // 주기적으로 시청 시간 체크 및 저장 (30초마다)
    const trackWatchTime = useCallback((currentTime: number, duration: number) => {
        if (!enabled) return;
        if (isNaN(currentTime) || isNaN(duration) || duration <= 0) {
            console.warn('[useVideoWatchTime] trackWatchTime called with invalid values:', {
                currentTime,
                duration
            });
            return;
        }

        totalDurationRef.current = duration;
        setTotalDuration(duration);
        const actualWatchedTime = syncElapsedPlaybackSeconds();

        // Advance active segment only while playback is actually running (seeking pauses/splits segments).
        if (playbackStartedAtMsRef.current !== null) {
            const segStart = activeSegmentStartRef.current;
            const segEnd = activeSegmentEndRef.current;
            if (segStart === null || segEnd === null) {
                activeSegmentStartRef.current = currentTime;
                activeSegmentEndRef.current = currentTime;
            } else {
                const delta = currentTime - segEnd;
                if (delta >= MIN_BACKWARD_JITTER_SECONDS && delta <= MAX_CONTINUOUS_STEP_SECONDS) {
                    if (currentTime > segEnd) {
                        activeSegmentEndRef.current = currentTime;
                    }
                } else {
                    flushActiveSegment(duration);
                    activeSegmentStartRef.current = currentTime;
                    activeSegmentEndRef.current = currentTime;
                }
            }
        }

        const currentSessionSegments = getCurrentSessionSegments(duration);
        const cumulativeSegments = mergeWatchedSegments(priorSegmentsRef.current, currentSessionSegments, duration);
        const uniqueWatchedSeconds = sumWatchedSegments(cumulativeSegments);
        const singleSessionPct = Math.min(100, (actualWatchedTime * 100) / duration);
        const unionPct = Math.min(100, (uniqueWatchedSeconds * 100) / duration);
        setCumulativePercentage(Math.min(100, Math.max(singleSessionPct, priorPercentageRef.current, unionPct)));

        if (saveOptions.userEmail && !getVideoAttemptId(saveOptions.userEmail, saveOptions.videoUrl, saveOptions.category)) {
            startVideoAttempt({
                email: saveOptions.userEmail,
                videoUrl: saveOptions.videoUrl,
                videoTitle: saveOptions.videoTitle,
                category: saveOptions.category,
            });
        }
        recordVideoProgress({
            email: saveOptions.userEmail,
            videoUrl: saveOptions.videoUrl,
            videoTitle: saveOptions.videoTitle,
            category: saveOptions.category,
            watchedTime: Math.max(actualWatchedTime, uniqueWatchedSeconds),
            duration,
        });

        const reachedThresholdNow = (
            hasMetVideoWatchThreshold(actualWatchedTime, duration) ||
            hasMetVideoWatchThreshold(uniqueWatchedSeconds, duration)
        ) && !thresholdReachedRef.current;

        // Save on the first 80% crossing as well as during periodic checks.
        const now = Date.now();
        if (reachedThresholdNow || now - lastCheckTimeRef.current >= 30000) {
            lastCheckTimeRef.current = now;
            console.log('[useVideoWatchTime] 30s check - saving watch time:', {
                currentTime,
                actualWatchedTime,
                uniqueWatchedSeconds,
                duration,
                percentage: (Math.max(actualWatchedTime, uniqueWatchedSeconds) / duration * 100).toFixed(2) + '%'
            });
            void saveWatchTime(actualWatchedTime, duration, 'check', undefined, {
                watchedSegments: currentSessionSegments,
                lastPosition: actualWatchedTime > 0 || currentTime > 0 ? currentTime : undefined,
            }).then(result => {
                if (result?.thresholdReached && !thresholdReachedRef.current) {
                    thresholdReachedRef.current = true;
                    setThresholdReached(true);
                    if (onThresholdReached) {
                        onThresholdReached();
                    }
                }
            });
        }

        // 80% 도달 체크
        if (reachedThresholdNow) {
            thresholdReachedRef.current = true;
            setThresholdReached(true);
            console.log('[useVideoWatchTime] 80% threshold reached!');
            if (onThresholdReached) {
                onThresholdReached();
            }
        }
    }, [enabled, flushActiveSegment, getCurrentSessionSegments, onThresholdReached, saveWatchTime, syncElapsedPlaybackSeconds, saveOptions.userEmail, saveOptions.videoUrl, saveOptions.videoTitle, saveOptions.category]);

    // 최종 시청 시간 저장 (action: 'update')
    const saveFinalWatchTime = useCallback(async (currentTime: number, duration: number) => {
        if (!enabled) return null;
        flushActiveSegment(duration);
        const actualWatchedTime = getElapsedPlaybackSeconds();
        console.log('[useVideoWatchTime] saveFinalWatchTime called:', {
            currentTime,
            duration,
            actualWatchedTime
        });
        
        if (isNaN(currentTime) || isNaN(duration) || duration <= 0) {
            console.warn('[useVideoWatchTime] Invalid parameters for saveFinalWatchTime:', {
                currentTime,
                duration,
                isNaNTime: isNaN(currentTime),
                isNaNDuration: isNaN(duration),
                durationValid: duration > 0
            });
            return null;
        }

        // Close any tiny tail (<3s) between the last timeupdate and natural playback end.
        if (actualWatchedTime > 0 && sessionSegmentsRef.current.length > 0) {
            const lastSeg = sessionSegmentsRef.current[sessionSegmentsRef.current.length - 1];
            if (currentTime > lastSeg[1] && currentTime - lastSeg[1] <= END_EXTENSION_TOLERANCE_SECONDS) {
                sessionSegmentsRef.current = mergeWatchedSegments(
                    sessionSegmentsRef.current,
                    [[lastSeg[1], currentTime]],
                    duration
                );
            }
        }

        const currentSessionSegments = getCurrentSessionSegments(duration);
        const cumulativeSegments = mergeWatchedSegments(priorSegmentsRef.current, currentSessionSegments, duration);
        const uniqueWatchedSeconds = sumWatchedSegments(cumulativeSegments);
        
        setElapsedPlaybackSeconds(actualWatchedTime);
        if (saveOptions.userEmail && !getVideoAttemptId(saveOptions.userEmail, saveOptions.videoUrl, saveOptions.category)) {
            startVideoAttempt({
                email: saveOptions.userEmail,
                videoUrl: saveOptions.videoUrl,
                videoTitle: saveOptions.videoTitle,
                category: saveOptions.category,
            });
        }
        recordVideoProgress({
            email: saveOptions.userEmail,
            videoUrl: saveOptions.videoUrl,
            videoTitle: saveOptions.videoTitle,
            category: saveOptions.category,
            watchedTime: Math.max(actualWatchedTime, uniqueWatchedSeconds),
            duration,
        });
        console.log('[useVideoWatchTime] Calling saveWatchTime with update action:', {
            actualWatchedTime,
            duration,
            percentage: (actualWatchedTime / duration * 100).toFixed(2) + '%'
        });
        const result = await saveWatchTime(actualWatchedTime, duration, 'update', undefined, {
            watchedSegments: currentSessionSegments,
            lastPosition: actualWatchedTime > 0 || currentTime > 0 ? currentTime : undefined,
        });
        if (result?.thresholdReached && !thresholdReachedRef.current) {
            thresholdReachedRef.current = true;
            setThresholdReached(true);
            if (onThresholdReached) {
                onThresholdReached();
            }
        }
        console.log('[useVideoWatchTime] saveWatchTime result:', result);
        return result;
    }, [enabled, flushActiveSegment, getCurrentSessionSegments, getElapsedPlaybackSeconds, onThresholdReached, saveWatchTime, saveOptions.userEmail, saveOptions.videoUrl, saveOptions.videoTitle, saveOptions.category]);

    const percentage = totalDuration > 0 ? (elapsedPlaybackSeconds / totalDuration) * 100 : 0;

    return {
        trackWatchTime,
        saveFinalWatchTime,
        markPlaybackStarted,
        markPlaybackStopped,
        setPriorWatchedProgress,
        thresholdReached,
        percentage,
        cumulativePercentage,
        elapsedPlaybackSeconds,
        totalDuration,
    };
}

