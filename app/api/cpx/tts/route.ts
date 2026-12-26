/**
 * API Route: CPX patient text-to-speech
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getStructuredCpxScenario } from '@/lib/cpx-scenario-registry';
import { prepareCpxPatientVoice, speakCpxPatient } from '@/lib/cpx-realtime-voice';
import { getCpxRealtimeVoiceProfile, sanitizeCpxTtsText } from '@/lib/cpx-tts';
import { getErrorDetails } from '@/lib/error-handler';
import { cpxQuotaResponse, startCpxRequest, type CpxUsageSession } from '@/lib/cpx-usage';

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    let quota: CpxUsageSession | undefined;
    let preparedLeaseHeld = false;
    try {
        const apiKey = process.env.OPENAI_API_KEY;
        if (!apiKey) {
            return NextResponse.json(
                { error: 'OpenAI API key is not configured' },
                { status: 500 }
            );
        }

        if (Number(request.headers.get('content-length')) > 32 * 1024) {
            return NextResponse.json({ error: '음성 요청 내용이 너무 큽니다.' }, { status: 413 });
        }
        const body = await request.json().catch(() => ({}));
        quota = await startCpxRequest(access.email, body.action === 'prepare' ? 'prepare' : 'voice');
        const caseId = typeof body.caseId === 'string' ? body.caseId : '';
        const preparationId = typeof body.preparationId === 'string' &&
            /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.preparationId) ? body.preparationId : undefined;

        const scenario = getStructuredCpxScenario(caseId);
        if (!scenario) {
            return NextResponse.json(
                { error: 'TTS is enabled only for structured CPX cases.' },
                { status: 403 }
            );
        }

        if (body.action === 'prepare') {
            if (!preparationId) return NextResponse.json({ error: 'Preparation ID is required' }, { status: 400 });
            const session = quota;
            preparedLeaseHeld = await prepareCpxPatientVoice(apiKey, access.uid, scenario.caseId, preparationId, request.signal,
                session, () => { void session.finish(); });
            return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
        }

        const text = sanitizeCpxTtsText(typeof body.text === 'string' ? body.text : '');
        if (!text || text.length > 2000) {
            return NextResponse.json(
                { error: 'Text is required' },
                { status: 400 }
            );
        }

        try {
            const profile = getCpxRealtimeVoiceProfile(scenario.caseId, process.env, scenario.ttsProfile);
            const { wav, reused } = await speakCpxPatient(apiKey, access.uid, scenario.caseId, text, request.signal, profile, preparationId, quota);
            return new NextResponse(new Uint8Array(wav), {
                headers: {
                    'Content-Type': 'audio/wav',
                    'Cache-Control': 'no-store',
                    'X-Cpx-Audio-Cache': reused ? 'hit' : 'miss',
                },
            });
        } catch (error) {
            const limited = cpxQuotaResponse(error);
            if (limited) return limited;
            return NextResponse.json({
                error: '환자 음성을 확인하지 못했습니다. 화면의 답변을 읽거나 다시 재생해 주세요.',
            }, { status: 503 });
        }
    } catch (error) {
        const limited = cpxQuotaResponse(error);
        if (limited) return limited;
        console.error('Error in CPX TTS:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to process TTS request' },
            { status: 500 }
        );
    } finally {
        if (!preparedLeaseHeld) await quota?.finish();
    }
}
