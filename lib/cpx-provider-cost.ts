// All prices are expressed in micro-USD per token (USD per million tokens).
// Standard model prices, including the 30-minute prompt-cache write rate.
const TEXT_RATES = {
    'gpt-6.2-sol': { input: 2, write: 2.5, cached: 0.1, output: 10 },
    'gpt-6-luna': { input: 0.1, write: 0.125, cached: 0.01, output: 0.5 },
} as const;

export type CpxTextModel = keyof typeof TEXT_RATES;
export const CPX_REALTIME_MAX_OUTPUT_TOKENS = 4096;

export interface CpxProviderCharge {
    complete(actualMicros: number | null): void;
}

export interface CpxProviderMeter {
    reserve(maximumMicros: number): Promise<CpxProviderCharge>;
}

function count(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

// A serialized request's UTF-8 byte length is a conservative token bound for
// its text, schema and prompt, with additional room for provider framing.
function inputTokenBound(serializedRequest: string): number {
    return new TextEncoder().encode(serializedRequest).length + 512;
}

export function reserveCpxTextCost(model: CpxTextModel, body: string, outputLimit: number): number {
    const rate = TEXT_RATES[model];
    return Math.ceil(inputTokenBound(body) * rate.write + outputLimit * rate.output);
}

export function cpxTextUsageCost(model: CpxTextModel, rawUsage: unknown): number | null {
    const usage = asRecord(rawUsage);
    const input = count(usage.input_tokens ?? usage.prompt_tokens);
    const output = count(usage.output_tokens ?? usage.completion_tokens);
    if (input === null || output === null) return null;
    const details = asRecord(usage.input_tokens_details ?? usage.prompt_tokens_details);
    const cached = count(details.cached_tokens) ?? 0;
    if (cached > input) return null;
    const written = count(details.cache_write_tokens) ?? (model === 'gpt-6.2-sol' ? input - cached : 0);
    if (cached + written > input) return null;
    const rate = TEXT_RATES[model];
    return Math.ceil((input - cached - written) * rate.input + cached * rate.cached + written * rate.write + output * rate.output);
}

export function reserveCpxTranscriptionCost(model: string, seconds: number): number {
    // GPT-Transcribe is billed by duration. Older configurable models are
    // token billed; reserve generously for audio, prompt and output tokens.
    return Math.ceil(model === 'gpt-transcribe' ? Math.ceil(seconds) * 75 : seconds * 1000 + 30000);
}

export function cpxTranscriptionUsageCost(model: string, rawUsage: unknown, validatedSeconds: number): number | null {
    const usage = asRecord(rawUsage);
    if (model === 'gpt-transcribe') {
        const seconds = typeof usage.seconds === 'number' && Number.isFinite(usage.seconds) && usage.seconds >= 0
            ? Math.max(validatedSeconds, usage.seconds) : validatedSeconds;
        return Math.ceil(seconds * 75);
    }
    if (model === 'whisper-1') return Math.ceil(validatedSeconds * 100);
    const input = count(usage.input_tokens);
    const output = count(usage.output_tokens);
    if (input === null || output === null) return null;
    const audio = count(asRecord(usage.input_token_details).audio_tokens);
    if (audio === null || audio > input) return null;
    const mini = model.startsWith('gpt-4o-mini-transcribe');
    if (!mini && !model.startsWith('gpt-4o-transcribe')) return null;
    return Math.ceil(audio * (mini ? 3 : 6) + (input - audio) * (mini ? 1.25 : 2.5) + output * (mini ? 5 : 10));
}

export function reserveCpxVoiceCost(text: string, style: string): number {
    // Realtime mini charges $20/M audio output tokens. Reserve at this
    // higher output rate for all output, including any reasoning tokens.
    return Math.ceil(inputTokenBound(JSON.stringify({ text, style })) * 0.6 + CPX_REALTIME_MAX_OUTPUT_TOKENS * 20);
}

export function cpxVoiceUsageCost(rawUsage: unknown): number | null {
    const usage = asRecord(rawUsage);
    const input = count(usage.input_tokens);
    const output = count(usage.output_tokens);
    if (input === null || output === null) return null;
    const inputAudio = count(asRecord(usage.input_token_details).audio_tokens);
    const outputAudio = count(asRecord(usage.output_token_details).audio_tokens);
    if (inputAudio === null || outputAudio === null || inputAudio > input || outputAudio > output) return null;
    // Charge uncached input rates conservatively; the actual billed cached
    // input cost may be lower, but never makes the user budget less safe.
    return Math.ceil((input - inputAudio) * 0.6 + inputAudio * 10 + (output - outputAudio) * 2.4 + outputAudio * 20);
}
