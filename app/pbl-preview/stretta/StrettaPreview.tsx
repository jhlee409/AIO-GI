'use client';

import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { PblCasePlayer } from '@/components/pbl/PblCasePlayer';
import type { PblImageResolver } from '@/components/pbl/PblEvidenceViewer';
import { strettaCase } from '@/components/pbl/pbl-f202-case';

const resolveLocalImage: PblImageResolver = async image => '/pbl-preview/stretta/images/' + image.id;

export function StrettaPreview() {
    const [currentStep, setCurrentStep] = useState(1);
    const [attempt, setAttempt] = useState(0);
    return (
        <PblCasePlayer key={attempt} lesson={strettaCase} currentStep={currentStep}
            onAdvance={() => setCurrentStep(Math.min(currentStep + 1, strettaCase.steps.length))}
            resolveImage={resolveLocalImage} preview
            headerActions={currentStep > 1 && <button type="button" onClick={() => { setCurrentStep(1); setAttempt(count => count + 1); }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 px-2 py-2 text-xs font-semibold hover:bg-slate-800 sm:px-3">
                <RotateCcw aria-hidden="true" className="h-4 w-4" /> 처음부터
            </button>} />
    );
}
