/**
 * API Route: CPX speech-to-text transcription
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import {
    buildCpxSttPrompt,
    getCpxStructuredTranscriptionContext,
    getCpxSttModel,
    getSafeAudioFileName,
    isSupportedAudioMimeType,
    normalizeCpxStructuredTranscript,
} from '@/lib/cpx-stt';
import { getStructuredCpxScenario } from '@/lib/cpx-scenario-registry';
import { getErrorDetails } from '@/lib/error-handler';
import { CPX_AUDIO_MAX_SECONDS, getCpxPcmDuration } from '@/lib/cpx-audio';
import { cpxTranscriptionUsageCost, reserveCpxTranscriptionCost } from '@/lib/cpx-provider-cost';
import { cpxQuotaResponse, startCpxRequest, type CpxUsageSession } from '@/lib/cpx-usage';

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    let quota: CpxUsageSession | undefined;
    try {
        quota = await startCpxRequest(access.email, 'transcribe');
        if (Number(request.headers.get('content-length')) > MAX_AUDIO_BYTES + 64 * 1024) {
            return NextResponse.json({ error: '녹음 파일이 너무 큽니다.' }, { status: 413 });
        }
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

        const pcm = await audio.arrayBuffer();
        const duration = getCpxPcmDuration(pcm);
        if (duration === null) {
            return NextResponse.json({ error: '녹음 길이를 확인할 수 없습니다. 페이지를 새로고침한 뒤 다시 녹음해 주세요.' }, { status: 400 });
        }
        if (duration > CPX_AUDIO_MAX_SECONDS) {
            return NextResponse.json({ error: '녹음은 90초 이내로 나누어 말씀해 주세요.' }, { status: 413 });
        }

        const openAiFormData = new FormData();
        openAiFormData.append('file', new Blob([pcm], { type: 'audio/wav' }), getSafeAudioFileName('audio/wav'));
        openAiFormData.append('response_format', 'json');
        const scenario = getStructuredCpxScenario(caseId);
        const model = scenario ? 'gpt-transcribe' : getCpxSttModel();
        if (scenario) {
            const { prompt, keywords } = getCpxStructuredTranscriptionContext(scenario.caseId);
            openAiFormData.append('model', model);
            openAiFormData.append('languages[]', 'ko');
            openAiFormData.append('prompt', prompt);
            for (const keyword of keywords) openAiFormData.append('keywords[]', keyword);
        } else {
            openAiFormData.append('model', model);
            openAiFormData.append('language', 'ko');
            openAiFormData.append('prompt', buildCpxSttPrompt(scenario));
            openAiFormData.append('temperature', '0');
        }

        request.signal.throwIfAborted();
        const charge = await quota.reserve(reserveCpxTranscriptionCost(model, duration));
        if (request.signal.aborted) { charge.complete(0); request.signal.throwIfAborted(); }
        const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
            },
            body: openAiFormData,
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(25000)]),
        });

        if (!response.ok) {
            console.error('CPX transcription provider returned status', response.status);
            return NextResponse.json(
                { error: '음성 인식에 실패했습니다. 잠시 후 다시 시도해 주세요.' },
                { status: response.status }
            );
        }

        const data = await response.json();
        charge.complete(cpxTranscriptionUsageCost(model, data.usage, duration));
        const text = typeof data.text === 'string' ? data.text.trim() : '';

        if (!text) {
            return NextResponse.json(
                { error: 'No speech was transcribed. Please try again.' },
                { status: 422 }
            );
        }

        return NextResponse.json({ text: scenario ? normalizeCpxStructuredTranscript(scenario.caseId, text) : text });
    } catch (error) {
        const limited = cpxQuotaResponse(error);
        if (limited) return limited;
        console.error('Error in CPX transcription:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to process transcription request' },
            { status: 500 }
        );
    } finally {
        await quota?.finish();
    }
}
