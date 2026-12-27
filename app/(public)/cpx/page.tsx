/**
 * CPX Page
 * CPX 환자 병력청취 훈련 프로그램 페이지
 */
'use client';

import { trackedLearningFetch } from '@/lib/learning-session';

import React, { useState, useEffect, useRef } from 'react';
import { Send, X, Mic, MicOff, Volume2, Loader2, MessageSquare } from 'lucide-react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { useAuth } from '@/components/AuthProvider';
import { useCpxCaseFlow } from '@/lib/hooks/useCpxCaseFlow';
import {
    getNextPatientOutputMode,
    getNextPatientOutputModeLabel,
    isPatientTtsMode,
    PatientOutputMode,
    shouldSpeakPatientMessage,
    shouldShowPatientText,
} from '@/lib/cpx-patient-output-mode';
import { isLikelyBrowserAutoplayBlock } from '@/lib/cpx-tts';
import { CPX_RECORDING_MAX_SECONDS, decodeCpxRecording } from '@/lib/cpx-audio';
import { isCpxDysphagiaPilot } from '@/lib/cpx-dysphagia';
import { isCpx07CaseId, isStructuredCpxCaseId } from '@/lib/cpx-case';
import { CpxHematemesisFeedback } from '@/components/CpxHematemesisFeedback';
import type { CpxFeedbackItem, CpxInterviewMessage, CpxInterviewReply } from '@/lib/cpx-interview';

interface CpxItem {
    id: string;
    title: string;
    filename: string;
}

const cpxItems: CpxItem[] = [
    {
        id: 'cpx_01',
        title: 'CPX_01_dysphagia',
        filename: 'CPX_amc_01_dysphagia_M69.xlsx',
    },
    {
        id: 'cpx_02',
        title: 'CPX_02_jaundice',
        filename: 'CPX_amc_02_jaundice_M_63.xlsx',
    },
    {
        id: 'cpx_03',
        title: 'CPX_03_Indigestion',
        filename: 'CPX_amc_03_Indigestion_F_52.xlsx',
    },
    {
        id: 'cpx_04',
        title: 'CPX_04_hematochezia',
        filename: 'CPX_amc_04_hematochezia_F_48.xlsx',
    },
    {
        id: 'cpx_05',
        title: 'CPX_05_abdominal_pain',
        filename: 'CPX_amc_05_abdominal_pain_F_58.xlsx',
    },
    {
        id: 'cpx_06',
        title: 'CPX_06_conspitation',
        filename: 'CPX_amc_06_conspitation_F_26.xlsx',
    },
    {
        id: 'cpx_07',
        title: 'CPX_07_hematemesis',
        filename: 'CPX_amc_07_hematemesis_M50.xlsx',
    },
    {
        id: 'cpx_08',
        title: 'CPX_08_diarrhea',
        filename: 'CPX_amc_08_diarrhea_F_35.xlsx',
    },
    {
        id: 'cpx_09',
        title: 'CPX_09_vomiting',
        filename: 'CPX_amc_09_vomiting_F_55.xlsx',
    },
    {
        id: 'cpx_10',
        title: 'CPX_10_epigastric_pain',
        filename: 'CPX_amc_10_epigastric_pain_M73.xlsx',
    },
];

type ChatMessage = CpxInterviewMessage;

const SILENCE_AUTO_STOP_MS = 1800;
const STRUCTURED_CPX_SILENCE_AUTO_STOP_MS = 1300;
const MIN_RECORDING_BEFORE_AUTO_STOP_MS = 900;
const RECORDING_VOLUME_THRESHOLD = 0.025;
const MAX_INITIAL_SILENCE_MS = 5000;
const CPX_MIN_VALID_QUESTIONS = 10;
const cpxFeedbackLabels = {
    covered: '확인함',
    partial: '일부 확인함',
    missed: '빠짐',
    uncertain: '판정 보류',
} satisfies Record<CpxFeedbackItem['status'], string>;

export default function CpxPage() {
    const { user } = useAuth();

    // 공통 인증 체크 함수
    const checkAuth = (): boolean => {
        if (!user) {
            alert('로그인을 먼저 시행해 주십시오');
            return false;
        }
        return true;
    };
    const [selectedItem, setSelectedItem] = useState<string | null>(null);
    const [showChat, setShowChat] = useState(false);
    const [scenario, setScenario] = useState<string>('');
    const [loadingScenario, setLoadingScenario] = useState(false);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [inputMessage, setInputMessage] = useState('');
    const [loadingChat, setLoadingChat] = useState(false);
    const [chatEnded, setChatEnded] = useState(false);
    const [practiceFeedback, setPracticeFeedback] = useState<CpxFeedbackItem[] | null>(null);
    const [loadingFeedback, setLoadingFeedback] = useState(false);
    const [interviewNotice, setInterviewNotice] = useState('');
    const [validQuestionCount, setValidQuestionCount] = useState(0);
    const [completionSaveState, setCompletionSaveState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'preview'>('idle');
    const [completionSaveMessage, setCompletionSaveMessage] = useState('');
    const [autoSendFirstMessage, setAutoSendFirstMessage] = useState(false);
    const [userProfile, setUserProfile] = useState<{ position: string; name: string } | null>(null);
    const [isRecording, setIsRecording] = useState(false);
    const [isTranscribing, setIsTranscribing] = useState(false);
    const [isRecordingSupported, setIsRecordingSupported] = useState(false);
    const [recordingNotice, setRecordingNotice] = useState('');
    const [ttsLoadingMessageIndex, setTtsLoadingMessageIndex] = useState<number | null>(null);
    const [speakingMessageIndex, setSpeakingMessageIndex] = useState<number | null>(null);
    const [patientAudioNotice, setPatientAudioNotice] = useState('');
    const [patientTextFallbackIndex, setPatientTextFallbackIndex] = useState<number | null>(null);
    const [patientOutputMode, setPatientOutputMode] = useState<PatientOutputMode>('text');
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const messagesContainerRef = useRef<HTMLDivElement>(null);
    const latestPatientReplyRef = useRef<HTMLDivElement>(null);
    const practiceFeedbackRef = useRef<HTMLElement>(null);
    const patientAudioRef = useRef<HTMLAudioElement | null>(null);
    const patientSpeechRequestRef = useRef<AbortController | null>(null);
    const preparedPatientReplyRef = useRef<{ caseId: string; messageIndex: number; preparationId: string } | null>(null);
    const interviewRequestRef = useRef<AbortController | null>(null);
    const feedbackRequestRef = useRef<AbortController | null>(null);
    const scenarioRequestRef = useRef<AbortController | null>(null);
    const cpxAttemptIdRef = useRef<string>('');
    const patientAudioUrlRef = useRef<string | null>(null);
    const autoPlayedPatientMessageRef = useRef<string | null>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const mediaStreamRef = useRef<MediaStream | null>(null);
    const audioChunksRef = useRef<Blob[]>([]);
    const recordingLimitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const audioContextRef = useRef<AudioContext | null>(null);
    const silenceMonitorFrameRef = useRef<number | null>(null);
    const recordingStartedAtRef = useRef<number>(0);
    const lastSpeechAtRef = useRef<number>(0);
    const hasDetectedSpeechRef = useRef(false);

    const selectedContent = selectedItem 
        ? cpxItems.find(item => item.id === selectedItem)
        : null;
    const cpxCaseFlow = useCpxCaseFlow(selectedItem);
    const dysphagiaPilot = isCpxDysphagiaPilot(selectedItem);
    const structuredInterview = isStructuredCpxCaseId(selectedItem);
    const hematemesisInterview = isCpx07CaseId(selectedItem);
    const isPatientTtsEnabled = cpxCaseFlow.canUsePatientOutputToggle;
    const patientVoiceMode = isPatientTtsMode(patientOutputMode);
    const nextPatientOutputModeLabel = getNextPatientOutputModeLabel(patientOutputMode);
    const patientMessages = messages.filter(message => message.role === 'assistant');
    const closingQuestion = patientMessages.findLast(message => message.closing)?.closing;
    const canStartClosing = validQuestionCount >= CPX_MIN_VALID_QUESTIONS;
    const remainingQuestionsForClosing = Math.max(0, CPX_MIN_VALID_QUESTIONS - validQuestionCount);
    const feedbackItemsToReview = practiceFeedback?.filter(item => item.status !== 'covered');

    const releasePatientAudio = () => {
        if (patientAudioRef.current) {
            patientAudioRef.current.pause();
            patientAudioRef.current.src = '';
            patientAudioRef.current.onended = null;
            patientAudioRef.current.onerror = null;
            patientAudioRef.current = null;
        }

        if (patientAudioUrlRef.current) {
            URL.revokeObjectURL(patientAudioUrlRef.current);
            patientAudioUrlRef.current = null;
        }
    };

    const stopPatientSpeech = () => {
        patientSpeechRequestRef.current?.abort();
        patientSpeechRequestRef.current = null;
        releasePatientAudio();
        setSpeakingMessageIndex(null);
        setTtsLoadingMessageIndex(null);
    };

    // Extract case number from item id (e.g., 'cpx_01' -> '01')
    const getCaseNumber = (itemId: string) => {
        const match = itemId.match(/\d+/);
        return match ? match[0] : '';
    };

    const stopMediaStream = () => {
        mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
    };

    const stopSilenceMonitor = () => {
        if (silenceMonitorFrameRef.current !== null) {
            cancelAnimationFrame(silenceMonitorFrameRef.current);
            silenceMonitorFrameRef.current = null;
        }

        if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
            void audioContextRef.current.close();
        }
        audioContextRef.current = null;
    };

    const stopRecording = () => {
        if (recordingLimitRef.current !== null) {
            clearTimeout(recordingLimitRef.current);
            recordingLimitRef.current = null;
        }
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
        }
        setIsRecording(false);
    };

    const getPreferredAudioMimeType = () => {
        if (typeof MediaRecorder === 'undefined') return '';

        const candidates = [
            'audio/webm;codecs=opus',
            'audio/webm',
            'audio/mp4',
            'audio/ogg;codecs=opus',
        ];

        return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || '';
    };

    const transcribeAudioBlob = async (audioBlob: Blob) => {
        if (!hasDetectedSpeechRef.current) {
            setRecordingNotice('음성이 감지되지 않았습니다. 마이크 버튼을 누르고 질문을 말씀해주세요.');
            return;
        }

        if (audioBlob.size === 0) {
            alert('녹음된 음성이 없습니다. 다시 시도해주세요.');
            return;
        }

        setIsTranscribing(true);

        try {
            const formData = new FormData();
            const pcm = await decodeCpxRecording(audioBlob);
            formData.append('audio', pcm, 'cpx-recording.wav');
            if (selectedItem) {
                formData.append('caseId', selectedItem);
            }

            const response = await authenticatedFetch('/api/cpx/transcribe', {
                method: 'POST',
                body: formData,
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || `음성 인식에 실패했습니다. (${response.status})`);
            }

            const data = await response.json();
            const transcript = typeof data.text === 'string' ? data.text.trim() : '';

            if (!transcript) {
                alert('음성을 인식하지 못했습니다. 다시 시도해주세요.');
                return;
            }

            setInputMessage(prev => prev ? `${prev} ${transcript}` : transcript);
            requestAnimationFrame(() => {
                inputRef.current?.focus({ preventScroll: true });
            });
        } catch (error) {
            console.error('Error transcribing audio:', error);
            const detail = error instanceof Error && error.message;
            alert(detail ? `음성 인식 중 오류가 발생했습니다: ${detail}` : '음성 인식 중 오류가 발생했습니다.');
        } finally {
            setIsTranscribing(false);
        }
    };

    // Check if recording is supported
    useEffect(() => {
        if (typeof window !== 'undefined') {
            setIsRecordingSupported(
                typeof MediaRecorder !== 'undefined' &&
                !!navigator.mediaDevices?.getUserMedia
            );
        }

        return () => {
            releasePatientAudio();
            stopSilenceMonitor();
            stopRecording();
            stopMediaStream();
        };
    }, []);

    const startSilenceMonitor = (stream: MediaStream) => {
        stopSilenceMonitor();

        const audioWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
        const AudioContextClass = window.AudioContext || audioWindow.webkitAudioContext;
        if (!AudioContextClass) return;

        const audioContext = new AudioContextClass();
        const analyser = audioContext.createAnalyser();
        const source = audioContext.createMediaStreamSource(stream);

        analyser.fftSize = 2048;
        const samples = new Uint8Array(analyser.fftSize);
        source.connect(analyser);
        audioContextRef.current = audioContext;
        recordingStartedAtRef.current = performance.now();
        lastSpeechAtRef.current = recordingStartedAtRef.current;
        hasDetectedSpeechRef.current = false;

        const monitor = () => {
            analyser.getByteTimeDomainData(samples);

            let sumSquares = 0;
            for (const sample of samples) {
                const normalized = (sample - 128) / 128;
                sumSquares += normalized * normalized;
            }

            const rms = Math.sqrt(sumSquares / samples.length);
            const now = performance.now();

            const volumeThreshold = dysphagiaPilot ? 0.012 : RECORDING_VOLUME_THRESHOLD;
            if (rms > volumeThreshold) {
                hasDetectedSpeechRef.current = true;
                lastSpeechAtRef.current = now;
            }

            const hasPassedMinimumDuration = now - recordingStartedAtRef.current > MIN_RECORDING_BEFORE_AUTO_STOP_MS;
            const silenceLimit = structuredInterview ? STRUCTURED_CPX_SILENCE_AUTO_STOP_MS : SILENCE_AUTO_STOP_MS;
            const hasBeenSilentLongEnough = now - lastSpeechAtRef.current > silenceLimit;

            if (
                hasDetectedSpeechRef.current &&
                hasPassedMinimumDuration &&
                hasBeenSilentLongEnough &&
                mediaRecorderRef.current?.state === 'recording'
            ) {
                stopRecording();
                return;
            }

            if (
                !hasDetectedSpeechRef.current &&
                now - recordingStartedAtRef.current > MAX_INITIAL_SILENCE_MS &&
                mediaRecorderRef.current?.state === 'recording'
            ) {
                stopRecording();
                return;
            }

            silenceMonitorFrameRef.current = requestAnimationFrame(monitor);
        };

        silenceMonitorFrameRef.current = requestAnimationFrame(monitor);
    };

    // Start/stop recording for transcription
    const toggleRecording = async () => {
        if (!isRecordingSupported) {
            alert('이 브라우저는 마이크 녹음을 지원하지 않습니다. 최신 Chrome 또는 Edge 브라우저를 사용해주세요.');
            return;
        }

        if (isRecording) {
            stopRecording();
            return;
        }

        try {
            if (dysphagiaPilot) stopPatientSpeech();
            audioChunksRef.current = [];
            setRecordingNotice('');
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                },
            });
            mediaStreamRef.current = stream;

            const mimeType = getPreferredAudioMimeType();
            const recorder = mimeType
                ? new MediaRecorder(stream, { mimeType })
                : new MediaRecorder(stream);

            recorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    audioChunksRef.current.push(event.data);
                }
            };

            recorder.onerror = (event) => {
                console.error('MediaRecorder error:', event);
                if (recordingLimitRef.current !== null) {
                    clearTimeout(recordingLimitRef.current);
                    recordingLimitRef.current = null;
                }
                setIsRecording(false);
                stopSilenceMonitor();
                stopMediaStream();
                alert('녹음 중 오류가 발생했습니다. 다시 시도해주세요.');
            };

            recorder.onstop = () => {
                if (recordingLimitRef.current !== null) {
                    clearTimeout(recordingLimitRef.current);
                    recordingLimitRef.current = null;
                }
                stopSilenceMonitor();
                const recordingType = recorder.mimeType || mimeType || 'audio/webm';
                const audioBlob = new Blob(audioChunksRef.current, { type: recordingType });
                audioChunksRef.current = [];
                stopMediaStream();
                void transcribeAudioBlob(audioBlob);
            };

            mediaRecorderRef.current = recorder;
            recorder.start();
            recordingLimitRef.current = setTimeout(() => {
                setRecordingNotice('90초 녹음이 끝났습니다. 질문을 더 하시려면 다시 녹음해 주세요.');
                stopRecording();
            }, CPX_RECORDING_MAX_SECONDS * 1000);
            setIsRecording(true);
            startSilenceMonitor(stream);
        } catch (error) {
            console.error('Error starting audio recording:', error);
            if (recordingLimitRef.current !== null) {
                clearTimeout(recordingLimitRef.current);
                recordingLimitRef.current = null;
            }
            setIsRecording(false);
            stopSilenceMonitor();
            stopMediaStream();
            if (error instanceof DOMException && error.name === 'NotAllowedError') {
                alert('마이크 권한이 필요합니다. 브라우저 설정에서 마이크 권한을 허용해주세요.');
            } else {
                const detail = error instanceof Error && error.message;
                alert(detail ? `마이크 녹음을 시작할 수 없습니다: ${detail}` : '마이크 녹음을 시작할 수 없습니다.');
            }
        }
    };

    // Load user profile
    useEffect(() => {
        const loadUserProfile = async () => {
            if (!user?.email) {
                setUserProfile(null);
                return;
            }

            try {
                const response = await authenticatedFetch(`/api/user/profile?email=${encodeURIComponent(user.email)}`);
                if (response.ok) {
                    const data = await response.json();
                    setUserProfile({
                        position: data.position || '',
                        name: data.name || '',
                    });
                } else {
                    console.error('Failed to load user profile');
                    setUserProfile(null);
                }
            } catch (error) {
                console.error('Error loading user profile:', error);
                setUserProfile(null);
            }
        };

        loadUserProfile();
    }, [user]);

    // Auto-start chat when item is selected and reset when item changes
    useEffect(() => {
        stopPatientSpeech();
        preparedPatientReplyRef.current = null;
        scenarioRequestRef.current?.abort();
        scenarioRequestRef.current = null;
        setLoadingScenario(false);
        interviewRequestRef.current?.abort();
        feedbackRequestRef.current?.abort();
        interviewRequestRef.current = null;
        feedbackRequestRef.current = null;
        setLoadingChat(false);
        setLoadingFeedback(false);
        setPracticeFeedback(null);
        setInterviewNotice('');
        setValidQuestionCount(0);
        setCompletionSaveState('idle');
        setCompletionSaveMessage('');
        if (selectedItem) {
            cpxAttemptIdRef.current = globalThis.crypto?.randomUUID?.()
                ?? '00000000-0000-4000-8000-' + String(Date.now()).padStart(12, '0').slice(-12);
            // Reset all chat state when item changes
            setShowChat(true);
            setMessages([]);
            setChatEnded(false);
            setInputMessage('');
            setScenario('');
            setAutoSendFirstMessage(cpxCaseFlow.shouldAutoSendFirstQuestion);
            setPatientAudioNotice('');
            setPatientTextFallbackIndex(null);
            setPatientOutputMode(cpxCaseFlow.initialPatientOutputMode);
            autoPlayedPatientMessageRef.current = null;
            // Load scenario when item changes
            loadScenario();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedItem]);

    const saveCpxCompletionLog = async (caseItemId: string, attemptId: string) => {
        if (!user?.email) return;
        if (!userProfile?.position || !userProfile?.name) {
            setCompletionSaveState('preview');
            setCompletionSaveMessage('관리자/미리보기 계정에는 학습 수료 기록이 생성되지 않습니다.');
            return;
        }
        setCompletionSaveState('saving');
        setCompletionSaveMessage('');
        try {
            const caseNumber = getCaseNumber(caseItemId);
            const fileName = `${userProfile.position}-${userProfile.name}-CPX_${caseNumber}`;
            const logContent = `Position: ${userProfile.position}
Name: ${userProfile.name}
Email: ${user.email}
Category: CPX 환자 병력청취 훈련 프로그램
Case: CPX_${caseNumber}
Action: CPX Completed
Timestamp: ${new Date().toISOString()}
Date: ${new Date().toLocaleString('ko-KR')}`;

            const response = await trackedLearningFetch('/api/log/create', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    fileName,
                    content: logContent,
                    cpxAttemptId: attemptId,
                }),
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                throw new Error(typeof errData.error === 'string' ? errData.error : 'CPX 수료 기록 저장에 실패했습니다.');
            }
            setCompletionSaveState('saved');
            setCompletionSaveMessage('수료 기록이 정상적으로 저장되었습니다.');
        } catch (error) {
            console.error('Error saving CPX completion log:', error);
            setCompletionSaveState('error');
            setCompletionSaveMessage(
                error instanceof Error && error.message
                    ? error.message
                    : 'CPX 수료 기록 저장에 실패했습니다. 아래 버튼으로 다시 시도해 주세요.'
            );
        }
    };

    // Auto-send first message when scenario is loaded
    useEffect(() => {
        if (autoSendFirstMessage && scenario && scenario.trim() !== '' && !loadingScenario && messages.length === 0 && !loadingChat) {
            setAutoSendFirstMessage(false);
            const firstMessage = '어떤 문제로 방문하시게 되었나요?';
            const controller = new AbortController();
            interviewRequestRef.current = controller;
            
            // 메시지를 자동으로 전송
            const sendFirstMessage = async () => {
                if (controller.signal.aborted) return;
                const userMessage: ChatMessage = {
                    role: 'user',
                    content: firstMessage,
                };

                const newMessages = [userMessage];
                setMessages(newMessages);
                setInputMessage('');
                setLoadingChat(true);

                try {
                    const response = await authenticatedFetch('/api/cpx/chat', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({
                            messages: newMessages,
                            scenario: scenario,
                        }),
                        signal: controller.signal,
                    });

                    if (!response.ok) {
                        const errorData = await response.json().catch(() => ({}));
                        console.error('API Error:', errorData);
                        throw new Error(errorData.error || `Failed to get response (${response.status})`);
                    }

                    const data = await response.json();
                    if (controller.signal.aborted) return;
                    const assistantMessage: ChatMessage = {
                        role: 'assistant',
                        content: data.message,
                    };

                    setMessages([...newMessages, assistantMessage]);
                    
                    if (data.isEnded) {
                        setChatEnded(true);
                    }
                } catch (error) {
                    if (controller.signal.aborted) return;
                    setMessages([]);
                    setInputMessage(firstMessage);
                    console.error('Error sending message:', error);
                    const detail = error instanceof Error && error.message;
                    alert(detail ? `메시지를 보내는 중 오류가 발생했습니다: ${detail}` : '메시지를 보내는 중 오류가 발생했습니다.');
                } finally {
                    if (interviewRequestRef.current === controller) {
                        interviewRequestRef.current = null;
                        setLoadingChat(false);
                        requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
                    }
                }
            };

            setTimeout(() => {
                sendFirstMessage();
            }, 100);
        }
    }, [autoSendFirstMessage, scenario, loadingScenario, messages.length, loadingChat]);

    // Focus input when chat is ready
    useEffect(() => {
        if (showChat && !loadingScenario && !loadingChat && inputRef.current && !autoSendFirstMessage) {
            inputRef.current.focus({ preventScroll: true });
        }
    }, [showChat, loadingScenario, loadingChat, autoSendFirstMessage]);

    useEffect(() => {
        const container = messagesContainerRef.current;
        const target = practiceFeedbackRef.current ?? latestPatientReplyRef.current;
        if (container && target) {
            const inset = parseFloat(getComputedStyle(container).paddingTop) || 0;
            container.scrollTop += target.getBoundingClientRect().top - container.getBoundingClientRect().top - inset;
        }
    }, [messages, chatEnded, loadingFeedback, practiceFeedback, patientOutputMode, interviewNotice]);

    const loadScenario = async () => {
        if (!selectedItem) return;
        if (structuredInterview) {
            const greeting = cpxCaseFlow.initialAssistantMessage;
            setMessages(greeting ? [{ role: 'assistant', content: greeting }] : []);
            return;
        }

        const controller = new AbortController();
        scenarioRequestRef.current = controller;
        setLoadingScenario(true);
        try {
            const caseNumber = getCaseNumber(selectedItem);
            const response = await authenticatedFetch(`/api/cpx/docx-content?caseNumber=${caseNumber}`, { signal: controller.signal });
            
            if (!response.ok) {
                throw new Error('Failed to load scenario');
            }

            const data = await response.json();
            if (controller.signal.aborted) return;
            setScenario(data.text);

            const initialAssistantMessage = cpxCaseFlow.initialAssistantMessage;
            if (initialAssistantMessage) {
                setMessages([{
                    role: 'assistant',
                    content: initialAssistantMessage,
                }]);
            }
        } catch (error) {
            if (controller.signal.aborted) return;
            console.error('Error loading scenario:', error);
            alert('시나리오를 불러오는 중 오류가 발생했습니다.');
        } finally {
            if (scenarioRequestRef.current === controller) {
                scenarioRequestRef.current = null;
                setLoadingScenario(false);
            }
        }
    };

    const handleCloseChat = () => {
        stopPatientSpeech();
        preparedPatientReplyRef.current = null;
        scenarioRequestRef.current?.abort();
        interviewRequestRef.current?.abort();
        feedbackRequestRef.current?.abort();
        setLoadingChat(false);
        setPatientAudioNotice('');
        setPatientOutputMode('text');
        setShowChat(false);
        setMessages([]);
        setScenario('');
        setChatEnded(false);
        setInputMessage('');
        setSelectedItem(null);
    };

    const playPatientSpeech = async (messageContent: string, messageIndex: number, notifyOnError = true) => {
        if (!selectedItem || !isPatientTtsEnabled || ttsLoadingMessageIndex !== null) return;

        if (speakingMessageIndex === messageIndex) {
            stopPatientSpeech();
            return;
        }

        stopPatientSpeech();
        setPatientAudioNotice('');
        setTtsLoadingMessageIndex(messageIndex);
        const controller = new AbortController();
        patientSpeechRequestRef.current = controller;
        const preparedReply = preparedPatientReplyRef.current;
        const preparationId = preparedReply?.caseId === selectedItem && preparedReply.messageIndex === messageIndex
            ? preparedReply.preparationId : undefined;
        if (preparationId) preparedPatientReplyRef.current = null;

        try {
            const response = await authenticatedFetch('/api/cpx/tts', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    caseId: selectedItem,
                    text: messageContent,
                    preparationId,
                }),
                signal: controller.signal,
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || '환자 음성을 생성하지 못했습니다.');
            }

            const audioBlob = await response.blob();
            if (controller.signal.aborted) return;
            const audioUrl = URL.createObjectURL(audioBlob);
            const audio = new Audio(audioUrl);

            patientAudioUrlRef.current = audioUrl;
            patientAudioRef.current = audio;
            setSpeakingMessageIndex(messageIndex);

            audio.onended = () => {
                releasePatientAudio();
                setSpeakingMessageIndex(null);
            };
            audio.onerror = () => {
                releasePatientAudio();
                setSpeakingMessageIndex(null);
                setPatientTextFallbackIndex(messageIndex);
                if (notifyOnError) {
                    alert('환자 음성 재생 중 오류가 발생했습니다.');
                }
            };

            await audio.play();
            if (!controller.signal.aborted) setPatientTextFallbackIndex(index => index === messageIndex ? null : index);
        } catch (error) {
            if (controller.signal.aborted) return;
            setPatientTextFallbackIndex(messageIndex);
            console.error('Error playing patient speech:', error);
            releasePatientAudio();
            setSpeakingMessageIndex(null);
            if (!notifyOnError && isLikelyBrowserAutoplayBlock(error)) {
                setPatientAudioNotice('브라우저가 자동 음성 재생을 막았습니다. 스피커 버튼을 한 번 누르면 환자 음성을 들을 수 있습니다.');
                return;
            }
            if (notifyOnError) {
                alert((error instanceof Error && error.message) || '환자 음성 재생 중 오류가 발생했습니다.');
            } else {
                setPatientAudioNotice((error instanceof Error && error.message) || '환자 음성 재생 중 오류가 발생했습니다.');
            }
        } finally {
            if (patientSpeechRequestRef.current === controller) {
                patientSpeechRequestRef.current = null;
                setTtsLoadingMessageIndex(null);
            }
        }
    };

    const togglePatientOutputMode = () => {
        const nextMode = getNextPatientOutputMode(patientOutputMode);
        autoPlayedPatientMessageRef.current = null;
        setPatientAudioNotice('');
        setPatientOutputMode(nextMode);

        if (!isPatientTtsMode(nextMode)) {
            stopPatientSpeech();
            return;
        }

        const assistantMessages = messages.filter((message) => message.role === 'assistant');
        const latestAssistantMessage = assistantMessages.at(-1);
        if (!latestAssistantMessage || !shouldSpeakPatientMessage(nextMode, latestAssistantMessage.content)) return;

        const latestAssistantIndex = assistantMessages.length - 1;
        autoPlayedPatientMessageRef.current = `${selectedItem}:${latestAssistantIndex}:${latestAssistantMessage.content}`;
        void playPatientSpeech(latestAssistantMessage.content, latestAssistantIndex, true);
    };

    const loadInterviewFeedback = async (interview: ChatMessage[]) => {
        feedbackRequestRef.current?.abort();
        const controller = new AbortController();
        feedbackRequestRef.current = controller;
        setLoadingFeedback(true);
        setInterviewNotice('');
        try {
            const response = await authenticatedFetch('/api/cpx/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ caseId: selectedItem, action: 'feedback', messages: interview }),
                signal: controller.signal,
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                throw new Error(data.code?.startsWith('CPX_') ? data.error : '문진 피드백을 가져오지 못했습니다. 다시 시도해 주세요.');
            }
            const data = await response.json();
            if (!Array.isArray(data.feedback) || !data.feedback.length) throw new Error();
            if (!controller.signal.aborted) setPracticeFeedback(data.feedback);
        } catch (error) {
            if (!controller.signal.aborted) setInterviewNotice(error instanceof Error && error.message
                ? error.message : '문진 피드백을 가져오지 못했습니다. 다시 시도해 주세요.');
        } finally {
            if (feedbackRequestRef.current === controller) {
                feedbackRequestRef.current = null;
                setLoadingFeedback(false);
            }
        }
    };

    const sendInterviewTurn = async (startClosing = false) => {
        if (loadingChat || chatEnded || isRecording || isTranscribing || interviewRequestRef.current ||
            (!startClosing && !inputMessage.trim())) return;
        if (startClosing && validQuestionCount < CPX_MIN_VALID_QUESTIONS) {
            setInterviewNotice(`유효한 문진 질문을 ${CPX_MIN_VALID_QUESTIONS}개 이상 진행한 뒤 [면담 마무리] 버튼을 눌러 주세요. (현재 ${validQuestionCount}/${CPX_MIN_VALID_QUESTIONS})`);
            return;
        }
        const controller = new AbortController();
        interviewRequestRef.current = controller;
        setLoadingChat(true);
        setInterviewNotice('');
        const interview = startClosing ? messages : [...messages, { role: 'user' as const, content: inputMessage.trim() }];
        const attemptId = cpxAttemptIdRef.current;
        const preparationId = !startClosing && selectedItem && isPatientTtsEnabled && patientVoiceMode
            ? globalThis.crypto?.randomUUID?.() : undefined;
        if (preparationId) {
            void authenticatedFetch('/api/cpx/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ caseId: selectedItem, action: 'prepare', preparationId }),
                signal: controller.signal,
            }).catch(() => undefined);
        }
        try {
            const response = await authenticatedFetch('/api/cpx/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    caseId: selectedItem,
                    action: startClosing ? 'start_closing' : 'turn',
                    messages: interview,
                    cpxAttemptId: attemptId,
                }),
                signal: controller.signal,
            });
            if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                if (typeof data.validQuestionCount === 'number') {
                    setValidQuestionCount(data.validQuestionCount);
                }
                throw new Error(data.code?.startsWith('CPX_') ? data.error : '환자 답변을 가져오지 못했습니다. 다시 시도해 주세요.');
            }
            const result: CpxInterviewReply = await response.json();
            if (controller.signal.aborted) return;
            if (typeof result.message !== 'string' || !result.message.trim()) throw new Error();
            if (typeof result.validQuestionCount === 'number') {
                setValidQuestionCount(result.validQuestionCount);
            }
            const completedTurn: ChatMessage[] = [...interview, {
                role: 'assistant',
                content: result.message,
                needsClarification: result.needsClarification === true,
                closing: result.closing,
            }];
            if (preparationId && selectedItem) {
                preparedPatientReplyRef.current = { caseId: selectedItem, messageIndex: patientMessages.length, preparationId };
            }
            setMessages(completedTurn);
            if (!startClosing) setInputMessage('');
            if (result.isEnded) {
                setChatEnded(true);
                if (result.completionEligible && selectedItem) {
                    void saveCpxCompletionLog(selectedItem, attemptId);
                }
                void loadInterviewFeedback(completedTurn);
            }
        } catch (error) {
            if (!controller.signal.aborted) setInterviewNotice(error instanceof Error && error.message
                ? error.message : '환자 답변을 가져오지 못했습니다. 다시 시도해 주세요.');
        } finally {
            if (interviewRequestRef.current === controller) {
                interviewRequestRef.current = null;
                setLoadingChat(false);
            }
        }
    };

    const handleSendMessage = async () => {
        if (!inputMessage.trim() || loadingChat || chatEnded || interviewRequestRef.current) return;
        if (structuredInterview) {
            await sendInterviewTurn();
            return;
        }

        // 시나리오가 로드되지 않았으면 대기
        if (!scenario || scenario.trim() === '') {
            alert('시나리오를 불러오는 중입니다. 잠시 후 다시 시도해주세요.');
            return;
        }

        const userMessage: ChatMessage = {
            role: 'user',
            content: inputMessage.trim(),
        };

        const newMessages = [...messages, userMessage];
        const controller = new AbortController();
        interviewRequestRef.current = controller;
        setMessages(newMessages);
        setInputMessage('');
        setLoadingChat(true);

        try {
            const response = await authenticatedFetch('/api/cpx/chat', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    messages: newMessages,
                    scenario: scenario,
                }),
                signal: controller.signal,
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                console.error('API Error:', errorData);
                throw new Error(errorData.error || `Failed to get response (${response.status})`);
            }

            const data = await response.json();
            if (controller.signal.aborted) return;
            const assistantMessage: ChatMessage = {
                role: 'assistant',
                content: data.message,
            };

            setMessages([...newMessages, assistantMessage]);
            
            if (data.isEnded) {
                setChatEnded(true);
            }
        } catch (error) {
            if (controller.signal.aborted) return;
            setMessages(messages);
            setInputMessage(userMessage.content);
            console.error('Error sending message:', error);
            alert((error instanceof Error && error.message) || '메시지를 보내는 중 오류가 발생했습니다.');
        } finally {
            if (interviewRequestRef.current === controller) {
                interviewRequestRef.current = null;
                setLoadingChat(false);
                requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
            }
        }
    };

    useEffect(() => {
        if (!isPatientTtsEnabled || !patientVoiceMode) return;

        const assistantMessages = messages.filter((message) => message.role === 'assistant');
        const latestAssistantMessage = assistantMessages.at(-1);
        if (!latestAssistantMessage) return;
        if (!shouldSpeakPatientMessage(patientOutputMode, latestAssistantMessage.content)) return;

        const latestAssistantIndex = assistantMessages.length - 1;
        const messageKey = `${selectedItem}:${latestAssistantIndex}:${latestAssistantMessage.content}`;
        if (autoPlayedPatientMessageRef.current === messageKey) return;
        autoPlayedPatientMessageRef.current = messageKey;

        const timer = window.setTimeout(() => {
            void playPatientSpeech(latestAssistantMessage.content, latestAssistantIndex, false);
        }, 0);

        return () => {
            window.clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [messages, isPatientTtsEnabled, patientVoiceMode, selectedItem]);


    return (
        <div className="min-h-screen bg-gray-50">
            {/* Main Content */}
            <div className="w-full px-4 py-4">
                <div className="flex gap-4 h-[calc(100vh-120px)]">
                    {/* Left Sidebar - auto width based on content */}
                    <aside className="flex-shrink-0">
                        <div className="bg-white rounded-lg shadow-lg p-6 h-full overflow-y-auto flex flex-col">
                            <h2 className="text-xl font-bold text-gray-900 mb-4 whitespace-nowrap">
                                CPX 환자 병력청취 훈련 프로그램
                            </h2>
                            <div className="mb-4"></div>
                            <nav className="space-y-1 flex-1">
                                {cpxItems.map((item) => (
                                    <div key={item.id}>
                                        <button
                                            onClick={() => {
                                                if (!checkAuth()) return;
                                                setSelectedItem(item.id);
                                            }}
                                            className={`w-full text-left py-3 px-3 rounded-lg transition whitespace-nowrap ${
                                                selectedItem === item.id
                                                    ? 'bg-blue-500 text-white hover:bg-blue-400 transition-all duration-300 ease-in-out'
                                                    : 'text-gray-700 hover:bg-gray-100'
                                            }`}
                                        >
                                            {item.title}
                                        </button>
                                    </div>
                                ))}
                                {/* 이전화면으로 가 버튼 */}
                                <div className="mt-auto pt-4 border-t border-gray-200">
                                    <button
                                        onClick={() => {
                                            setSelectedItem(null);
                                            setShowChat(false);
                                        }}
                                        className={`w-full text-left py-3 px-3 rounded-lg transition whitespace-nowrap ${
                                            selectedItem === null
                                                ? 'bg-gray-200 text-gray-800 font-semibold'
                                                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                        }`}
                                    >
                                        이전화면으로
                                    </button>
                                </div>
                            </nav>
                        </div>
                    </aside>

                    {/* Right Content Area - 8/10 (80%) */}
                    <main className="w-[80%] flex-1">
                        <div className="bg-white rounded-lg shadow-lg h-full overflow-hidden flex flex-col">
                            {showChat && selectedContent ? (
                                /* 채팅 인터페이스 */
                                <div className="w-full h-full flex flex-col relative">
                                        {/* 채팅 헤더 - 고정 */}
                                        <div className="sticky top-0 z-10 shrink-0 bg-gray-50 border-b border-gray-200 p-4 flex items-center justify-between gap-3">
                                            <h3 className="min-w-0 flex-1 truncate text-xl font-bold text-gray-900">
                                                {selectedContent?.title} - 병력청취 훈련
                                            </h3>
                                            <div className="flex shrink-0 items-center gap-2">
                                                {isPatientTtsEnabled && (
                                                    <button
                                                        type="button"
                                                        onClick={togglePatientOutputMode}
                                                        className={`inline-flex h-9 w-9 items-center justify-center rounded-md border transition-colors ${
                                                            patientVoiceMode
                                                                ? 'border-blue-200 bg-blue-100 text-blue-700 hover:bg-blue-200'
                                                                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-100'
                                                        }`}
                                                        title={nextPatientOutputModeLabel}
                                                        aria-label={nextPatientOutputModeLabel}
                                                    >
                                                        {patientVoiceMode ? (
                                                            <MessageSquare className="h-4 w-4" />
                                                        ) : (
                                                            <Volume2 className="h-4 w-4" />
                                                        )}
                                                    </button>
                                                )}
                                                <button
                                                    onClick={handleCloseChat}
                                                    className="text-gray-500 hover:text-gray-700 hover:bg-gray-200 rounded-full p-1 transition-colors"
                                                    aria-label="닫기"
                                                >
                                                    <X className="w-5 h-5" />
                                                </button>
                                            </div>
                                        </div>

                                        {structuredInterview && (
                                            <div className="shrink-0 border-b border-blue-100 bg-blue-50/70 px-4 py-2.5 text-xs text-blue-950 flex flex-wrap items-center justify-between gap-2">
                                                <p className="leading-relaxed">
                                                    <span className="font-semibold">수료 기준:</span> 한 가지씩 <strong>유효 문진 {CPX_MIN_VALID_QUESTIONS}개 이상</strong> 진행한 뒤 반드시 <strong>[면담 마무리]</strong> 버튼을 눌러 <strong>환자의 질문 2개에 모두 답변</strong>해야 수료가 인정됩니다. (복합 질문·되묻기·단순 맞장구는 질문 수에서 제외)
                                                </p>
                                                <span className={`shrink-0 rounded-full px-2.5 py-1 font-semibold ${
                                                    chatEnded && completionSaveState === 'saved'
                                                        ? 'bg-emerald-100 text-emerald-800'
                                                        : closingQuestion
                                                            ? 'bg-indigo-100 text-indigo-800'
                                                            : canStartClosing
                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                : 'bg-amber-100 text-amber-800'
                                                }`}>
                                                    {chatEnded && completionSaveState === 'saved'
                                                        ? `수료 기록 완료 (${validQuestionCount}문진 + 마무리 2응답)`
                                                        : closingQuestion
                                                            ? `마무리 질문 응답 (${closingQuestion.question}/${closingQuestion.total})`
                                                            : `유효 문진 ${validQuestionCount} / ${CPX_MIN_VALID_QUESTIONS}`}
                                                </span>
                                            </div>
                                        )}

                                        {/* 메시지 영역 */}
                                        <div ref={messagesContainerRef} className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4" role="region" aria-label="환자 대화">
                                            {loadingScenario ? (
                                                <div className="flex items-center justify-center h-full">
                                                    <div>
                                                        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
                                                        <p className="text-gray-600">시나리오를 불러오는 중...</p>
                                                    </div>
                                                </div>
                                            ) : messages.length === 0 ? (
                                                <div className="flex items-center justify-center h-full">
                                                    <div className="text-center">
                                                        <p className="text-gray-600 mb-4">병력청취 훈련을 시작하세요.</p>
                                                        <p className="text-sm text-gray-500">아래 입력창에 질문을 입력하여 환자와 대화를 시작하세요.</p>
                                                    </div>
                                                </div>
                                            ) : (
                                                patientMessages.map((message, index) => {
                                                    const showPatientText = dysphagiaPilot || index === patientTextFallbackIndex || !!message.closing ||
                                                        (chatEnded && index === patientMessages.length - 1) ||
                                                        shouldShowPatientText(patientOutputMode, message.content);
                                                    const showSpeechButton = isPatientTtsEnabled && shouldSpeakPatientMessage(patientOutputMode, message.content);

                                                    return (
                                                        <div
                                                            key={index}
                                                            ref={index === patientMessages.length - 1 ? latestPatientReplyRef : undefined}
                                                            className="flex justify-start"
                                                        >
                                                            <div className="inline-flex max-w-full items-start gap-2 rounded-lg px-3 py-2 bg-gray-100 text-gray-900">
                                                                <div>
                                                                    <span className="font-semibold mr-2 text-sm">환자:</span>
                                                                    {showPatientText && (
                                                                        <span className="whitespace-pre-wrap">{message.content}</span>
                                                                    )}
                                                                </div>
                                                                {showSpeechButton && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => playPatientSpeech(message.content, index)}
                                                                        disabled={ttsLoadingMessageIndex !== null && ttsLoadingMessageIndex !== index}
                                                                        className={`inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full transition ${
                                                                            speakingMessageIndex === index
                                                                                ? 'bg-blue-100 text-blue-700 hover:bg-blue-200'
                                                                                : 'text-gray-500 hover:bg-gray-200 hover:text-gray-700'
                                                                        } disabled:cursor-not-allowed disabled:opacity-50`}
                                                                        title={speakingMessageIndex === index ? '환자 음성 정지' : '환자 음성 재생'}
                                                                        aria-label={speakingMessageIndex === index ? '환자 음성 정지' : '환자 음성 재생'}
                                                                    >
                                                                        {ttsLoadingMessageIndex === index ? (
                                                                            <Loader2 className="h-4 w-4 animate-spin" />
                                                                        ) : (
                                                                            <Volume2 className="h-4 w-4" />
                                                                        )}
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })
                                            )}
                                            {loadingChat && (
                                                <div className="flex justify-start">
                                                    <div className="inline-block bg-gray-100 rounded-lg px-3 py-2">
                                                        <span className="font-semibold mr-2 text-sm">환자:</span>
                                                        <span className="flex space-x-1 inline-flex items-center">
                                                            <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"></div>
                                                            <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }}></div>
                                                            <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }}></div>
                                                        </span>
                                                    </div>
                                                </div>
                                            )}
                                            {chatEnded && (
                                                <div className="flex flex-col items-center gap-2">
                                                    <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 text-center">
                                                        <p className="text-yellow-800 font-semibold">대화가 종료되었습니다.</p>
                                                        {completionSaveState === 'saving' && (
                                                            <p className="mt-1 text-xs text-gray-600">수료 기록을 저장하고 있습니다...</p>
                                                        )}
                                                        {completionSaveState === 'saved' && (
                                                            <p className="mt-1 text-xs font-medium text-emerald-700">{completionSaveMessage}</p>
                                                        )}
                                                        {completionSaveState === 'preview' && (
                                                            <p className="mt-1 text-xs text-gray-600">{completionSaveMessage}</p>
                                                        )}
                                                        {completionSaveState === 'error' && (
                                                            <div className="mt-2 space-y-1">
                                                                <p className="text-xs text-red-700">{completionSaveMessage}</p>
                                                                {selectedItem && (
                                                                    <button
                                                                        type="button"
                                                                        className="rounded border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                                                                        onClick={() => void saveCpxCompletionLog(selectedItem, cpxAttemptIdRef.current)}
                                                                    >
                                                                        수료 기록 저장 다시 시도
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                            {structuredInterview && !chatEnded && closingQuestion && (
                                                <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
                                                    {closingQuestion.question >= closingQuestion.total
                                                        ? `환자의 마지막 마무리 질문 (${closingQuestion.question}/${closingQuestion.total})에 답변을 입력하면 면담이 종료되고 수료가 기록됩니다.`
                                                        : `환자의 마무리 질문 (${closingQuestion.question}/${closingQuestion.total})에 답변을 입력해 주세요. 두 가지 질문에 모두 답변해야 수료가 인정됩니다.`}
                                                </div>
                                            )}
                                            {structuredInterview && !chatEnded && !closingQuestion && (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <button
                                                        type="button"
                                                        className={`rounded border px-3 py-2 text-sm font-medium transition ${
                                                            canStartClosing
                                                                ? 'border-blue-500 bg-blue-600 text-white hover:bg-blue-700'
                                                                : 'border-gray-300 bg-gray-100 text-gray-500 cursor-not-allowed'
                                                        } disabled:opacity-60`}
                                                        disabled={!canStartClosing || loadingChat || isRecording || isTranscribing}
                                                        onClick={() => void sendInterviewTurn(true)}
                                                    >
                                                        {canStartClosing
                                                            ? '면담 마무리 (환자 질문 2개 응답 시작)'
                                                            : `면담 마무리 (유효 문진 ${validQuestionCount}/${CPX_MIN_VALID_QUESTIONS})`}
                                                    </button>
                                                    {!canStartClosing && (
                                                        <span className="text-xs text-gray-600">
                                                            유효한 문진 질문을 {remainingQuestionsForClosing}개 이상 더 진행하면 [면담 마무리] 버튼이 활성화됩니다.
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                            {structuredInterview && interviewNotice && (
                                                <p role="alert" className="text-sm text-red-700">{interviewNotice}</p>
                                            )}
                                            {structuredInterview && chatEnded && (
                                                <section ref={practiceFeedbackRef} className="space-y-3 rounded-lg border border-blue-200 bg-blue-50 p-4 text-gray-900" aria-label="연습용 문진 피드백">
                                                    <h3 className="font-semibold">연습용 문진 피드백</h3>
                                                    {loadingFeedback && <p role="status">문진 항목을 확인하고 있습니다.</p>}
                                                    {!loadingFeedback && !practiceFeedback && (
                                                        <button type="button" className="underline" onClick={() => void loadInterviewFeedback(messages)}>
                                                            피드백 다시 불러오기
                                                        </button>
                                                    )}
                                                    {hematemesisInterview && practiceFeedback && (
                                                        <CpxHematemesisFeedback feedback={practiceFeedback} />
                                                    )}
                                                    {!hematemesisInterview && practiceFeedback?.every(item => item.status === 'covered') && (
                                                        <p>빠진 필수 문진이 없습니다.</p>
                                                    )}
                                                    {!hematemesisInterview && !!feedbackItemsToReview?.length && (
                                                        <ul className="space-y-3">
                                                            {feedbackItemsToReview.map(item => (
                                                                <li key={item.id} className="rounded bg-white p-3 text-sm">
                                                                    <p className="font-medium">{cpxFeedbackLabels[item.status]} · {item.label}</p>
                                                                    {item.evidence.map(quote => <blockquote className="mt-1 text-gray-600" key={quote}>“{quote}”</blockquote>)}
                                                                    {item.missingQuestions.length > 0 && (
                                                                        <div className="mt-2">
                                                                            <p className="font-medium">질문하지 않은 항목</p>
                                                                            {item.missingQuestions.map(question => <p className="mt-1" key={question}>{question}</p>)}
                                                                        </div>
                                                                    )}
                                                                    {!!item.unansweredQuestions?.length && (
                                                                        <div className="mt-2">
                                                                            <p className="font-medium">물었으나 추가 확인 필요</p>
                                                                            {item.unansweredQuestions.map(question => <p className="mt-1" key={question}>{question}</p>)}
                                                                        </div>
                                                                    )}
                                                                    {!!item.uncertainQuestions?.length && (
                                                                        <div className="mt-2">
                                                                            <p className="font-medium">판정 보류</p>
                                                                            {item.uncertainQuestions.map(question => <p className="mt-1" key={question}>{question}</p>)}
                                                                        </div>
                                                                    )}
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    )}
                                                </section>
                                            )}
                                            {isPatientTtsEnabled && patientAudioNotice && (
                                                <div className="flex justify-start">
                                                    <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800">
                                                        <span>{patientAudioNotice}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const assistantMessages = messages.filter((message) => message.role === 'assistant');
                                                                const latestAssistantMessage = assistantMessages.at(-1);
                                                                if (!latestAssistantMessage) return;
                                                                void playPatientSpeech(latestAssistantMessage.content, assistantMessages.length - 1, true);
                                                            }}
                                                            className="inline-flex h-7 items-center rounded-md bg-blue-600 px-2 text-xs font-medium text-white hover:bg-blue-700"
                                                        >
                                                            음성 재생
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* 입력 영역 */}
                                        <div className="shrink-0 border-t border-gray-200 p-4 bg-gray-50">
                                            <div className="flex gap-2">
                                                <textarea
                                                    ref={inputRef}
                                                    value={inputMessage}
                                                    onChange={(e) => setInputMessage(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter' && !e.shiftKey) {
                                                            e.preventDefault();
                                                            e.stopPropagation();
                                                            handleSendMessage();
                                                        }
                                                    }}
                                                    placeholder={chatEnded ? "대화가 종료되었습니다." : "질문을 입력하세요..."}
                                                    disabled={loadingChat || chatEnded || loadingScenario || isTranscribing}
                                                    className="flex-1 resize-none border border-gray-300 rounded-lg px-4 py-2 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-100 disabled:cursor-not-allowed"
                                                    rows={2}
                                                />
                                                {isRecordingSupported && (
                                                    <button
                                                        onClick={toggleRecording}
                                                        disabled={loadingChat || chatEnded || loadingScenario || isTranscribing}
                                                        className={`px-4 py-2 rounded-lg transition-colors flex items-center justify-center ${
                                                            isRecording
                                                                ? 'bg-blue-500 text-white hover:bg-blue-400 transition-all duration-300 ease-in-out'
                                                                : 'bg-blue-500 text-white hover:bg-blue-400 transition-all duration-300 ease-in-out'
                                                        } disabled:bg-blue-300 disabled:text-white disabled:cursor-not-allowed`}
                                                        title={isRecording ? '녹음 중지 및 전사' : '음성 녹음'}
                                                    >
                                                        {isRecording ? (
                                                            <MicOff className="w-5 h-5" />
                                                        ) : (
                                                            <Mic className="w-5 h-5" />
                                                        )}
                                                    </button>
                                                )}
                                                <button
                                                    onClick={handleSendMessage}
                                                    disabled={!inputMessage.trim() || loadingChat || chatEnded || loadingScenario}
                                                    className="bg-blue-500 text-white px-6 py-2 rounded-lg hover:bg-blue-400 disabled:bg-blue-300 disabled:text-white disabled:cursor-not-allowed transition-all duration-300 ease-in-out flex items-center gap-2"
                                                >
                                                    <Send className="w-5 h-5" />
                                                    전송
                                                </button>
                                            </div>
                                            {isRecording && (
                                                <div className="mt-2 text-sm text-red-600 flex items-center gap-2">
                                                    <div className="w-2 h-2 bg-red-600 rounded-full animate-pulse"></div>
                                                    녹음 중... 말이 끝나면 자동으로 전사합니다.
                                                </div>
                                            )}
                                            {isTranscribing && (
                                                <div className="mt-2 text-sm text-blue-600 flex items-center gap-2">
                                                    <div className="w-2 h-2 bg-blue-600 rounded-full animate-pulse"></div>
                                                    음성을 텍스트로 변환 중입니다.
                                                </div>
                                            )}
                                            {recordingNotice && !isRecording && !isTranscribing && (
                                                <div className="mt-2 text-sm text-amber-600 flex items-center gap-2">
                                                    <div className="w-2 h-2 bg-amber-600 rounded-full"></div>
                                                    {recordingNotice}
                                                </div>
                                            )}
                                        </div>
                                </div>
                            ) : (
                                <div className="py-8 overflow-y-auto">
                                    <h2 className="text-3xl font-bold text-gray-900 mb-4">
                                        CPX
                                    </h2>
                                    <p className="text-xl text-gray-600 mb-8">
                                        환자 병력청취 훈련 프로그램 항목입니다.
                                    </p>
                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                                        {cpxItems.map((item) => (
                                            <div
                                                key={item.id}
                                                className="bg-blue-500 border border-blue-600 rounded-lg shadow-sm p-6 hover:bg-blue-400 hover:shadow-md transition-all duration-300 ease-in-out cursor-pointer text-white"
                                                onClick={() => {
                                                    if (!checkAuth()) return;
                                                    setSelectedItem(item.id);
                                                }}
                                            >
                                                <h3 className="text-xl font-semibold text-white mb-3">
                                                    {item.title}
                                                </h3>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    </main>
                </div>
            </div>
        </div>
    );
}

