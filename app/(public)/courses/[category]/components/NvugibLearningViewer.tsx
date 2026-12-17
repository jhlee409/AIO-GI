'use client';

import { useEffect, useRef, useState, type Ref, type SyntheticEvent } from 'react';
import { X } from 'lucide-react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import type { EgdRichNode } from '@/lib/egd-rich-document';
import EgdRichDocument from './EgdRichDocument';
import FullScreenVideoPlayer, { type FullScreenVideoPlayerRef } from './FullScreenVideoPlayer';

interface LearningMaterials {
    content: EgdRichNode[];
    previewUrl: string | null;
    videoUrl: string;
}

interface Props {
    materialId: string;
    title?: string;
    kind?: 'case' | 'lecture';
    playerRef: Ref<FullScreenVideoPlayerRef>;
    userEmail?: string | null;
    userPosition?: string;
    userName?: string;
    userHospital?: string;
    onClose: () => void;
    onNeedMoreSpace?: () => void;
}

export default function NvugibLearningViewer({
    materialId, title = materialId, kind = 'case', playerRef, userEmail, userPosition, userName, userHospital, onClose, onNeedMoreSpace,
}: Props) {
    const isLecture = kind === 'lecture';
    const materialLabel = isLecture ? '강의' : '증례';
    const previewRef = useRef<HTMLVideoElement>(null);
    const [materials, setMaterials] = useState<LearningMaterials | null>(null);
    const [error, setError] = useState('');
    const [previewError, setPreviewError] = useState(false);
    const [started, setStarted] = useState(false);
    const [loadAttempt, setLoadAttempt] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        async function load() {
            try {
                const response = await authenticatedFetch(`/api/nvugib-case?${kind}=${encodeURIComponent(materialId)}`, {
                    signal: controller.signal,
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || '학습 자료를 불러올 수 없습니다.');
                if (!controller.signal.aborted) setMaterials(data);
            } catch (error) {
                if (!controller.signal.aborted) setError(error instanceof Error ? error.message : '학습 자료를 불러올 수 없습니다.');
            }
        }
        void load();
        return () => controller.abort();
    }, [kind, materialId, loadAttempt]);

    const fitMainVideo = (event: SyntheticEvent<HTMLElement>) => {
        const video = event.target;
        if (!(video instanceof HTMLVideoElement) || !video.videoHeight || window.innerWidth < 1280) return;
        const area = video.parentElement;
        // With the old player height, this is the width required by the unscaled picture.
        if (area && area.clientHeight * video.videoWidth / video.videoHeight > area.clientWidth + 2) {
            onNeedMoreSpace?.();
        }
    };

    const start = () => {
        previewRef.current?.pause();
        setStarted(true);
    };
    const retry = () => {
        setError('');
        setMaterials(null);
        setPreviewError(false);
        setLoadAttempt(value => value + 1);
    };

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto xl:flex-row xl:overflow-hidden" data-nvugib-kind={kind} data-nvugib-material={materialId}>
            <section className="flex shrink-0 flex-col gap-3 rounded-lg bg-slate-50 p-3 xl:w-[clamp(260px,24%,340px)] xl:overflow-hidden" aria-label={`${materialLabel} 설명 및 사전 영상`}>
                <h2 className="shrink-0 text-lg font-semibold text-slate-900">{title}</h2>
                {error ? (
                    <div role="alert" className="space-y-3 text-sm text-red-700">
                        <p>{error}</p>
                        <button type="button" onClick={retry} className="rounded border border-slate-300 bg-white px-3 py-2 text-slate-900">다시 시도</button>
                    </div>
                ) : !materials ? (
                    <p role="status" className="text-sm text-slate-600">학습 자료를 불러오는 중…</p>
                ) : (
                    <>
                        <div className="min-h-0 rounded-md bg-slate-900 px-3 py-2 xl:overflow-y-auto">
                            <EgdRichDocument content={materials.content} fallback="아래 진행 버튼을 눌러 전체 강의를 시청하세요." />
                        </div>
                        {materials.previewUrl && (
                            <video ref={previewRef} src={materials.previewUrl} autoPlay={!started} loop={!started} muted playsInline controls preload="auto"
                                aria-label="사전 영상" className="max-h-[36vh] w-full shrink-0 rounded-md bg-black object-contain" onError={() => setPreviewError(true)} />
                        )}
                        {previewError && <p role="alert" className="text-sm text-red-700">사전 영상 재생에 실패했습니다.</p>}
                        <button type="button" onClick={start} disabled={started}
                            className="shrink-0 rounded-md bg-blue-700 px-4 py-3 font-semibold text-white hover:bg-blue-600 disabled:bg-slate-400">
                            {started ? `전체 ${materialLabel} 시청` : '진행'}
                        </button>
                    </>
                )}
            </section>
            <section className="relative flex min-h-[360px] min-w-0 flex-1 flex-col overflow-hidden rounded-lg bg-black xl:min-h-0" aria-label={`전체 ${materialLabel} 동영상`} onLoadedMetadataCapture={fitMainVideo}>
                {materials && (
                    <div className="min-h-0 flex-1" inert={!started}>
                        <FullScreenVideoPlayer ref={playerRef} isOpen videoUrl={materials.videoUrl} autoPlay={started}
                            userEmail={started ? userEmail : null} userPosition={userPosition} userName={userName} userHospital={userHospital}
                            videoTitle={title} category="Advanced course for F1" completionMode="percentage"
                            onClose={onClose} onEnded={onClose} />
                    </div>
                )}
                {!started && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black">
                        <button type="button" title={`${materialLabel} 닫기`} aria-label={`${materialLabel} 닫기`} onClick={onClose}
                            className="absolute right-4 top-4 z-10 rounded-full bg-white/90 p-2 text-gray-800 hover:bg-white">
                            <X className="size-6" />
                        </button>
                        <p className="rounded bg-black/65 px-4 py-2 text-center text-sm text-white">
                            {materials ? `왼쪽의 진행 버튼을 누르면 전체 ${materialLabel} 동영상이 재생됩니다.` : `전체 ${materialLabel} 동영상`}
                        </p>
                    </div>
                )}
            </section>
        </div>
    );
}
