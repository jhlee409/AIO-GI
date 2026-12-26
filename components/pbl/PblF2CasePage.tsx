'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Ellipsis, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { requestLearningExit, trackedLearningFetch } from '@/lib/learning-session';
import { PblCasePlayer } from './PblCasePlayer';
import type { PblImageResolver } from './PblEvidenceViewer';
import type { PblCase } from './pbl-case';
import { usePblCompletion } from './usePblCompletion';

export interface PblF2CasePageProps {
    onClose: () => void;
}

type PublishedLesson = {
    lesson: PblCase & { logTitle: string };
    revision: string | null;
    local: boolean;
};

export function PblF2CasePage({ caseNumber, onClose }: PblF2CasePageProps & { caseNumber: string }) {
    const [resource, setResource] = useState<PublishedLesson | null>(null);
    const [error, setError] = useState('');
    useEffect(() => {
        const request = new AbortController();
        setResource(null);
        setError('');
        authenticatedFetch('/api/pbl-f2?case=' + encodeURIComponent(caseNumber), { signal: request.signal, cache: 'no-store' })
            .then(async response => {
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || '증례를 불러오지 못했습니다.');
                if (!request.signal.aborted) setResource(data);
            })
            .catch(reason => { if (!request.signal.aborted) setError(reason.message); });
        return () => request.abort();
    }, [caseNumber]);
    if (!resource) return <div className="rounded-xl bg-slate-50 p-5 text-slate-800">
        <p role={error ? 'alert' : 'status'}>{error || '증례를 불러오는 중입니다.'}</p>
        <button type="button" onClick={() => onClose()} className="mt-3 rounded-lg border px-3 py-2">증례 목록으로</button>
    </div>;
    return <PblLesson key={resource.lesson.id} {...resource} onClose={onClose} />;
}

function PblLesson({ lesson, revision, local, onClose }: PblF2CasePageProps & PublishedLesson) {
    const { user } = useAuth();
    const email = user?.email;
    const router = useRouter();
    const [currentStep, setCurrentStep] = useState(1);
    const [userProfile, setUserProfile] = useState<{ position: string; name: string } | null>(null);
    const logCreatedRef = useRef(-1);
    const totalSteps = lesson.steps.length;
    const attemptId = useRef<string>(globalThis.crypto.randomUUID());
    const advancing = useRef(false);
    const [progressError, setProgressError] = useState('');
    const [progressReady, setProgressReady] = useState(!email);
    const recordStep = useCallback(async (step: number) => {
        if (!email) return;
        const response = await authenticatedFetch('/api/pbl-progress', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ caseNumber: lesson.id.slice(-2), revision, attemptId: attemptId.current, step }),
        });
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || '증례 진행을 저장하지 못했습니다.');
    }, [email, lesson.id, revision]);
    useEffect(() => {
        let current = true;
        recordStep(1).then(() => { if (current) setProgressReady(true); })
            .catch(reason => { if (current) setProgressError(reason.message); });
        return () => { current = false; };
    }, [recordStep]);
    async function advance() {
        if (advancing.current) return;
        advancing.current = true; setProgressError('');
        try {
            if (!progressReady) { await recordStep(1); setProgressReady(true); }
            const next = Math.min(currentStep + 1, totalSteps);
            await recordStep(next);
            setCurrentStep(next);
        } catch (reason) {
            setProgressError(reason instanceof Error ? reason.message : '증례 진행을 확인하지 못했습니다.');
        } finally { advancing.current = false; }
    }
    const retryCompletionLog = usePblCompletion(email, lesson.id, currentStep, totalSteps);
    const resolveImage: PblImageResolver = useCallback(async (image, signal) => {
        if (revision) {
            const endpoint = '/api/pbl-f2?' + new URLSearchParams({ case: lesson.id.slice(-2), revision, image: image.id });
            if (local) return endpoint;
            const response = await authenticatedFetch(endpoint, { signal });
            if (!response.ok) throw new Error('PBL image could not be loaded');
            const { url } = await response.json();
            return url;
        }
        const request = (imageName: string) => authenticatedFetch(
            '/api/pbl-image-url?' + new URLSearchParams({ imageName, folder: lesson.id }), { signal },
        );
        let response = await request(image.fileName);
        if (response.status === 404 && image.localFile && image.localFile !== image.fileName) {
            response = await request(image.localFile);
        }
        if (!response.ok) throw new Error('PBL image could not be loaded');
        const { url } = await response.json();
        if (typeof url !== 'string' || !url) throw new Error('PBL image URL is missing');
        return url;
    }, [lesson.id, revision, local]);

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
        if (!email || !userProfile || !progressReady || currentStep < totalSteps || logCreatedRef.current === retryCompletionLog) return;
        logCreatedRef.current = retryCompletionLog;

        const fileName = [userProfile.position, userProfile.name, lesson.id, 'Completed'].join('-');
        const content = [
            'Position: ' + userProfile.position,
            'Name: ' + userProfile.name,
            'Email: ' + email,
            'Category: Advanced course for F2',
            'Section: Problem-Based Learning (PBL) for F2',
            'Case: ' + lesson.id + ' - ' + lesson.logTitle,
            'Action: PBL Completed',
            'Timestamp: ' + new Date().toISOString(),
            'Date: ' + new Date().toLocaleString('ko-KR'),
        ].join('\n');

        trackedLearningFetch('/api/log/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fileName, content, pblAttemptId: attemptId.current }),
        })
            .then(response => {
                if (!response.ok) console.error('PBL completion log was not saved');
            })
            .catch(error => console.error('Error creating log file:', error));
    }, [email, userProfile, lesson, currentStep, totalSteps, retryCompletionLog, progressReady]);

    return (
        <PblCasePlayer lesson={lesson} currentStep={currentStep}
            onAdvance={() => void advance()}
            onExit={handleInitialScreen} resolveImage={resolveImage}
            headerActions={
                <div className="flex shrink-0 items-center gap-2">
                    {progressError && <span role="alert" className="text-sm text-red-200">{progressError}</span>}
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
