"use client";

import { useEffect, useState, type MouseEvent } from 'react';
import Image from 'next/image';
import { createPortal } from 'react-dom';
import { LENS_DIAMETER, lensViewBox, type PilotGeometry } from '@/lib/egd-f1-pilot';
import EgdF1PilotDrawing from './EgdF1PilotDrawing';
import EgdImageDisplayToggle from './EgdImageDisplayToggle';

import type { EgdAnswerMarker } from '@/lib/egd-rich-document';

type Lens = { left: number; top: number; viewBox: string };

export default function EgdSelectedImageViewer({ imageUrl, imageName, annotation, warning, answerMarker, answerOpened = false, readOnlyGallery = false }: {
    imageUrl: string;
    imageName: string;
    annotation: PilotGeometry | null;
    warning?: string | null;
    answerMarker?: EgdAnswerMarker | null;
    answerOpened?: boolean;
    readOnlyGallery?: boolean;
}) {
    const [size, setSize] = useState<{ width: number; height: number } | null>(null);
    const [shown, setShown] = useState(true);
    const [lens, setLens] = useState<Lens | null>(null);
    const lensOpen = lens !== null;
    useEffect(() => { if (answerMarker) setShown(readOnlyGallery); }, [answerMarker, readOnlyGallery]);
    useEffect(() => {
        if (!lensOpen) return;
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setLens(null);
        };
        window.addEventListener('keydown', closeOnEscape);
        return () => window.removeEventListener('keydown', closeOnEscape);
    }, [lensOpen]);

    function lensAt(event: MouseEvent<SVGSVGElement>): Lens | null {
        const transform = event.currentTarget.getScreenCTM();
        if (!size || !transform) return null;
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
        if (point.x < 0 || point.y < 0 || point.x > size.width || point.y > size.height) return null;
        const displayScale = Math.hypot(transform.a, transform.b);
        if (!displayScale) return null;
        const radius = LENS_DIAMETER / 2;
        return {
            left: Math.max(0, Math.min(window.innerWidth - LENS_DIAMETER, event.clientX - radius)),
            top: Math.max(0, Math.min(window.innerHeight - LENS_DIAMETER, event.clientY - radius)),
            viewBox: lensViewBox(point.x, point.y, displayScale),
        };
    }

    const availableShapes = answerMarker?.shapes ?? annotation?.shapes;
    const visibleShapes = readOnlyGallery ? (shown ? availableShapes : null) : answerMarker?.shapes ?? (!answerOpened && shown ? annotation?.shapes : null);
    const photo = size && <>
        <image href={imageUrl} width={size.width} height={size.height} />
        {visibleShapes?.map(mark => <EgdF1PilotDrawing key={mark.id} mark={mark} {...size} />)}
    </>;

    return <>
        <div className="relative min-h-0 w-full flex-1 overflow-hidden" style={{ containerType: 'size' }}>
            {(readOnlyGallery || (!answerOpened && !answerMarker)) && <EgdImageDisplayToggle size={size} shown={shown && !!availableShapes?.length} disabled={!availableShapes?.length}
                onToggle={() => setShown(value => !value)} />}
            {size ? (
                <svg role="img" aria-label={imageName} viewBox={`0 0 ${size.width} ${size.height}`}
                    className="block h-full w-full cursor-zoom-in"
                    onClick={event => setLens(lensOpen ? null : lensAt(event))}
                    onPointerMove={lensOpen ? event => setLens(lensAt(event)) : undefined}
                    onPointerLeave={lensOpen ? () => setLens(null) : undefined}>
                    {photo}
                </svg>
            ) : (
                <Image src={imageUrl} alt={imageName} className="block h-full w-full object-contain" unoptimized loading="eager" width={0} height={0}
                    onLoad={event => {
                        const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
                        if (width && height) setSize({ width, height });
                    }} />
            )}
            {lens && createPortal(
                <div aria-hidden="true" className="pointer-events-none fixed z-[100] overflow-hidden rounded-full bg-black ring-2 ring-white shadow-lg"
                    style={{ width: LENS_DIAMETER, height: LENS_DIAMETER, left: lens.left, top: lens.top }}>
                    <svg data-egd-magnifier="" viewBox={lens.viewBox} className="block h-full w-full">{photo}</svg>
                </div>,
                document.body
            )}
        </div>
        <p className="mt-2 text-center text-xs text-white/70">사진을 클릭하면 2배 확대경이 켜집니다. 다시 클릭하거나 Esc로 닫습니다.</p>
        {warning && <p role="status" className="mt-1 text-xs text-amber-200">{warning}</p>}
    </>;
}
