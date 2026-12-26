import WebSocket from 'ws';
import { CPX_REALTIME_MAX_OUTPUT_TOKENS, cpxVoiceUsageCost, reserveCpxVoiceCost, type CpxProviderCharge, type CpxProviderMeter } from './cpx-provider-cost';

const REALTIME_TTS_MODEL = 'gpt-realtime-2.1-mini';
type CpxRealtimeVoiceProfile = { voice: string; speed?: number; style: string };

const VERIFIED_AUDIO_TTL = 15 * 60_000;
const MAX_VERIFIED_AUDIO_ENTRIES = 32;
const MAX_CACHED_WAV_BYTES = 480_000;
const verifiedPatientAudio = new Map<string, { wav: Buffer; expiresAt: number }>();

const PREPARED_VOICE_TTL = 12_000;
const MAX_PREPARED_VOICE_CONNECTIONS = 16;
type PreparedVoiceConnection = { socket: WebSocket; expiresAt: number; timer: NodeJS.Timeout; release?: () => void };
const preparedVoiceConnections = new Map<string, PreparedVoiceConnection>();

function openCpxVoiceSocket(apiKey: string, handshakeTimeout = 10000): WebSocket {
    const endpoint = new URL('wss://api.openai.com/v1/realtime');
    endpoint.searchParams.set('model', REALTIME_TTS_MODEL);
    return new WebSocket(endpoint, { headers: { Authorization: 'Bearer ' + apiKey }, handshakeTimeout });
}

function takePreparedVoice(key: string): WebSocket | undefined {
    const prepared = preparedVoiceConnections.get(key);
    if (!prepared) return;
    preparedVoiceConnections.delete(key);
    clearTimeout(prepared.timer);
    prepared.release?.();
    const { socket } = prepared;
    if (prepared.expiresAt > Date.now() && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        return socket;
    }
    socket.close();
}

export async function prepareCpxPatientVoice(
    apiKey: string, uid: string, caseId: string, preparationId: string, signal: AbortSignal,
    meter?: CpxProviderMeter, release?: () => void,
): Promise<boolean> {
    const key = JSON.stringify([uid, caseId, preparationId]);
    if (signal.aborted || preparedVoiceConnections.has(key) || preparedVoiceConnections.size >= MAX_PREPARED_VOICE_CONNECTIONS) return false;
    // A prepared connection has no token cost until a response is created,
    // but still consumes a provider-call slot and a short-lived shared lease.
    if (meter) await meter.reserve(0);
    if (signal.aborted || preparedVoiceConnections.has(key) || preparedVoiceConnections.size >= MAX_PREPARED_VOICE_CONNECTIONS) return false;

    const socket = openCpxVoiceSocket(apiKey, 3500);
    return new Promise<boolean>(resolve => {
        const timer = setTimeout(dispose, PREPARED_VOICE_TTL);
        timer.unref();
        preparedVoiceConnections.set(key, { socket, expiresAt: Date.now() + PREPARED_VOICE_TTL, timer, release });

        function ready() {
            signal.removeEventListener('abort', dispose);
            resolve(preparedVoiceConnections.get(key)?.socket === socket);
        }

        function dispose() {
            if (preparedVoiceConnections.get(key)?.socket === socket) {
                preparedVoiceConnections.delete(key);
                clearTimeout(timer);
                socket.close();
                release?.();
            }
            ready();
        }

        socket.once('open', ready);
        socket.once('close', dispose);
        socket.on('error', dispose);
        if (signal.aborted) dispose();
        else signal.addEventListener('abort', dispose, { once: true });
    });
}

const SAMPLE_RATE = 24000;
const MAX_AUDIO_BYTES = SAMPLE_RATE * 2 * 60;

export function pcmToCpxWav(pcm: Buffer): Buffer {
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + pcm.length, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(SAMPLE_RATE, 24);
    header.writeUInt32LE(SAMPLE_RATE * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
}

const SPOKEN_SMALL_NUMBERS: Record<string, string> = {
    한: '1', 두: '2', 세: '3', 네: '4', 다섯: '5', 여섯: '6', 일곱: '7', 여덟: '8', 아홉: '9',
    열: '10', 열한: '11', 열두: '12',
};

const KOREAN_DAY_COUNTS: Record<string, string> = { 하루: '1', 이틀: '2', 사흘: '3', 나흘: '4', 닷새: '5', 엿새: '6', 이레: '7' };
const SINO_KOREAN_NUMBERS: Record<string, string> = { 일: '1', 이: '2', 삼: '3', 사: '4', 오: '5', 육: '6', 칠: '7', 팔: '8', 구: '9', 십: '10' };
const SPOKEN_MONTH_NUMBERS: Record<string, string> = { ...SINO_KOREAN_NUMBERS, ...SPOKEN_SMALL_NUMBERS, 석: '3', 넉: '4' };

function normalizeSpeech(text: string) {
    return text.normalize('NFKC').toLowerCase()
        .replace(/(?<![\p{L}\p{N}])(하루|이틀|사흘|나흘|닷새|엿새|이레)(?=\s*(?:전|동안|째|만|쯤|에|[.!?,。]|$))/gu,
            (_, days: string) => KOREAN_DAY_COUNTS[days] + '일')
        .replace(/(?<![\p{L}\p{N}])([일이삼사오육칠팔구십])\s*일(?=\s*(?:전|동안|째|만|쯤|에|[.!?,。]|$))/gu,
            (_, days: string) => SINO_KOREAN_NUMBERS[days] + '일')
        .replace(/(?<![\p{L}\p{N}])일\s*주일/gu, '1주')
        .replace(/(?<=[0-9])\s*주일/gu, '주')
        .replace(/(?<![\p{L}\p{N}])(열한|열두|열|아홉|여덟|일곱|여섯|다섯|네|세|두|한)\s*(?=(?:시간|시|번|컵|주|년)(?:[\s.!?,。]|쯤|경|였|에|부터|이|은|을|가|정도|반|$))/gu,
            (_, number: string) => SPOKEN_SMALL_NUMBERS[number])
        .replace(/(?<![\p{L}\p{N}])(넉|석|한|두|세|네|다섯|[일이삼사오육칠팔구십])\s*(?:개\s*월|달)(?=\s*(?:전|동안|째|만|쯤|사이|에|부터|이|은|을|[.!?,。]|$))/gu,
            (_, number: string) => SPOKEN_MONTH_NUMBERS[number] + '개월')
        .replace(/(넉|네|사)(?=\s*(킬로그램|킬로|kg))/g, '4')
        .replace(/(?<![\p{L}\p{N}])([일이삼사오육칠팔구십])\s*(?=(?:주|년)(?:[\s.!?,。]|쯤|경|였|에|부터|이|은|을|가|정도|반|$))/gu,
            (_, number: string) => SINO_KOREAN_NUMBERS[number])
        .replace(/킬로그램|킬로/g, 'kg')
        .replace(/(?<=[0-9])\s*(?:개\s*월|달)/g, '개월')
        .replace(/[^\p{L}\p{N}]/gu, '');
}

export function matchesCpxAudioTranscript(expected: string, transcript: string): boolean {
    return Boolean(transcript.trim()) && normalizeSpeech(expected) === normalizeSpeech(transcript);
}

class CpxAudioMismatchError extends Error {}
class CpxVoiceRequestError extends Error {}
class CpxVoiceConnectionError extends Error {}

async function speakCpxRealtime(
    apiKey: string, text: string, requestSignal: AbortSignal, profile: CpxRealtimeVoiceProfile, prepared?: WebSocket, meter?: CpxProviderMeter,
): Promise<Buffer> {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(30000)]);
    try {
        signal.throwIfAborted();
        const charge = await meter?.reserve(reserveCpxVoiceCost(text, profile.style));
        return await requestCpxVoice(apiKey, text, signal, profile, true, prepared, charge);
    } catch (error) {
        const lostPreparedConnection = Boolean(prepared) && error instanceof CpxVoiceConnectionError;
        const retryable = lostPreparedConnection || error instanceof CpxAudioMismatchError || error instanceof CpxVoiceRequestError;
        if (!retryable || signal.aborted) {
            prepared?.close();
            throw error;
        }
        const charge = await meter?.reserve(reserveCpxVoiceCost(text, profile.style));
        return requestCpxVoice(apiKey, text, signal, profile, lostPreparedConnection, undefined, charge);
    }
}

export async function speakCpxPatient(
    apiKey: string, uid: string, caseId: string, text: string, signal: AbortSignal, profile: CpxRealtimeVoiceProfile,
    preparationId?: string, meter?: CpxProviderMeter,
): Promise<{ wav: Buffer; reused: boolean }> {
    signal.throwIfAborted();
    const prepared = preparationId ? takePreparedVoice(JSON.stringify([uid, caseId, preparationId])) : undefined;
    const key = JSON.stringify([uid, caseId, profile.voice, profile.speed, profile.style, text]);
    const cached = verifiedPatientAudio.get(key);
    if (cached && cached.expiresAt > Date.now()) {
        verifiedPatientAudio.delete(key);
        verifiedPatientAudio.set(key, cached);
        prepared?.close();
        return { wav: cached.wav, reused: true };
    }
    verifiedPatientAudio.delete(key);
    const wav = await speakCpxRealtime(apiKey, text, signal, profile, prepared, meter);
    signal.throwIfAborted();
    if (wav.length <= MAX_CACHED_WAV_BYTES) {
        verifiedPatientAudio.set(key, { wav, expiresAt: Date.now() + VERIFIED_AUDIO_TTL });
        if (verifiedPatientAudio.size > MAX_VERIFIED_AUDIO_ENTRIES) {
            const oldest = verifiedPatientAudio.keys().next().value;
            if (oldest !== undefined) verifiedPatientAudio.delete(oldest);
        }
    }
    return { wav, reused: false };
}

function requestCpxVoice(
    apiKey: string, text: string, signal: AbortSignal, profile: CpxRealtimeVoiceProfile,
    pipelineResponse = false, prepared?: WebSocket, charge?: CpxProviderCharge,
): Promise<Buffer> {
    if (signal.aborted) {
        prepared?.close();
        charge?.complete(0);
        return Promise.reject(signal.reason);
    }
    return new Promise((resolve, reject) => {
        const socket = prepared ?? openCpxVoiceSocket(apiKey);
        const chunks: Buffer[] = [];
        let transcript = '';
        let bytes = 0;
        const input = { type: 'message', role: 'user', content: [{ type: 'input_text', text }] };
        let configured = false;
        let dispatched = false;
        let settled = false;
        const timer = setTimeout(() => finish(new Error('CPX voice timed out')), 30000);
        const abort = () => finish(new Error('CPX voice request canceled'));

        function finish(error?: Error) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
            socket.close();
            if (!dispatched) charge?.complete(0);
            if (error) reject(error);
            else resolve(pcmToCpxWav(Buffer.concat(chunks)));
        }

        socket.on('error', () => finish(new CpxVoiceConnectionError('CPX Realtime connection failed')));
        socket.on('close', () => finish(new CpxVoiceConnectionError('CPX Realtime ended early')));
        const sendRequest = () => {
            try {
                socket.send(JSON.stringify({
                    type: 'session.update',
                    session: {
                        type: 'realtime',
                        model: REALTIME_TTS_MODEL,
                        output_modalities: ['audio'],
                        instructions: 'Read only the Korean text in the user message verbatim. ' + profile.style +
                            ' Preserve every fact, number, duration, negative and question. Do not add or rephrase words.',
                        audio: { output: { voice: profile.voice, speed: profile.speed, format: { type: 'audio/pcm', rate: SAMPLE_RATE } } },
                    },
                }));
                if (pipelineResponse) {
                    dispatched = true;
                    socket.send(JSON.stringify({
                        type: 'response.create',
                        response: {
                            conversation: 'none',
                            input: [input],
                            output_modalities: ['audio'],
                            max_output_tokens: CPX_REALTIME_MAX_OUTPUT_TOKENS,
                            reasoning: { effort: 'minimal' },
                        },
                    }));
                }
            } catch {
                finish(new CpxVoiceConnectionError('CPX Realtime request could not be sent'));
            }
        };
        socket.on('message', raw => {
            try {
                const event = JSON.parse(raw.toString());
                if (event.type === 'error') {
                    const code = typeof event.error?.code === 'string' ? event.error.code : 'unknown';
                    const message = 'CPX Realtime error: ' + code;
                    finish(event.error?.type === 'invalid_request_error' ? new CpxVoiceRequestError(message) : new Error(message));
                } else if (event.type === 'session.updated' && !configured) {
                    configured = true;
                    if (!pipelineResponse) {
                        socket.send(JSON.stringify({ type: 'conversation.item.create', item: input }));
                        dispatched = true;
                        socket.send(JSON.stringify({ type: 'response.create', response: { output_modalities: ['audio'], max_output_tokens: CPX_REALTIME_MAX_OUTPUT_TOKENS } }));
                    }
                } else if (event.type === 'response.output_audio.delta') {
                    const chunk = Buffer.from(event.delta, 'base64');
                    bytes += chunk.length;
                    if (bytes > MAX_AUDIO_BYTES) finish(new Error('CPX voice exceeds response limit'));
                    else chunks.push(chunk);
                } else if (event.type === 'response.output_audio_transcript.delta') {
                    transcript += event.delta;
                } else if (event.type === 'response.output_audio_transcript.done') {
                    transcript = event.transcript || transcript;
                } else if (event.type === 'response.done') {
                    charge?.complete(cpxVoiceUsageCost(event.response?.usage));
                    if (!configured || event.response?.status !== 'completed' || !bytes || bytes % 2 ||
                        !matchesCpxAudioTranscript(text, transcript)) {
                        finish(new CpxAudioMismatchError('CPX voice transcript did not match the approved reply'));
                    } else {
                        finish();
                    }
                }
            } catch {
                finish(new Error('CPX Realtime returned an invalid event'));
            }
        });
        if (signal.aborted) {
            abort();
            return;
        }
        signal.addEventListener('abort', abort, { once: true });
        if (socket.readyState === WebSocket.OPEN) sendRequest();
        else socket.once('open', sendRequest);
    });
}
