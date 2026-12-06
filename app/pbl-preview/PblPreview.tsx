'use client';

import { useCallback, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { PblCasePlayer } from '@/components/pbl/PblCasePlayer';
import type { PblCase } from '@/components/pbl/pbl-case';
import type { PblImageResolver } from '@/components/pbl/PblEvidenceViewer';

export function PblPreview({ lesson, revision }: { lesson: PblCase; revision?: string | null }) {
    const [currentStep, setCurrentStep] = useState(1);
    const [attempt, setAttempt] = useState(0);
    const caseNumber = lesson.id.slice(-2);
    const resolveLocalImage: PblImageResolver = useCallback(async image => revision
        ? '/api/pbl-f2?' + new URLSearchParams({ case: caseNumber, revision, image: image.id })
        : '/pbl-preview/' + caseNumber + '/images/' + image.id, [caseNumber, revision]);
    return (
        <PblCasePlayer key={attempt} lesson={lesson} currentStep={currentStep}
            onAdvance={() => setCurrentStep(Math.min(currentStep + 1, lesson.steps.length))}
            resolveImage={resolveLocalImage} preview
            headerActions={<div className="flex shrink-0 items-center gap-2">
                <Link href="/pbl-preview" className="rounded-lg border border-slate-700 px-2 py-2 text-xs font-semibold hover:bg-slate-800 sm:px-3">증례 목록</Link>
                {currentStep > 1 && <button type="button" onClick={() => { setCurrentStep(1); setAttempt(count => count + 1); }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2 py-2 text-xs font-semibold hover:bg-slate-800 sm:px-3">
                    <RotateCcw aria-hidden="true" className="h-4 w-4" /> 처음부터
                </button>}
            </div>} />
    );
}
