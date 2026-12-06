'use client';

import { useEffect, useRef, useState } from 'react';
import { Ellipsis, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { requestLearningExit, trackedLearningFetch } from '@/lib/learning-session';
import { PblCasePlayer } from './PblCasePlayer';
import type { PblImageResolver } from './PblEvidenceViewer';
import { strettaCase } from './pbl-f202-case';
import { usePblCompletion } from './usePblCompletion';

const resolveImage: PblImageResolver = async (image, signal) => {
    const query = new URLSearchParams({ imageName: image.fileName, folder: strettaCase.id });
    const response = await authenticatedFetch('/api/pbl-image-url?' + query, { signal });
    if (!response.ok) throw new Error('PBL image could not be loaded');
    const { url } = await response.json();
    if (typeof url !== 'string' || !url) throw new Error('PBL image URL is missing');
    return url;
};

export interface PblF202PageProps {
    onClose: () => void;
}

export function PblF202Page({ onClose }: PblF202PageProps) {
    const { user } = useAuth();
    const email = user?.email;
    const router = useRouter();
    const [currentStep, setCurrentStep] = useState(1);
    const [userProfile, setUserProfile] = useState<{ position: string; name: string } | null>(null);
    const logCreatedRef = useRef(-1);
    const totalSteps = strettaCase.steps.length;
    const retryCompletionLog = usePblCompletion(email, strettaCase.id, currentStep, totalSteps);

    const handleInitialScreen = async () => {
        if (!(await requestLearningExit())) return;
        onClose();
    };

    const leaveFor = async (destination: string) => {
        if (!(await requestLearningExit())) return;
        if (email) {
            try {
                await trackedLearningFetch('/api/video/watch-time/save-on-logout', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email }),
                    keepalive: true,
                });
            } catch (error) {
                console.error('Error saving watch time:', error);
            }
        }
        if (destination === '/courses/advanced-f2') onClose();
        router.push(destination);
    };

    useEffect(() => {
        setUserProfile(null);
        if (!email) return;
        const request = new AbortController();
        authenticatedFetch('/api/user/profile?email=' + encodeURIComponent(email), { signal: request.signal })
            .then(async response => {
                if (!response.ok) throw new Error('Failed to load user profile');
                const data = await response.json();
                if (!request.signal.aborted) setUserProfile({ position: data.position || '', name: data.name || '' });
            })
            .catch(error => {
                if (!request.signal.aborted) console.error('Error loading user profile:', error);
            });
        return () => request.abort();
    }, [email]);

    useEffect(() => {
        if (!email || !userProfile || currentStep < totalSteps || logCreatedRef.current === retryCompletionLog) return;
        logCreatedRef.current = retryCompletionLog;

        const fileName = [userProfile.position, userProfile.name, strettaCase.id, 'Completed'].join('-');
        const content = [
            'Position: ' + userProfile.position,
            'Name: ' + userProfile.name,
            'Email: ' + email,
            'Category: Advanced course for F2',
            'Section: Problem-Based Learning (PBL) for F2',
            'Case: PBL_F2_02 - refractory GERD 환자의 검사와 치료',
            'Action: PBL Completed',
            'Timestamp: ' + new Date().toISOString(),
            'Date: ' + new Date().toLocaleString('ko-KR'),
        ].join('\n');

        trackedLearningFetch('/api/log/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName, content }),
        })
            .then(response => {
                if (!response.ok) console.error('PBL completion log was not saved');
            })
            .catch(error => console.error('Error creating log file:', error));
    }, [email, userProfile, currentStep, totalSteps, retryCompletionLog]);

    return (
        <PblCasePlayer lesson={strettaCase} currentStep={currentStep}
            onAdvance={() => setCurrentStep(Math.min(currentStep + 1, totalSteps))}
            onExit={handleInitialScreen} resolveImage={resolveImage}
            headerActions={
                <div className="flex shrink-0 items-center gap-2">
                    <details className="relative">
                        <summary aria-label="이동 및 계정 메뉴" className="list-none cursor-pointer rounded-lg border border-slate-700 p-2 hover:bg-slate-800"><Ellipsis aria-hidden="true" className="h-5 w-5" /></summary>
                        <div className="absolute right-0 top-full z-10 mt-2 grid w-36 gap-1 rounded-lg border border-slate-200 bg-white p-1.5 text-sm text-slate-800 shadow-lg">
                            <button type="button" onClick={() => leaveFor('/courses/advanced-f2')} className="rounded-md p-2 text-left hover:bg-slate-100">이전 화면</button>
                            <button type="button" onClick={() => leaveFor('/')} className="rounded-md p-2 text-left hover:bg-slate-100">홈으로</button>
                            <button type="button" onClick={() => window.dispatchEvent(new Event('requestVerifiedLogout'))} className="rounded-md p-2 text-left hover:bg-slate-100">로그아웃</button>
                        </div>
                    </details>
                    <button type="button" onClick={handleInitialScreen} aria-label="닫기" className="rounded-lg border border-slate-700 p-2 hover:bg-slate-800"><X aria-hidden="true" className="h-5 w-5" /></button>
                </div>
            } />
    );
}
