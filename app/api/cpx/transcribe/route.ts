/**
 * API Route: CPX speech-to-text transcription
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import {
    buildCpxSttPrompt,
    collectCpxSttKeywords,
    getCpxSttModel,
    getSafeAudioFileName,
    isSupportedAudioMimeType,
} from '@/lib/cpx-stt';
import { getStructuredCpxScenario } from '@/lib/cpx-scenario-registry';
import { CPX_DYSPHAGIA_STT_MODEL, isCpxDysphagiaPilot } from '@/lib/cpx-dysphagia';

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    try {
        const apiKey = process.env.OPENAI_API_KEY;
        if (!apiKey) {
            return NextResponse.json(
                { error: 'OpenAI API key is not configured' },
                { status: 500 }
            );
        }

        const formData = await request.formData();
        const audio = formData.get('audio');
        const caseId = typeof formData.get('caseId') === 'string'
            ? String(formData.get('caseId')).trim()
            : '';

        if (!(audio instanceof File)) {
            return NextResponse.json(
                { error: 'Audio file is required' },
                { status: 400 }
            );
        }

        if (audio.size <= 0) {
            return NextResponse.json(
                { error: 'Audio file is empty' },
                { status: 400 }
            );
        }

        if (audio.size > MAX_AUDIO_BYTES) {
            return NextResponse.json(
                { error: 'Audio file is too large. Maximum size is 25 MB.' },
                { status: 413 }
            );
        }

        if (!isSupportedAudioMimeType(audio.type)) {
            return NextResponse.json(
                { error: `Unsupported audio format: ${audio.type || 'unknown'}` },
                { status: 400 }
            );
        }

        const openAiFormData = new FormData();
        openAiFormData.append('file', audio, audio.name || getSafeAudioFileName(audio.type));
        openAiFormData.append('response_format', 'json');
        const scenario = getStructuredCpxScenario(caseId);
        const pilot = isCpxDysphagiaPilot(caseId);
        if (pilot) {
            openAiFormData.append('model', CPX_DYSPHAGIA_STT_MODEL);
            openAiFormData.append('languages[]', 'ko');
            openAiFormData.append('prompt', '한국어 연하곤란 병력청취 질문입니다. 들리는 말만 전사하고 숫자, 기간과 부정어를 유지하세요. 문진 용어에는 사레가 들리다, 진통소염제, 아스피린이 있습니다.');
            const terms = ['사레가 들리다', '사레', '진통소염제', '아스피린', ...collectCpxSttKeywords(scenario, 16)];
            for (const keyword of new Set(terms)) {
                openAiFormData.append('keywords[]', keyword);
            }
        } else {
            openAiFormData.append('model', getCpxSttModel());
            openAiFormData.append('language', 'ko');
            openAiFormData.append('prompt', buildCpxSttPrompt(scenario));
            openAiFormData.append('temperature', '0');
        }

        const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
            },
            body: openAiFormData,
            signal: pilot ? AbortSignal.timeout(25000) : undefined,
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            console.error('OpenAI transcription error:', errorData);
            return NextResponse.json(
                { error: errorData.error?.message || 'Failed to transcribe audio' },
                { status: response.status }
            );
        }

        const data = await response.json();
        const text = typeof data.text === 'string' ? data.text.trim() : '';

        if (!text) {
            return NextResponse.json(
                { error: 'No speech was transcribed. Please try again.' },
                { status: 422 }
            );
        }

        return NextResponse.json({ text });
    } catch (error: any) {
        console.error('Error in CPX transcription:', error);
        return NextResponse.json(
            { error: error.message || 'Failed to process transcription request' },
            { status: 500 }
        );
    }
}
