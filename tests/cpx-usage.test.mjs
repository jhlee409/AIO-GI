import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import * as cost from '../lib/cpx-provider-cost.ts';
import * as audio from '../lib/cpx-audio.ts';
import * as errorHandler from '../lib/error-handler.ts';

const require = createRequire(import.meta.url);
function load(file, imports, globals = {}) {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const exports = {};
    vm.runInNewContext(compiled.outputText, {
        exports, process, console, AbortSignal, File, Blob, FormData, TextEncoder, Date, ...globals,
        require(id) {
            if (id in imports) return imports[id];
            if (id.startsWith('node:')) return require(id);
            throw new Error('Unexpected import ' + id);
        },
    });
    return exports;
}

class NextResponse {
    constructor(body, options = {}) { this.body = body; this.status = options.status ?? 200; this.headers = options.headers ?? {}; }
    static json(body, options) { return new NextResponse(body, options); }
}

function fakeFirestore() {
    const rows = new Map();
    let queue = Promise.resolve();
    return {
        rows,
        collection: name => ({ doc: key => `${name}/${key}` }),
        runTransaction(operation) {
            const pending = queue.then(async () => {
                const writes = new Map();
                const result = await operation({
                    get: async key => ({ data: () => rows.has(key) ? structuredClone(rows.get(key)) : undefined }),
                    set: (key, value) => writes.set(key, structuredClone(value)),
                });
                for (const [key, value] of writes) rows.set(key, value);
                return result;
            });
            queue = pending.catch(() => undefined);
            return pending;
        },
    };
}

const usage = load('lib/cpx-usage.ts', {
    'next/server': { NextResponse },
    '@/lib/firebase-admin': { getAdminDb: () => { throw new Error('production access forbidden'); } },
});
const defaultLimits = usage.getCpxUsageLimits({});
function fixture(overrides = {}, timestamp = Date.parse('2026-12-26T05:00:00Z')) {
    const db = fakeFirestore();
    let time = timestamp;
    const options = { db, now: () => time, limits: { ...defaultLimits, ...overrides } };
    return {
        db, options, advance: milliseconds => { time += milliseconds; },
        start: (email = 'Learner@example.test', lane = 'chat') => usage.startCpxRequest(email, lane, options),
        state: () => [...db.rows.values()][0],
    };
}
const code = expected => error => error.code === expected && error.status === 429;

test('per-account shared concurrency admits chat plus one preparation and voice, but never two chat requests', async () => {
    const f = fixture();
    const parallel = await Promise.allSettled([f.start(), f.start('learner@EXAMPLE.TEST', 'chat')]);
    assert.equal(parallel.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(parallel.find(result => result.status === 'rejected').reason.code, 'CPX_CONCURRENT_LIMIT');
    const first = parallel.find(result => result.status === 'fulfilled').value;
    const prepare = await f.start(undefined, 'prepare');
    const voice = await f.start(undefined, 'voice');
    const transcription = await f.start(undefined, 'transcribe');
    await assert.rejects(f.start(undefined, 'prepare'), code('CPX_CONCURRENT_LIMIT'));
    const other = await f.start('other@example.test');
    assert.equal(f.db.rows.size, 2);
    for (const key of f.db.rows.keys()) assert.match(key, /^_cpx_api_usage\/[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify([...f.db.rows]), /example\.test/i);
    await Promise.all([first.finish(), prepare.finish(), voice.finish(), transcription.finish(), other.finish()]);
    await (await f.start()).finish();
    assert.equal(f.state().leases.length, 0);
});

test('same-process quota transactions for one email do not contend; different accounts can proceed in parallel', async () => {
    const f = fixture();
    const transact = f.db.runTransaction;
    let active = 0, maximum = 0;
    f.db.runTransaction = async operation => {
        active++;
        maximum = Math.max(maximum, active);
        try {
            await new Promise(resolve => setTimeout(resolve, 15));
            return await transact(operation);
        } finally { active--; }
    };
    const [chat, prepare, voice] = await Promise.all([
        f.start(undefined, 'chat'), f.start(undefined, 'prepare'), f.start(undefined, 'voice'),
    ]);
    assert.equal(maximum, 1, 'one account should have one local transaction at a time');
    await Promise.all([chat.reserve(10), prepare.reserve(0), voice.reserve(10)]);
    await Promise.all([chat.finish(), prepare.finish(), voice.finish()]);
    assert.equal(maximum, 1);
    maximum = 0;
    const [first, second] = await Promise.all([f.start('first@example.test'), f.start('second@example.test')]);
    assert.equal(maximum, 2, 'different accounts must not share a local queue');
    await Promise.all([first.finish(), second.finish()]);
});

test('rolling request and provider windows, daily and monthly call counters block before inference', async () => {
    const f = fixture({ requestsPerMinute: 3, requestsPerDay: 5, providerCallsPerMinute: 2, providerCallsPerDay: 3, providerCallsPerMonth: 4 });
    let session = await f.start();
    (await session.reserve(10)).complete(2);
    (await session.reserve(10)).complete(3);
    await assert.rejects(session.reserve(10), code('CPX_RATE_LIMIT'));
    await session.finish();
    await (await f.start()).finish();
    await (await f.start()).finish();
    await assert.rejects(f.start(), code('CPX_RATE_LIMIT'));
    f.advance(60_001);
    session = await f.start();
    (await session.reserve(10)).complete(1);
    await assert.rejects(session.reserve(10), code('CPX_DAILY_CALL_LIMIT'));
    await session.finish();
    await (await f.start()).finish();
    await assert.rejects(f.start(), code('CPX_DAILY_REQUEST_LIMIT'));
    f.advance(24 * 60 * 60 * 1000);
    session = await f.start();
    await session.reserve(10);
    await assert.rejects(session.reserve(10), code('CPX_MONTHLY_CALL_LIMIT'));
    await session.finish();
});

test('concurrent requests reserve the same cost budget, reconcile exactly once, and retain unknown usage', async () => {
    const f = fixture({ dailyBudgetMicros: 1000, monthlyBudgetMicros: 1200 });
    const chat = await f.start();
    const voice = await f.start(undefined, 'voice');
    const first = await chat.reserve(700);
    await assert.rejects(voice.reserve(400), code('CPX_DAILY_COST_LIMIT'));
    first.complete(100);
    await Promise.all([chat.finish(), chat.finish()]);
    assert.equal(f.state().day.costMicros, 100);
    await voice.reserve(400);
    await voice.finish();
    assert.equal(f.state().day.costMicros, 500, 'missing provider usage retains the reservation');
    assert.equal(f.state().day.calls, 2);
    f.advance(24 * 60 * 60 * 1000);
    const next = await f.start();
    await assert.rejects(next.reserve(701), code('CPX_MONTHLY_COST_LIMIT'));
    await next.finish();
    const cached = await f.start(undefined, 'voice');
    await cached.finish();
    assert.equal(f.state().day.calls, 0, 'a local or cached reply needs no AI reservation');
});

test('lease expiry recovers from crashed instances and KST day/month reset preserves correct accounting', async () => {
    const f = fixture({ dailyBudgetMicros: 1000, monthlyBudgetMicros: 1000 }, Date.parse('2026-12-31T14:59:50Z'));
    const first = await f.start();
    const charge = await first.reserve(600);
    const warm = await f.start(undefined, 'prepare');
    await warm.reserve(0);
    f.advance(11_000);
    await assert.rejects(f.start(), code('CPX_CONCURRENT_LIMIT'));
    charge.complete(100);
    await first.finish();
    assert.equal(f.state().day.key, '2027-01-01');
    assert.equal(f.state().month.key, '2027-01');
    assert.equal(f.state().day.costMicros, 0);
    f.advance(10_000);
    const replacement = await f.start(undefined, 'prepare');
    await warm.finish(); // an expired old owner cannot release the replacement
    await assert.rejects(f.start(undefined, 'prepare'), code('CPX_CONCURRENT_LIMIT'));
    await replacement.finish();
    const crash = await f.start();
    await crash.reserve(300);
    f.advance(120_001);
    const recovered = await f.start();
    await assert.rejects(crash.reserve(1), code('CPX_REQUEST_EXPIRED'));
    await crash.finish();
    assert.equal(f.state().day.costMicros, 300);
    await recovered.finish();
});

test('usage store outages fail closed with actionable status and retry header', async () => {
    const broken = fakeFirestore();
    broken.runTransaction = async () => { throw new Error('simulated outage'); };
    await assert.rejects(usage.startCpxRequest('learner@example.test', 'chat', { db: broken }), error => {
        assert.equal(error.code, 'CPX_USAGE_UNAVAILABLE');
        const response = usage.cpxQuotaResponse(error);
        assert.equal(response.status, 503);
        assert.equal(response.headers['Retry-After'], '5');
        return true;
    });
});

test('cost estimates price tokens, cache writes, actual audio duration, and token-billed voice in micro-USD', () => {
    assert.equal(cost.cpxTextUsageCost('gpt-6.2-sol', { input_tokens: 1000, output_tokens: 100,
        input_tokens_details: { cached_tokens: 200, cache_write_tokens: 300 } }), 2770);
    assert.equal(cost.cpxTextUsageCost('gpt-6-luna', { prompt_tokens: 100, completion_tokens: 50 }), 35);
    assert.equal(cost.cpxTranscriptionUsageCost('gpt-transcribe', { seconds: 8 }, 7), 600);
    assert.equal(cost.cpxTranscriptionUsageCost('gpt-transcribe', undefined, 6), 450);
    assert.equal(cost.cpxVoiceUsageCost({ input_tokens: 100, output_tokens: 120,
        input_token_details: { audio_tokens: 0 }, output_token_details: { audio_tokens: 100 } }), 2108);
    assert.ok(cost.reserveCpxVoiceCost('아스피린은 먹지 않았어요.', '차분하게') > 2108);
    assert.equal(cost.cpxTextUsageCost('gpt-6.2-sol', undefined), null);
});

function wave(seconds = 1) {
    const sampleRate = 24000;
    const length = Math.floor(seconds * sampleRate);
    return audio.encodeCpxPcmWav({ sampleRate, length, numberOfChannels: 1, getChannelData: () => new Float32Array(length) });
}

test('PCM recording duration is calculated from sample bytes, including forged headers and trailing data', () => {
    const valid = wave(2.5);
    assert.equal(audio.getCpxPcmDuration(valid), 2.5);
    const forged = valid.slice(0);
    new DataView(forged).setUint32(40, 2, true);
    assert.equal(audio.getCpxPcmDuration(forged), null);
    const trailing = new ArrayBuffer(valid.byteLength + 2);
    new Uint8Array(trailing).set(new Uint8Array(valid));
    assert.equal(audio.getCpxPcmDuration(trailing), null);
    assert.throws(() => wave(93), /90초/);
    assert.equal(audio.getCpxPcmDuration(wave(90)), 90);
});

function routeQuota(fail = false) {
    const calls = [], session = {
        async reserve(maximum) {
            if (fail) throw new usage.CpxQuotaError('CPX_DAILY_COST_LIMIT', '사용 한도', 429, 60);
            calls.push(maximum);
            return { complete(actual) { calls.push(actual); } };
        },
        async finish() { calls.push('finished'); },
    };
    return { calls, session, module: { startCpxRequest: async () => session, cpxQuotaResponse: usage.cpxQuotaResponse } };
}

test('transcription refuses tampered audio and cost-limited requests without calling OpenAI', async () => {
    let requests = 0;
    const run = async (buffer, fail = false) => {
        const quota = routeQuota(fail);
        const { POST } = load('app/api/cpx/transcribe/route.ts', {
            'next/server': { NextResponse }, '@/lib/api-auth': { requireUser: async () => ({ email: 'learner@example.test' }) },
            '@/lib/cpx-stt': { isSupportedAudioMimeType: () => true, getSafeAudioFileName: () => 'recording.wav',
                getCpxStructuredTranscriptionContext: () => ({ prompt: '한국어', keywords: [] }), normalizeCpxStructuredTranscript: (_id, value) => value },
            '@/lib/cpx-scenario-registry': { getStructuredCpxScenario: () => ({ caseId: 'cpx_07' }) },
            '@/lib/cpx-audio': audio, '@/lib/cpx-provider-cost': cost, '@/lib/cpx-usage': quota.module, '@/lib/error-handler': errorHandler,
        }, { fetch: async (_url, options) => { requests++; assert.equal(options.body.get('file').type, 'audio/wav');
            return { ok: true, json: async () => ({ text: '제균 치료를 받았나요?', usage: { type: 'duration', seconds: 1 } }) }; } });
        const form = new FormData();
        form.append('audio', new File([buffer], 'question.wav', { type: 'audio/wav' }));
        form.append('caseId', 'cpx_07');
        const response = await POST({ headers: new Headers(), signal: new AbortController().signal, formData: async () => form });
        return { response, calls: quota.calls };
    };
    assert.equal((await run(new ArrayBuffer(100))).response.status, 400);
    assert.equal((await run(wave(), true)).response.status, 429);
    assert.equal(requests, 0);
    const valid = await run(wave());
    assert.equal(valid.response.body.text, '제균 치료를 받았나요?');
    assert.equal(requests, 1);
    assert.deepEqual(valid.calls, [75, 75, 'finished']);
});

test('prepared voice holds its shared lease; denied generation and reused audio finish safely', async () => {
    const preparing = routeQuota();
    let release;
    const run = async (body, quota, cached = false) => {
        const { POST } = load('app/api/cpx/tts/route.ts', {
            'next/server': { NextResponse }, '@/lib/api-auth': { requireUser: async () => ({ email: 'user@example.test', uid: 'uid' }) },
            '@/lib/cpx-scenario-registry': { getStructuredCpxScenario: () => ({ caseId: 'cpx_07' }) },
            '@/lib/cpx-tts': { getCpxRealtimeVoiceProfile: () => ({ voice: 'cedar' }), sanitizeCpxTtsText: value => value },
            '@/lib/cpx-realtime-voice': { prepareCpxPatientVoice: async (_key, _uid, _case, _id, _signal, meter, onRelease) => {
                await meter.reserve(0); release = onRelease; return true;
            }, speakCpxPatient: async (_key, _uid, _case, _text, _signal, _profile, _id, meter) => {
                if (!cached) await meter.reserve(1000);
                return { wav: new Uint8Array(10), reused: cached };
            } },
            '@/lib/cpx-usage': quota.module, '@/lib/error-handler': errorHandler,
        });
        return POST({ headers: new Headers(), signal: new AbortController().signal, json: async () => body });
    };
    const prepared = await run({ action: 'prepare', caseId: 'cpx_07', preparationId: '12345678-1234-1234-1234-123456789012' }, preparing);
    assert.equal(prepared.status, 204);
    assert.deepEqual(preparing.calls, [0]);
    release();
    assert.deepEqual(preparing.calls, [0, 'finished']);
    const denied = routeQuota(true);
    assert.equal((await run({ text: '답변', caseId: 'cpx_07' }, denied)).status, 429);
    assert.deepEqual(denied.calls, ['finished']);
    const cached = routeQuota(true);
    const result = await run({ text: '답변', caseId: 'cpx_07' }, cached, true);
    assert.equal(result.headers['X-Cpx-Audio-Cache'], 'hit');
    assert.deepEqual(cached.calls, ['finished']);
});
