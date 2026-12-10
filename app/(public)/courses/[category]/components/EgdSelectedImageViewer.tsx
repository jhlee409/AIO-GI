"use client";

import { useState } from 'react';
import type { PilotGeometry } from '@/lib/egd-f1-pilot';
import EgdF1PilotDrawing from './EgdF1PilotDrawing';

export default function EgdSelectedImageViewer({ imageUrl, imageName, annotation, warning, answerVisible, onEnlarge }: {
    imageUrl: string;
    imageName: string;
    annotation: PilotGeometry | null;
    warning?: string | null;
    answerVisible: boolean;
    onEnlarge: () => void;
}) {
    const [size, setSize] = useState<{ width: number; height: number } | null>(null);
    const [view, setView] = useState({ phase: answerVisible, shown: false });
    const shown = view.phase === answerVisible && view.shown;
    return <>
        <div className="min-h-0 w-full flex-1 cursor-zoom-in" onClick={onEnlarge}>
            {size ? <svg role="img" aria-label={imageName} viewBox={`0 0 ${size.width} ${size.height}`} className="h-full w-full">
                <image href={imageUrl} width={size.width} height={size.height} />
                {shown && annotation?.shapes.map(mark => <EgdF1PilotDrawing key={mark.id} mark={mark} color="#ef4444" {...size} />)}
            </svg> : <img src={imageUrl} alt={imageName} className="h-full w-full object-contain" onLoad={event => {
                const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
                if (width && height) setSize({ width, height });
            }} />}
        </div>
        <button type="button" aria-pressed={shown} disabled={!annotation?.shapes.length}
            className="mt-2 rounded border border-white/30 px-3 py-1.5 text-sm text-white disabled:opacity-50"
            onClick={() => setView({ phase: answerVisible, shown: !shown })}>{shown ? '표시 숨기기' : '표시보기'}</button>
        <p className="mt-2 text-center text-xs text-white/70">사진을 클릭하면 원본을 크게 봅니다.</p>
        {warning && <p role="status" className="mt-1 text-xs text-amber-200">{warning}</p>}
    </>;
}
