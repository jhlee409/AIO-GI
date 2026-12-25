'use client';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';

interface Props {
    cases: readonly string[];
    currentCase: string | null;
    displayName?: (code: string) => string;
    busy: boolean;
    onSelect: (imageName: string) => void;
    onClose: () => void;
}

export default function EgdCaseNavigation({ cases, currentCase, displayName = code => code, busy, onSelect, onClose }: Props) {
    const index = currentCase === null ? -1 : cases.indexOf(currentCase);
    const previous = index > 0 ? cases[index - 1] : null;
    const next = index >= 0 && index < cases.length - 1 ? cases[index + 1] : null;
    const control = 'flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg border border-white/20 px-3 text-sm text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-30';

    return (
        <nav aria-label="증례 이동" aria-busy={busy}
            className="flex flex-none items-center gap-2 border-b border-white/15 bg-black px-4 py-2">
            <button type="button" aria-label="이전 증례" title={previous ? `이전 증례: ${displayName(previous)}` : '첫 번째 증례입니다'}
                disabled={busy || !previous} onClick={() => previous && onSelect(previous)} className={control}>
                <ChevronLeft aria-hidden="true" className="h-5 w-5" /><span>이전</span>
            </button>
            <div className="min-w-0 flex-1 text-center text-white" aria-live="polite" aria-atomic="true">
                <p className="truncate text-sm font-semibold">{currentCase ? displayName(currentCase) : '증례'}</p>
                <p className="text-xs text-white/60">{index >= 0 ? index + 1 : 0} / {cases.length}</p>
            </div>
            <button type="button" aria-label="다음 증례" title={next ? `다음 증례: ${displayName(next)}` : '마지막 증례입니다'}
                disabled={busy || !next} onClick={() => next && onSelect(next)} className={control}>
                <span>다음</span><ChevronRight aria-hidden="true" className="h-5 w-5" />
            </button>
            <button type="button" aria-label="마침 — 증례 목록으로" title="증례 목록으로 돌아가기"
                disabled={busy} onClick={onClose} className={control + ' ml-1'}>
                <X aria-hidden="true" className="h-5 w-5" /><span className="sr-only">마침</span>
            </button>
        </nav>
    );
}
