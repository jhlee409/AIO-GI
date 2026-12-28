/**
 * Custom Video Player Component
 * Video player with custom controls: play, pause, stop, progress bar
 * 
 * 다른 화면에서도 동일한 재생 동작이 필요하면 이 컴포넌트를 사용하세요.
 */
'use client';

import { useRef, useState, useEffect, useImperativeHandle, forwardRef } from 'react';
import { Play, Pause, Square, Maximize2, Minimize2, ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight, RotateCcw, X } from 'lucide-react';
import { useVideoWatchTime } from '@/lib/hooks/useVideoWatchTime';
import { getErrorDetails } from '@/lib/error-handler';
import { getLearningAuthToken } from '@/lib/learning-session';
import type { WatchedSegment } from '@/lib/report-watch-time';

export interface CustomVideoPlayerRef {
    saveWatchTime: () => Promise<void>;
    pauseVideo: () => void;
    allowAnotherSave: () => void;
}

interface CustomVideoPlayerProps {
    videoUrl: string;
    autoPlay?: boolean;
    onPlay?: () => void;
    onEnded?: () => void;
    onClose?: () => void; // 종료 시 호출되는 콜백
    // 시청 시간 추적 관련 props
    userEmail?: string | null;
    userPosition?: string;
    userName?: string;
    userHospital?: string;
    videoTitle?: string;
    category?: string;
    inline?: boolean;
    onThresholdReached?: () => void;
}

const CustomVideoPlayer = forwardRef<CustomVideoPlayerRef, CustomVideoPlayerProps>(({ 
    videoUrl,
    autoPlay = false,
    onPlay, 
    onEnded,
    userEmail,
    userPosition,
    userName,
    userHospital,
    videoTitle,
    category,
    inline = false,
    onThresholdReached
}, ref) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [, setIsVideoReady] = useState(false);
    const [volume, setVolume] = useState(1); // 0.0 ~ 1.0
    const userPausedRef = useRef<boolean>(false); // 사용자가 의도적으로 일시정지했는지 추적
    const hasUserInteractedRef = useRef<boolean>(false);
    const pendingResumePositionRef = useRef<number | null>(null);
    const [resumeBanner, setResumeBanner] = useState<{ position: number; percentage: number } | null>(null);

    const shouldTrackWatchTime = Boolean(userEmail);
    
    // 디버깅 로그
    useEffect(() => {
        if (videoTitle && category) {
            console.log('[CustomVideoPlayer] Video tracking check:', {
                videoTitle,
                category,
                shouldTrackWatchTime,
                userEmail,
                userPosition,
                userName
            });
        }
    }, [videoTitle, category, shouldTrackWatchTime, userEmail, userPosition, userName]);
    const {
        trackWatchTime,
        saveFinalWatchTime,
        markPlaybackStarted,
        markPlaybackStopped,
        setPriorWatchedProgress,
        thresholdReached,
        cumulativePercentage,
    } = useVideoWatchTime({
        userEmail,
        userPosition,
        userName,
        userHospital,
        videoUrl,
        videoTitle,
        category,
        onThresholdReached,
        enabled: shouldTrackWatchTime,
    });

    // trackWatchTime과 saveFinalWatchTime을 ref로 저장하여 useEffect dependency 문제 방지
    const trackWatchTimeRef = useRef(trackWatchTime);
    const saveFinalWatchTimeRef = useRef(saveFinalWatchTime);
    const markPlaybackStartedRef = useRef(markPlaybackStarted);
    const markPlaybackStoppedRef = useRef(markPlaybackStopped);
    const setPriorWatchedProgressRef = useRef(setPriorWatchedProgress);
    const playbackInfoRef = useRef({ onEnded, videoTitle, category });

    // 한 세션(= 같은 videoUrl 마운트 사이클)당 'final' 저장을 1회로 제한하기 위한 플래그.
    // Why: X 버튼·메뉴 변경·자연 종료·언마운트 cleanup 등 여러 경로가 모두 저장을 시도하여
    // 같은 watchedTime으로 'final' 레코드가 중복 생성되는 문제를 막는다.
    const hasSavedFinalRef = useRef(false);

    useEffect(() => {
        trackWatchTimeRef.current = trackWatchTime;
        saveFinalWatchTimeRef.current = saveFinalWatchTime;
        markPlaybackStartedRef.current = markPlaybackStarted;
        markPlaybackStoppedRef.current = markPlaybackStopped;
        setPriorWatchedProgressRef.current = setPriorWatchedProgress;
        playbackInfoRef.current = { onEnded, videoTitle, category };
    }, [trackWatchTime, saveFinalWatchTime, markPlaybackStarted, markPlaybackStopped, setPriorWatchedProgress, onEnded, videoTitle, category]);

    // 새 동영상이 로드되면(즉 새 세션이 시작되면) 저장 플래그 및 이어보기 상태 리셋
    useEffect(() => {
        hasSavedFinalRef.current = false;
        hasUserInteractedRef.current = false;
        pendingResumePositionRef.current = null;
        setResumeBanner(null);
    }, [videoUrl]);

    // 이전 시청 구간 및 이어보기 위치 조회 (분할 시청 누적 + 이어보기)
    useEffect(() => {
        if (!shouldTrackWatchTime || !videoUrl || !videoTitle || !category) return;
        const controller = new AbortController();
        let active = true;

        (async () => {
            try {
                const token = await getLearningAuthToken();
                if (!token || !active) return;
                const params = new URLSearchParams({ videoUrl, videoTitle, category });
                const response = await fetch(`/api/video/watch-time?${params.toString()}`, {
                    method: 'GET',
                    headers: { Authorization: `Bearer ${token}` },
                    signal: controller.signal,
                    cache: 'no-store',
                });
                if (!response.ok || !active) return;
                const data = await response.json() as {
                    resumePosition?: number;
                    watchedSegments?: WatchedSegment[];
                    duration?: number;
                    uniquePercentage?: number;
                    alreadyCompleted?: boolean;
                };
                if (!active) return;

                setPriorWatchedProgressRef.current(
                    Array.isArray(data.watchedSegments) ? data.watchedSegments : [],
                    typeof data.duration === 'number' ? data.duration : undefined,
                    typeof data.uniquePercentage === 'number' ? data.uniquePercentage : 0,
                    Boolean(data.alreadyCompleted)
                );

                const resumePos = typeof data.resumePosition === 'number' ? data.resumePosition : 0;
                const pct = typeof data.uniquePercentage === 'number' ? Math.floor(data.uniquePercentage) : 0;
                if (resumePos > 0 && !hasUserInteractedRef.current) {
                    const video = videoRef.current;
                    if (video && video.readyState >= HTMLMediaElement.HAVE_METADATA &&
                        Number.isFinite(video.duration) && video.duration > 0 &&
                        resumePos < video.duration - 2 && video.currentTime < 3) {
                        video.currentTime = resumePos;
                        setCurrentTime(resumePos);
                        setResumeBanner({ position: resumePos, percentage: pct });
                    } else if (!video || video.currentTime < 3) {
                        pendingResumePositionRef.current = resumePos;
                        setResumeBanner({ position: resumePos, percentage: pct });
                    }
                }
            } catch (error) {
                if ((error as { name?: string })?.name !== 'AbortError') {
                    console.warn('[CustomVideoPlayer] Failed to load previous watch progress:', error);
                }
            }
        })();

        return () => {
            active = false;
            controller.abort();
        };
    }, [shouldTrackWatchTime, videoUrl, videoTitle, category]);

    // 부모 컴포넌트에서 saveWatchTime을 호출할 수 있도록 ref 노출
    useImperativeHandle(ref, () => ({
        allowAnotherSave: () => { hasSavedFinalRef.current = false; },
        pauseVideo: () => {
            userPausedRef.current = true;
            videoRef.current?.pause();
        },
        saveWatchTime: async () => {
            console.log('[CustomVideoPlayer] saveWatchTime called via ref:', {
                shouldTrackWatchTime,
                videoTitle,
                category,
                hasVideo: !!videoRef.current,
                hasSaveFunction: !!saveFinalWatchTimeRef.current
            });
            
            if (shouldTrackWatchTime) {
                if (hasSavedFinalRef.current) {
                    console.log('[CustomVideoPlayer] Already saved this session, skipping ref save');
                    return;
                }
                const video = videoRef.current;
                if (video && saveFinalWatchTimeRef.current) {
                    const finalTime = video.currentTime;
                    const finalDuration = video.duration;
                    console.log('[CustomVideoPlayer] Saving via ref:', {
                        finalTime,
                        finalDuration,
                        percentage: finalDuration > 0 ? (finalTime / finalDuration * 100).toFixed(2) + '%' : 'N/A'
                    });
                    if (!isNaN(finalTime) && !isNaN(finalDuration) && finalDuration > 0) {
                        markPlaybackStoppedRef.current();
                        hasSavedFinalRef.current = true;
                        await saveFinalWatchTimeRef.current(finalTime, finalDuration);
                    } else {
                        console.warn('[CustomVideoPlayer] Invalid time values in ref save:', {
                            finalTime,
                            finalDuration
                        });
                    }
                } else {
                    console.warn('[CustomVideoPlayer] Cannot save via ref:', {
                        hasVideo: !!video,
                        hasSaveFunction: !!saveFinalWatchTimeRef.current
                    });
                }
            } else {
                console.warn('[CustomVideoPlayer] Watch time tracking disabled for this video, skipping save');
            }
        }
    }), [shouldTrackWatchTime, videoTitle, category]);

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;

        // Reset states when video URL changes
        setIsLoading(true);
        setIsVideoReady(false);
        setIsPlaying(false);
        userPausedRef.current = false; // 비디오 변경 시 리셋
        
        // Pause and reset video when URL changes
        video.pause();
        video.currentTime = 0;

        const updateTime = () => {
            const current = video.currentTime;
            const total = video.duration;
            setCurrentTime(current);
            
            if (shouldTrackWatchTime && !isNaN(current) && !isNaN(total) && total > 0) {
                trackWatchTimeRef.current(current, total);
            }
        };
        const handleLoadedData = () => {
            // First frame is fully loaded with full quality
            setIsVideoReady(true);
            setIsLoading(false);
        };
        const handleLoadedMetadata = () => {
            setDuration(video.duration);
            const pendingResume = pendingResumePositionRef.current;
            if (pendingResume !== null && pendingResume > 0 && !hasUserInteractedRef.current &&
                Number.isFinite(video.duration) && video.duration > 0 && pendingResume < video.duration - 2) {
                video.currentTime = pendingResume;
                setCurrentTime(pendingResume);
                pendingResumePositionRef.current = null;
            }
        };
        const handleCanPlay = () => {
            // Video can start playing with better quality
            setIsVideoReady(true);
            setIsLoading(false);
        };
        const handlePlay = () => {
            userPausedRef.current = false; // 재생 중이면 사용자가 일시정지하지 않음
            if (video.currentTime === 0 && hasSavedFinalRef.current) {
                hasSavedFinalRef.current = false;
            }
            setIsPlaying(true);
            // 동영상 재생 중임을 localStorage에 저장 (자동 로그아웃 방지)
            if (typeof window !== 'undefined') {
                localStorage.setItem('isVideoPlaying', 'true');
            }
        };
        const handlePlaying = () => {
            if (!video.paused && !video.ended) {
                markPlaybackStartedRef.current();
            }
        };
        const handlePause = () => {
            markPlaybackStoppedRef.current();
            setIsPlaying(false);
            
            // 사용자가 의도적으로 일시정지하지 않은 경우에만 자동 재생
            if (!userPausedRef.current) {
                const video = videoRef.current;
                if (video && !video.ended) {
                    // 약간의 지연 후 재생 재개 (브라우저의 기본 동작 완료 후)
                    setTimeout(() => {
                        if (video && !video.ended && video.paused && !userPausedRef.current) {
                            video.play().catch(err => {
                                // 재생 실패는 무시
                                console.log('Video auto-play prevented:', err);
                            });
                        }
                    }, 100);
                } else {
                    // 동영상이 종료되었거나 일시정지된 경우 localStorage 업데이트
                    if (typeof window !== 'undefined') {
                        localStorage.setItem('isVideoPlaying', 'false');
                    }
                }
            } else {
                // 사용자가 의도적으로 일시정지한 경우
                if (typeof window !== 'undefined') {
                    localStorage.setItem('isVideoPlaying', 'false');
                }
            }
        };
        const handleWaiting = () => {
            markPlaybackStoppedRef.current();
        };
        const handleSeeking = () => {
            markPlaybackStoppedRef.current();
        };
        const handleSeeked = () => {
            if (!video.paused && !video.ended && video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
                markPlaybackStartedRef.current();
            }
        };
        const handleEnded = async () => {
            markPlaybackStoppedRef.current();
            setIsPlaying(false);
            const finalTime = video.currentTime;
            const finalDuration = video.duration;
            
            // 동영상 종료 시 localStorage 업데이트
            if (typeof window !== 'undefined') {
                localStorage.setItem('isVideoPlaying', 'false');
            }
            
            if (shouldTrackWatchTime && saveFinalWatchTimeRef.current && !isNaN(finalTime) && !isNaN(finalDuration) && finalDuration > 0 && !hasSavedFinalRef.current) {
                hasSavedFinalRef.current = true;
                await saveFinalWatchTimeRef.current(finalTime, finalDuration);
            }
            
            setCurrentTime(0);
            // Call onEnded callback if provided
            playbackInfoRef.current.onEnded?.();
        };

        video.addEventListener('timeupdate', updateTime);
        video.addEventListener('loadedmetadata', handleLoadedMetadata);
        video.addEventListener('loadeddata', handleLoadedData);
        video.addEventListener('canplay', handleCanPlay);
        video.addEventListener('play', handlePlay);
        video.addEventListener('playing', handlePlaying);
        video.addEventListener('pause', handlePause);
        video.addEventListener('waiting', handleWaiting);
        video.addEventListener('seeking', handleSeeking);
        video.addEventListener('seeked', handleSeeked);
        video.addEventListener('ended', handleEnded);

        // 최종 시청 시간 저장 함수 (외부에서 호출 가능)
        const saveFinalTime = () => {
            console.log('[CustomVideoPlayer] saveFinalTime called:', {
                shouldTrackWatchTime,
                videoTitle: playbackInfoRef.current.videoTitle,
                category: playbackInfoRef.current.category,
                currentTime: video.currentTime,
                duration: video.duration,
                hasSaveFunction: !!saveFinalWatchTimeRef.current,
                alreadySaved: hasSavedFinalRef.current
            });

            if (hasSavedFinalRef.current) {
                console.log('[CustomVideoPlayer] Already saved this session, skipping saveFinalTime');
                return;
            }

            if (shouldTrackWatchTime && saveFinalWatchTimeRef.current) {
                markPlaybackStoppedRef.current();
                const finalTime = video.currentTime;
                const finalDuration = video.duration;

                if (!isNaN(finalTime) && !isNaN(finalDuration) && finalDuration > 0) {
                    hasSavedFinalRef.current = true;
                    console.log('[CustomVideoPlayer] Calling saveFinalWatchTime:', {
                        finalTime,
                        finalDuration,
                        percentage: (finalTime / finalDuration * 100).toFixed(2) + '%'
                    });
                    saveFinalWatchTimeRef.current(finalTime, finalDuration);
                } else {
                    console.warn('[CustomVideoPlayer] Invalid time values:', {
                        finalTime,
                        finalDuration,
                        isNaNTime: isNaN(finalTime),
                        isNaNDuration: isNaN(finalDuration),
                        durationValid: finalDuration > 0
                    });
                }
            } else {
                console.warn('[CustomVideoPlayer] Not saving watch time:', {
                    shouldTrackWatchTime,
                    hasSaveFunction: !!saveFinalWatchTimeRef.current
                });
            }
        };

        // beforeunload 이벤트로 페이지 이동 시 최종 시청 시간 저장
        const handleBeforeUnload = () => {
            saveFinalTime();
        };
        window.addEventListener('beforeunload', handleBeforeUnload);

        return () => {
            // 컴포넌트 언마운트 시 최종 시청 시간 저장
            saveFinalTime();
            window.removeEventListener('beforeunload', handleBeforeUnload);

            // 동영상 플레이어가 언마운트될 때 localStorage 정리
            if (typeof window !== 'undefined') {
                localStorage.setItem('isVideoPlaying', 'false');
            }

            video.removeEventListener('timeupdate', updateTime);
            video.removeEventListener('loadedmetadata', handleLoadedMetadata);
            video.removeEventListener('loadeddata', handleLoadedData);
            video.removeEventListener('canplay', handleCanPlay);
            video.removeEventListener('play', handlePlay);
            video.removeEventListener('playing', handlePlaying);
            video.removeEventListener('pause', handlePause);
            video.removeEventListener('waiting', handleWaiting);
            video.removeEventListener('seeking', handleSeeking);
            video.removeEventListener('seeked', handleSeeked);
            video.removeEventListener('ended', handleEnded);
        };
        // NOTE: 의도적으로 dependency를 videoUrl과 shouldTrackWatchTime으로만 제한합니다.
        // 시청 시간 함수와 종료 콜백은 ref로 최신 값을 사용하여 재생 중 리스너 재등록을 피합니다.
    }, [videoUrl, shouldTrackWatchTime]);

    // Opened by an explicit Proceed action. Existing players still start paused.
    useEffect(() => {
        if (autoPlay && videoRef.current) {
            void videoRef.current.play().catch(() => {
                // The ordinary Play control remains available if the browser blocks autoplay.
            });
        }
    }, [autoPlay, videoUrl]);

    // 볼륨 상태를 실제 비디오 엘리먼트에 반영
    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        video.volume = volume;
    }, [volume]);

    const handlePlayPause = async () => {
        const video = videoRef.current;
        if (!video) return;

        if (isPlaying) {
            userPausedRef.current = true; // 사용자가 의도적으로 일시정지
            video.pause();
        } else {
            userPausedRef.current = false; // 사용자가 재생 시작
            // Call onPlay callback if provided (for logging) - call before play attempt
            if (onPlay && !isPlaying) {
                onPlay();
            }

            // Try to play immediately
            try {
                const playPromise = video.play();
                
                // If play() returns a promise, wait for it
                if (playPromise !== undefined) {
                    await playPromise;
                }
            } catch (error) {
                const errorDetails = getErrorDetails(error);
                // If play fails, wait for video to be ready and try again
                if (errorDetails.name === 'NotAllowedError' || errorDetails.name === 'NotSupportedError') {
                    console.error('Playback not allowed:', error);
                    return;
                }

                // For other errors (like AbortError or network issues), wait for video to load
                if (video.readyState < 2) {
                    // Wait for at least some data to be loaded
                    try {
                        await new Promise<void>((resolve, reject) => {
                            const timeout = setTimeout(() => {
                                video.removeEventListener('canplay', handleCanPlay);
                                video.removeEventListener('error', handleError);
                                reject(new Error('Video loading timeout'));
                            }, 5000); // 5 second timeout

                            const handleCanPlay = () => {
                                clearTimeout(timeout);
                                video.removeEventListener('canplay', handleCanPlay);
                                video.removeEventListener('error', handleError);
                                resolve();
                            };

                            const handleError = () => {
                                clearTimeout(timeout);
                                video.removeEventListener('canplay', handleCanPlay);
                                video.removeEventListener('error', handleError);
                                reject(new Error('Video loading error'));
                            };

                            // If already ready, resolve immediately
                            if (video.readyState >= 2) {
                                clearTimeout(timeout);
                                resolve();
                            } else {
                                video.addEventListener('canplay', handleCanPlay);
                                video.addEventListener('error', handleError);
                            }
                        });

                        // Try to play again after video is ready
                        try {
                            await video.play();
                        } catch (retryError) {
                            if (getErrorDetails(retryError).name !== 'AbortError') {
                                console.error('Error playing video after loading:', retryError);
                            }
                        }
                    } catch (waitError) {
                        console.error('Error waiting for video to be ready:', waitError);
                    }
                } else {
                    // Video has some data, try playing again
                    try {
                        await video.play();
                    } catch (retryError) {
                        if (getErrorDetails(retryError).name !== 'AbortError') {
                            console.error('Error retrying video play:', retryError);
                        }
                    }
                }
            }
        }
    };

    // 동영상 화면 클릭으로 재생 / 일시정지 토글
    const handleVideoClick = async () => {
        await handlePlayPause();
    };

    const saveCurrentWatchTimeBeforeReset = async () => {
        const video = videoRef.current;
        if (!video || hasSavedFinalRef.current || !shouldTrackWatchTime || !saveFinalWatchTimeRef.current) {
            return;
        }

        const finalTime = video.currentTime;
        const finalDuration = video.duration;
        if (!isNaN(finalTime) && !isNaN(finalDuration) && finalDuration > 0) {
            markPlaybackStoppedRef.current();
            hasSavedFinalRef.current = true;
            await saveFinalWatchTimeRef.current(finalTime, finalDuration);
        }
    };

    const handleStop = async () => {
        const video = videoRef.current;
        if (!video) return;

        await saveCurrentWatchTimeBeforeReset();
        userPausedRef.current = true; // 사용자가 의도적으로 정지
        video.pause();
        video.currentTime = 0;
        setIsPlaying(false);
    };

    const handleStartFromBeginning = () => {
        const video = videoRef.current;
        hasUserInteractedRef.current = true;
        pendingResumePositionRef.current = null;
        setResumeBanner(null);
        if (!video) return;
        video.currentTime = 0;
        setCurrentTime(0);
    };

    const handleProgressChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const video = videoRef.current;
        if (!video) return;

        hasUserInteractedRef.current = true;
        pendingResumePositionRef.current = null;
        const newTime = (parseFloat(e.target.value) / 100) * duration;
        video.currentTime = newTime;
        setCurrentTime(newTime);
    };

    const handleSeek = (seconds: number) => {
        const video = videoRef.current;
        if (!video) return;

        hasUserInteractedRef.current = true;
        pendingResumePositionRef.current = null;
        const maxTime = isNaN(video.duration) || !isFinite(video.duration) ? Infinity : video.duration;
        const newTime = Math.max(0, Math.min(maxTime, video.currentTime + seconds));
        video.currentTime = newTime;
        setCurrentTime(newTime);
    };

    const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const newVolume = parseFloat(e.target.value);
        setVolume(newVolume);
        const video = videoRef.current;
        if (video) {
            video.volume = newVolume;
        }
    };

    const formatTime = (seconds: number) => {
        if (isNaN(seconds)) return '0:00';
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    };

    const progressPercentage = duration > 0 ? (currentTime / duration) * 100 : 0;

    const handleFullscreenToggle = async () => {
        if (!containerRef.current) return;
        try {
            if (isFullscreen) {
                await document.exitFullscreen();
            } else {
                await containerRef.current.requestFullscreen();
            }
        } catch (err) {
            console.error('Fullscreen error:', err);
        }
    };

    useEffect(() => {
        const handleFullscreenChange = () => {
            setIsFullscreen(!!document.fullscreenElement);
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
    }, []);

    return (
        <div 
            ref={containerRef} 
            className={`bg-black overflow-hidden h-full flex flex-col ${isFullscreen ? 'min-h-screen rounded-none' : 'rounded-lg'}`}
        >
            {/* Video Element */}
            <div 
                className={`flex items-center justify-center bg-black overflow-hidden ${isFullscreen ? 'flex-1 min-h-0' : ''}`}
                style={isFullscreen ? undefined : inline
                    ? { width: '100%', aspectRatio: '16 / 9', maxHeight: 600 }
                    : { height: '900px' }}
                onMouseLeave={() => {
                    // 마우스가 영역 밖으로 나가도 재생 유지
                    const video = videoRef.current;
                    if (video && !video.paused && !video.ended) {
                        // 재생 중이면 계속 재생 유지
                        // pause 이벤트가 발생하면 handlePause에서 처리
                    }
                }}
            >
                <video
                    ref={videoRef}
                    src={videoUrl}
                    className={`object-contain ${isFullscreen ? 'w-full h-full max-w-full max-h-full' : ''}`}
                    preload="auto"
                    playsInline
                    onClick={handleVideoClick}
                    style={isFullscreen ? undefined : { 
                        maxWidth: '100%', 
                        maxHeight: '100%', 
                        width: 'auto', 
                        height: inline ? '100%' : '900px'
                    }}
                >
                    Your browser does not support the video tag.
                </video>
            </div>

            {/* 이어보기 안내 배너 */}
            {resumeBanner && (
                <div className="bg-blue-950/90 border-t border-blue-800/70 px-3 py-1.5 flex items-center justify-between gap-2 text-xs text-blue-100">
                    <span>
                        이전 시청 위치({formatTime(resumeBanner.position)}
                        {resumeBanner.percentage > 0 ? ` · 누적 ${resumeBanner.percentage}%` : ''})에서 이어봅니다.
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            onClick={handleStartFromBeginning}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-700 hover:bg-blue-600 text-white font-medium transition"
                        >
                            <RotateCcw className="w-3 h-3" />
                            처음부터 보기
                        </button>
                        <button
                            type="button"
                            onClick={() => setResumeBanner(null)}
                            className="p-0.5 rounded text-blue-200 hover:text-white hover:bg-blue-900 transition"
                            aria-label="이어보기 안내 닫기"
                            title="닫기"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            )}

            {/* Custom Controls */}
            <div className="bg-gray-900 p-2">
                {/* 상단: 재생 위치 바 + 시간 표시 */}
                <div className="mb-2">
                    <input
                        type="range"
                        min="0"
                        max="100"
                        value={progressPercentage}
                        onChange={handleProgressChange}
                        className="w-full h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer slider"
                        title="재생 위치"
                        style={{
                            background: `linear-gradient(to right, #3b82f6 0%, #3b82f6 ${progressPercentage}%, #374151 ${progressPercentage}%, #374151 100%)`
                        }}
                    />
                    <div className="flex justify-between items-center text-xs text-gray-400 mt-0.5">
                        <span>{formatTime(currentTime)}</span>
                        {shouldTrackWatchTime && (cumulativePercentage > 0 || thresholdReached) && (
                            <span className={thresholdReached || cumulativePercentage >= 80 ? 'text-emerald-400 font-medium' : 'text-blue-300'}>
                                {thresholdReached || cumulativePercentage >= 80
                                    ? `이수 완료 (누적 ${Math.min(100, Math.floor(cumulativePercentage))}%)`
                                    : `누적 시청 ${Math.min(100, Math.floor(cumulativePercentage))}%`}
                            </span>
                        )}
                        <span>{formatTime(duration)}</span>
                    </div>
                </div>

                {/* 하단: 재생/정지 + 볼륨 조절 */}
                <div className="flex items-center justify-between space-x-4">
                    {/* Control Buttons */}
                    <div className="flex items-center space-x-3">
                        <button
                            onClick={() => handleSeek(-10)}
                            className="flex items-center justify-center w-9 h-9 bg-gray-700 text-white rounded-full hover:bg-gray-600 transition"
                            aria-label="10초 뒤로"
                            title="10초 뒤로"
                        >
                            <ChevronsLeft className="w-4 h-4" />
                        </button>
                        <button
                            onClick={() => handleSeek(-5)}
                            className="flex items-center justify-center w-9 h-9 bg-gray-700 text-white rounded-full hover:bg-gray-600 transition"
                            aria-label="5초 뒤로"
                            title="5초 뒤로"
                        >
                            <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                            onClick={handlePlayPause}
                            className="flex items-center justify-center w-9 h-9 bg-blue-600 text-white rounded-full hover:bg-blue-700 transition"
                            aria-label={isPlaying ? '일시정지' : '재생'}
                            title={isPlaying ? '일시정지' : '재생'}
                        >
                            {isPlaying ? (
                                <Pause className="w-4 h-4" />
                            ) : (
                                <Play className="w-4 h-4 ml-0.5" />
                            )}
                        </button>
                        <button
                            onClick={() => handleSeek(5)}
                            className="flex items-center justify-center w-9 h-9 bg-gray-700 text-white rounded-full hover:bg-gray-600 transition"
                            aria-label="5초 앞으로"
                            title="5초 앞으로"
                        >
                            <ChevronRight className="w-4 h-4" />
                        </button>
                        <button
                            onClick={() => handleSeek(10)}
                            className="flex items-center justify-center w-9 h-9 bg-gray-700 text-white rounded-full hover:bg-gray-600 transition"
                            aria-label="10초 앞으로"
                            title="10초 앞으로"
                        >
                            <ChevronsRight className="w-4 h-4" />
                        </button>
                        <button
                            onClick={handleStop}
                            className="flex items-center justify-center w-9 h-9 bg-gray-700 text-white rounded-full hover:bg-gray-600 transition"
                            aria-label="정지"
                            title="정지"
                        >
                            <Square className="w-3.5 h-3.5" />
                        </button>
                        <button
                            onClick={handleFullscreenToggle}
                            className="flex items-center justify-center w-9 h-9 bg-gray-700 text-white rounded-full hover:bg-gray-600 transition"
                            aria-label={isFullscreen ? '전체 화면 해제' : '전체 화면'}
                            title={isFullscreen ? '전체 화면 해제' : '전체 화면'}
                        >
                            {isFullscreen ? (
                                <Minimize2 className="w-4 h-4" />
                            ) : (
                                <Maximize2 className="w-4 h-4" />
                            )}
                        </button>
                    </div>

                    {/* Volume Control */}
                    <div className="flex items-center space-x-2 text-xs text-gray-300" title="볼륨 조절">
                        <span className="whitespace-nowrap">볼륨</span>
                        <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={volume}
                            onChange={handleVolumeChange}
                            className="w-32 h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer slider"
                            title="볼륨 조절"
                        />
                    </div>
                </div>

                {isLoading && (
                    <div className="text-center text-gray-400 text-xs mt-1">
                        동영상을 불러오는 중...
                    </div>
                )}
            </div>

            <style jsx>{`
                .slider::-webkit-slider-thumb {
                    appearance: none;
                    width: 12px;
                    height: 12px;
                    border-radius: 50%;
                    background: #3b82f6;
                    cursor: pointer;
                }

                .slider::-moz-range-thumb {
                    width: 12px;
                    height: 12px;
                    border-radius: 50%;
                    background: #3b82f6;
                    cursor: pointer;
                    border: none;
                }
            `}</style>
        </div>
    );
});

CustomVideoPlayer.displayName = 'CustomVideoPlayer';

export default CustomVideoPlayer;

