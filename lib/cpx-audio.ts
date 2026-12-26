// Keep the browser's existing MediaRecorder capture, but submit PCM so the
// server can calculate duration from actual sample bytes rather than an
// untrusted container header or a client claim about recording duration.
export const CPX_RECORDING_MAX_SECONDS = 90;
export const CPX_AUDIO_MAX_SECONDS = CPX_RECORDING_MAX_SECONDS + 2;
const PCM_HEADER_BYTES = 44;
const MIN_SAMPLE_RATE = 8000;
const MAX_SAMPLE_RATE = 96000;

function writeTag(view: DataView, offset: number, tag: string) {
    for (let index = 0; index < tag.length; index++) view.setUint8(offset + index, tag.charCodeAt(index));
}

function hasTag(view: DataView, offset: number, tag: string): boolean {
    return [...tag].every((char, index) => view.getUint8(offset + index) === char.charCodeAt(0));
}

type RecordedSamples = Pick<AudioBuffer, 'sampleRate' | 'length' | 'numberOfChannels' | 'getChannelData'>;

export function encodeCpxPcmWav(audio: RecordedSamples): ArrayBuffer {
    const { sampleRate, length, numberOfChannels } = audio;
    if (!Number.isInteger(sampleRate) || sampleRate < MIN_SAMPLE_RATE || sampleRate > MAX_SAMPLE_RATE ||
        !Number.isInteger(length) || length <= 0 || length / sampleRate > CPX_AUDIO_MAX_SECONDS || numberOfChannels < 1) {
        throw new Error('녹음은 90초 이내로 나누어 말씀해 주세요.');
    }
    const bytes = length * 2;
    const buffer = new ArrayBuffer(PCM_HEADER_BYTES + bytes);
    const view = new DataView(buffer);
    writeTag(view, 0, 'RIFF');
    view.setUint32(4, bytes + 36, true);
    writeTag(view, 8, 'WAVE');
    writeTag(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeTag(view, 36, 'data');
    view.setUint32(40, bytes, true);
    const channels = Array.from({ length: numberOfChannels }, (_, index) => audio.getChannelData(index));
    for (let index = 0; index < length; index++) {
        let sample = 0;
        for (const channel of channels) sample += channel[index];
        sample = Math.max(-1, Math.min(1, sample / numberOfChannels));
        view.setInt16(PCM_HEADER_BYTES + index * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
    }
    return buffer;
}

export function getCpxPcmDuration(buffer: ArrayBuffer): number | null {
    if (buffer.byteLength <= PCM_HEADER_BYTES) return null;
    const view = new DataView(buffer);
    const sampleRate = view.getUint32(24, true);
    const dataBytes = view.getUint32(40, true);
    // Canonical mono 16-bit PCM only, with no hidden or trailing payload.
    if (!hasTag(view, 0, 'RIFF') || !hasTag(view, 8, 'WAVE') || !hasTag(view, 12, 'fmt ') || !hasTag(view, 36, 'data') ||
        view.getUint32(4, true) !== buffer.byteLength - 8 || view.getUint32(16, true) !== 16 ||
        view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1 ||
        sampleRate < MIN_SAMPLE_RATE || sampleRate > MAX_SAMPLE_RATE || view.getUint32(28, true) !== sampleRate * 2 ||
        view.getUint16(32, true) !== 2 || view.getUint16(34, true) !== 16 ||
        dataBytes !== buffer.byteLength - PCM_HEADER_BYTES || dataBytes % 2 !== 0) return null;
    return dataBytes / (sampleRate * 2);
}

export async function decodeCpxRecording(blob: Blob): Promise<Blob> {
    const audioWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
    const AudioContextClass = window.AudioContext || audioWindow.webkitAudioContext;
    if (!AudioContextClass) throw new Error('이 브라우저에서 녹음 길이를 확인할 수 없습니다.');
    let context: AudioContext;
    try { context = new AudioContextClass({ sampleRate: 24000 }); }
    catch { context = new AudioContextClass(); }
    try {
        const decoded = await context.decodeAudioData(await blob.arrayBuffer());
        return new Blob([encodeCpxPcmWav(decoded)], { type: 'audio/wav' });
    } finally {
        if (context.state !== 'closed') await context.close().catch(() => undefined);
    }
}
