'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { PblImage } from './pbl-case';

const LENS_DIAMETER = 600;
const LENS_ZOOM = 3;

export type PblImageResolver = (image: PblImage, signal: AbortSignal) => Promise<string>;

export function PblEvidenceViewer({ images, initialImage, resolveImage }: {
    images: readonly PblImage[];
    initialImage: PblImage;
    resolveImage: PblImageResolver;
}) {
    const [active, setActive] = useState(initialImage);
    const [attempt, setAttempt] = useState(0);
    const [url, setUrl] = useState('');
    const [failed, setFailed] = useState(false);
    const [lensOpen, setLensOpen] = useState(false);
    const lensHelp = useId();
    const frame = useRef<HTMLDivElement>(null);
    const imageElement = useRef<HTMLImageElement>(null);
    const lens = useRef<HTMLDivElement>(null);
    const center = useRef<{ x: number; y: number } | null>(null);
    const drag = useRef<{ pointerId: number; x: number; y: number; wasOpen: boolean; moved: boolean } | null>(null);

    const hideLens = useCallback(() => {
        if (lens.current) lens.current.hidden = true;
        center.current = null;
        drag.current = null;
        setLensOpen(false);
    }, []);

    useEffect(() => {
        const request = new AbortController();
        resolveImage(active, request.signal).then(source => {
            if (!request.signal.aborted) setUrl(source);
        }).catch(() => {
            if (!request.signal.aborted) setFailed(true);
        });
        return () => request.abort();
    }, [active, attempt, resolveImage]);

    useEffect(() => {
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && center.current) hideLens();
        };
        window.addEventListener('scroll', hideLens, true);
        window.addEventListener('resize', hideLens);
        window.addEventListener('keydown', closeOnEscape);
        return () => {
            window.removeEventListener('scroll', hideLens, true);
            window.removeEventListener('resize', hideLens);
            window.removeEventListener('keydown', closeOnEscape);
        };
    }, [hideLens]);

    const showLens = (image: HTMLImageElement, clientX: number, clientY: number) => {
        const frameRect = frame.current?.getBoundingClientRect();
        const lensElement = lens.current;
        if (!frameRect || !lensElement || !image.naturalWidth) return;

        const imageRect = image.getBoundingClientRect();
        const x = Math.max(0, Math.min(imageRect.width, clientX - imageRect.left));
        const y = Math.max(0, Math.min(imageRect.height, clientY - imageRect.top));
        const diameter = Math.min(LENS_DIAMETER, frameRect.width, window.innerHeight - 8);
        const radius = diameter / 2;
        const left = Math.max(frameRect.left, Math.min(frameRect.right - diameter, imageRect.left + x - radius));
        const top = Math.max(4, Math.min(window.innerHeight - diameter - 4, imageRect.top + y - radius));

        if (!center.current) setLensOpen(true);
        center.current = { x, y };
        lensElement.style.width = diameter + 'px';
        lensElement.style.height = diameter + 'px';
        lensElement.style.left = left + 'px';
        lensElement.style.top = top + 'px';
        lensElement.style.backgroundSize = imageRect.width * LENS_ZOOM + 'px ' + imageRect.height * LENS_ZOOM + 'px';
        lensElement.style.backgroundPosition = radius - x * LENS_ZOOM + 'px ' + (radius - y * LENS_ZOOM) + 'px';
        lensElement.hidden = false;
    };

    const select = (image: PblImage) => {
        if (image.id === active.id) return;
        hideLens();
        setUrl('');
        setFailed(false);
        setActive(image);
    };

    return (
        <section aria-label="증례 자료" className="min-w-0 rounded-xl border border-slate-200 bg-white p-1.5">
            <div className="flex items-center gap-1.5 pb-1.5 pl-1">
                <h2 className="shrink-0 text-xs font-semibold text-slate-600">증례 자료</h2>
                <div className="flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto p-0.5" role="group" aria-label="자료 선택">
                    {images.map(image => (
                        <button type="button" key={image.id} aria-label={image.title} aria-pressed={image.id === active.id}
                            onClick={() => select(image)}
                            className="shrink-0 whitespace-nowrap rounded-md border border-slate-200 px-1.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 aria-pressed:border-teal-800 aria-pressed:bg-teal-800 aria-pressed:text-white sm:px-2.5">
                            {image.tabLabel ?? image.title}
                        </button>
                    ))}
                </div>
            </div>
            <div ref={frame}
                className={'grid min-h-28 place-items-center rounded-lg bg-slate-50 ' + (lensOpen ? 'touch-none cursor-grab active:cursor-grabbing' : 'touch-pan-y')}
                onPointerDown={event => {
                    const image = imageElement.current;
                    const wasOpen = center.current !== null;
                    if (!image?.naturalWidth || !event.isPrimary || event.button !== 0 || (!wasOpen && event.target !== image)) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, wasOpen, moved: false };
                    showLens(image, event.clientX, event.clientY);
                }}
                onPointerMove={event => {
                    const visit = drag.current;
                    const image = imageElement.current;
                    if (!visit || visit.pointerId !== event.pointerId || !image) return;
                    if (!visit.moved && Math.hypot(event.clientX - visit.x, event.clientY - visit.y) < 4) return;
                    visit.moved = true;
                    showLens(image, event.clientX, event.clientY);
                }}
                onPointerUp={event => {
                    const visit = drag.current;
                    if (!visit || visit.pointerId !== event.pointerId) return;
                    drag.current = null;
                    if (visit.wasOpen && !visit.moved) hideLens();
                }}
                onPointerCancel={event => {
                    if (drag.current?.pointerId === event.pointerId) hideLens();
                }}
                onLostPointerCapture={event => {
                    if (drag.current?.pointerId === event.pointerId) drag.current = null;
                }}>
                {failed ? (
                    <div role="status" className="p-4 text-center text-sm text-slate-700">
                        <p>자료를 불러오지 못했습니다.</p>
                        <button type="button" className="mt-2 font-semibold text-teal-800 underline" onClick={() => { setFailed(false); setUrl(''); setAttempt(count => count + 1); }}>다시 불러오기</button>
                    </div>
                ) : url ? (
                    <>
                        <span id={lensHelp} className="sr-only">
                            한 번 클릭해 확대하고 드래그해서 옮깁니다. 다시 클릭하거나 Esc로 닫습니다. 키보드는 Enter와 방향키를 사용합니다.
                        </span>
                        {/* Signed or local study image, with no remote optimizer cache. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt={active.title} ref={imageElement} tabIndex={0} draggable={false}
                            aria-describedby={lensHelp}
                            className={'block h-auto max-h-[58dvh] w-auto max-w-full select-none object-contain lg:max-h-[calc(100dvh-9rem)] ' + (lensOpen ? '' : 'cursor-zoom-in')}
                            onError={() => { hideLens(); setFailed(true); }}
                            onKeyDown={event => {
                                const image = event.currentTarget;
                                const rect = image.getBoundingClientRect();
                                if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    if (center.current) hideLens();
                                    else showLens(image, rect.left + rect.width / 2, rect.top + rect.height / 2);
                                } else if (center.current && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
                                    event.preventDefault();
                                    const dx = event.key === 'ArrowLeft' ? -18 : event.key === 'ArrowRight' ? 18 : 0;
                                    const dy = event.key === 'ArrowUp' ? -18 : event.key === 'ArrowDown' ? 18 : 0;
                                    showLens(image, rect.left + center.current.x + dx, rect.top + center.current.y + dy);
                                }
                            }} />
                        <div ref={lens} hidden aria-hidden="true" data-pbl-magnifier=""
                            className="pointer-events-none fixed z-[60] rounded-full bg-white bg-no-repeat shadow-xl ring-2 ring-slate-700/60"
                            style={{ backgroundImage: 'url(' + JSON.stringify(url) + ')' }} />
                    </>
                ) : (
                    <p role="status" className="p-4 text-sm text-slate-600">자료를 불러오는 중입니다.</p>
                )}
            </div>
        </section>
    );
}
