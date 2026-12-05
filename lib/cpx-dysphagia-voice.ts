import WebSocket from 'ws';
import { CPX_DYSPHAGIA_TTS_MODEL } from './cpx-dysphagia';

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

function normalizeSpeech(text: string) {
    return text.normalize('NFKC').toLowerCase()
        .replace(/(석|세|삼)(?=\s*(개\s*월|달))/g, '3')
        .replace(/(넉|네|사)(?=\s*(킬로그램|킬로|kg))/g, '4')
        .replace(/(오|다섯)(?=\s*년)/g, '5')
        .replace(/(이|두)(?=\s*주)/g, '2')
        .replace(/킬로그램|킬로/g, 'kg')
        .replace(/(?<=[0-9])\s*(?:개\s*월|달)/g, '개월')
        .replace(/[^\p{L}\p{N}]/gu, '');
}

export function matchesCpxAudioTranscript(expected: string, transcript: string): boolean {
    return Boolean(transcript.trim()) && normalizeSpeech(expected) === normalizeSpeech(transcript);
}

class CpxAudioMismatchError extends Error {}

export async function speakCpxDysphagia(
    apiKey: string, text: string, requestSignal: AbortSignal
): Promise<Buffer> {
    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(30000)]);
    try {
        return await requestCpxVoice(apiKey, text, signal);
    } catch (error) {
        if (!(error instanceof CpxAudioMismatchError) || signal.aborted) throw error;
        return requestCpxVoice(apiKey, text, signal);
    }
}

function requestCpxVoice(
    apiKey: string, text: string, signal: AbortSignal
): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const endpoint = new URL('wss://api.openai.com/v1/realtime');
        endpoint.searchParams.set('model', CPX_DYSPHAGIA_TTS_MODEL);
        const socket = new WebSocket(endpoint, { headers: { Authorization: 'Bearer ' + apiKey }, handshakeTimeout: 10000 });
        const chunks: Buffer[] = [];
        let transcript = '';
        let bytes = 0;
        let requested = false;
        let settled = false;
        const timer = setTimeout(() => finish(new Error('CPX voice timed out')), 30000);
        const abort = () => finish(new Error('CPX voice request canceled'));

        function finish(error?: Error) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
            socket.close();
            if (error) reject(error);
            else resolve(pcmToCpxWav(Buffer.concat(chunks)));
        }

        socket.on('error', () => finish(new Error('CPX Realtime connection failed')));
        socket.on('close', () => finish(new Error('CPX Realtime ended early')));
        socket.on('open', () => {
            socket.send(JSON.stringify({
                type: 'session.update',
                session: {
                    type: 'realtime',
                    model: CPX_DYSPHAGIA_TTS_MODEL,
                    output_modalities: ['audio'],
                    instructions: 'Read only the Korean text in the user message verbatim. Use a calm, slightly unhurried older Korean male patient voice. Preserve every fact, number, duration, negative and question. Do not add or rephrase words.',
                    audio: { output: { voice: 'cedar', format: { type: 'audio/pcm', rate: SAMPLE_RATE } } },
                },
            }));
        });
        socket.on('message', raw => {
            try {
                const event = JSON.parse(raw.toString());
                if (event.type === 'error') {
                    const code = typeof event.error?.code === 'string' ? event.error.code : 'unknown';
                    finish(new Error('CPX Realtime error: ' + code));
                } else if (event.type === 'session.updated' && !requested) {
                    requested = true;
                    socket.send(JSON.stringify({
                        type: 'conversation.item.create',
                        item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
                    }));
                    socket.send(JSON.stringify({ type: 'response.create', response: { output_modalities: ['audio'] } }));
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
                    if (event.response?.status !== 'completed' || !bytes || bytes % 2 ||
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
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
    });
}
