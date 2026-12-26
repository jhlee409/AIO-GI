import { createHash, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { Firestore } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import type { CpxProviderCharge, CpxProviderMeter } from './cpx-provider-cost';

export type CpxLane = 'chat' | 'transcribe' | 'voice' | 'prepare';
export const CPX_USAGE_COLLECTION = '_cpx_api_usage';
const MINUTE = 60_000;
const KST_OFFSET = 9 * 60 * MINUTE;
const LEASE_MS = 120_000;
const PREPARE_LEASE_MS = 20_000;

// Parallel chat and voice preparation share one Firestore document. Avoid
// contending transactions from the same Node.js process without serializing
// the external AI requests. Firestore remains authoritative across processes.
const processGlobal = globalThis as typeof globalThis & {
    aioGiCpxUsageTransactionQueues?: Map<string, Promise<void>>;
};
const transactionQueues = processGlobal.aioGiCpxUsageTransactionQueues ??= new Map<string, Promise<void>>();

async function queueAccountTransaction<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = transactionQueues.get(key) ?? Promise.resolve();
    const pending = previous.then(operation);
    const tail = pending.then(() => undefined, () => undefined);
    transactionQueues.set(key, tail);
    try {
        return await pending;
    } finally {
        if (transactionQueues.get(key) === tail) transactionQueues.delete(key);
    }
}

export interface CpxUsageLimits {
    requestsPerMinute: number;
    requestsPerDay: number;
    providerCallsPerMinute: number;
    providerCallsPerDay: number;
    providerCallsPerMonth: number;
    dailyBudgetMicros: number;
    monthlyBudgetMicros: number;
}

function positive(value: string | undefined, fallback: number, max: number): number {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= max ? parsed : fallback;
}

function dollars(value: string | undefined, fallback: number): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0.01 && parsed <= 10000
        ? Math.round(parsed * 1_000_000) : fallback * 1_000_000;
}

export function getCpxUsageLimits(env: Record<string, string | undefined> = process.env): CpxUsageLimits {
    return {
        requestsPerMinute: positive(env.CPX_USER_REQUESTS_PER_MINUTE, 60, 300),
        requestsPerDay: positive(env.CPX_USER_REQUESTS_PER_DAY, 1200, 20000),
        providerCallsPerMinute: positive(env.CPX_USER_PROVIDER_CALLS_PER_MINUTE, 45, 300),
        providerCallsPerDay: positive(env.CPX_USER_PROVIDER_CALLS_PER_DAY, 800, 20000),
        providerCallsPerMonth: positive(env.CPX_USER_PROVIDER_CALLS_PER_MONTH, 8000, 200000),
        dailyBudgetMicros: dollars(env.CPX_USER_DAILY_BUDGET_USD, 10),
        monthlyBudgetMicros: dollars(env.CPX_USER_MONTHLY_BUDGET_USD, 60),
    };
}

type Period = { day: string; month: string; dayReset: number; monthReset: number };
function period(now: number): Period {
    const local = new Date(now + KST_OFFSET);
    const date = local.toISOString();
    const year = local.getUTCFullYear(), month = local.getUTCMonth();
    return {
        day: date.slice(0, 10), month: date.slice(0, 7),
        dayReset: Date.UTC(year, month, local.getUTCDate() + 1) - KST_OFFSET,
        monthReset: Date.UTC(year, month + 1, 1) - KST_OFFSET,
    };
}

type Lease = { id: string; lane: CpxLane; expiresAt: number };
type UsageState = {
    version: 1;
    day: { key: string; requests: number; calls: number; costMicros: number };
    month: { key: string; calls: number; costMicros: number };
    requestTimes: number[];
    providerTimes: number[];
    leases: Lease[];
};

function refreshState(raw: UsageState | undefined, now: number): UsageState {
    const keys = period(now);
    if (raw && raw.version !== 1) throw new Error('Invalid CPX usage record');
    return {
        version: 1,
        day: raw?.day.key === keys.day ? { ...raw.day } : { key: keys.day, requests: 0, calls: 0, costMicros: 0 },
        month: raw?.month.key === keys.month ? { ...raw.month } : { key: keys.month, calls: 0, costMicros: 0 },
        requestTimes: (raw?.requestTimes ?? []).filter(time => time > now - MINUTE),
        providerTimes: (raw?.providerTimes ?? []).filter(time => time > now - MINUTE),
        leases: (raw?.leases ?? []).filter(lease => lease.expiresAt > now),
    };
}

export class CpxQuotaError extends Error {
    constructor(readonly code: string, message: string, readonly status = 429, readonly retryAfter?: number) {
        super(message);
        this.name = 'CpxQuotaError';
    }
}

function unavailable(): CpxQuotaError {
    return new CpxQuotaError('CPX_USAGE_UNAVAILABLE', 'CPX 사용량을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.', 503, 5);
}

function limit(code: string, message: string, retryAfter: number): never {
    throw new CpxQuotaError(code, message, 429, Math.max(1, Math.ceil(retryAfter)));
}

function checkMinute(times: number[], maximum: number, now: number): void {
    if (times.length >= maximum) {
        limit('CPX_RATE_LIMIT', 'CPX 요청이 잠시 너무 많았습니다. 잠시 후 다시 시도해 주세요.', (Math.min(...times) + MINUTE - now) / 1000);
    }
}

export function cpxQuotaResponse(error: unknown): NextResponse | null {
    if (!(error instanceof CpxQuotaError)) return null;
    return NextResponse.json({ error: error.message, code: error.code, retryAfter: error.retryAfter }, {
        status: error.status,
        headers: { 'Cache-Control': 'no-store', ...(error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {}) },
    });
}

export interface CpxUsageSession extends CpxProviderMeter {
    finish(): Promise<void>;
}

type Reservation = { day: string; month: string; maximum: number; actual: number | null };

/** One server-authorized document per normalized roster email. All instances
 * contend on the same transaction; provider calls happen only after commit. */
export async function startCpxRequest(email: string, lane: CpxLane, options: {
    db?: Firestore; now?: () => number; limits?: CpxUsageLimits;
} = {}): Promise<CpxUsageSession> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) throw unavailable();
    const now = options.now ?? Date.now;
    const limits = options.limits ?? getCpxUsageLimits();
    const id = randomUUID();
    const key = createHash('sha256').update(normalized).digest('hex');
    let db: Firestore;
    try { db = options.db ?? getAdminDb(); } catch { throw unavailable(); }
    const ref = db.collection(CPX_USAGE_COLLECTION).doc(key);
    const reservations: Reservation[] = [];

    async function transact<T>(operation: (state: UsageState, time: number) => T): Promise<T> {
        try {
            return await queueAccountTransaction(key, () => db.runTransaction(async tx => {
                const snapshot = await tx.get(ref);
                const time = now();
                const state = refreshState(snapshot.data() as UsageState | undefined, time);
                const result = operation(state, time);
                tx.set(ref, state);
                return result;
            }, { maxAttempts: 3 }));
        } catch (error) {
            if (error instanceof CpxQuotaError) throw error;
            throw unavailable();
        }
    }

    await transact((state, time) => {
        checkMinute(state.requestTimes, limits.requestsPerMinute, time);
        if (state.day.requests >= limits.requestsPerDay) {
            limit('CPX_DAILY_REQUEST_LIMIT', '오늘의 CPX 요청 한도에 도달했습니다. 내일 다시 이용해 주세요.', (period(time).dayReset - time) / 1000);
        }
        if (state.leases.some(lease => lease.lane === lane)) {
            limit('CPX_CONCURRENT_LIMIT', '같은 종류의 CPX 요청을 처리 중입니다. 완료된 뒤 다시 시도해 주세요.', 3);
        }
        state.requestTimes.push(time);
        state.day.requests++;
        state.leases.push({ id, lane, expiresAt: time + (lane === 'prepare' ? PREPARE_LEASE_MS : LEASE_MS) });
    });

    let finishing: Promise<void> | undefined;
    return {
        async reserve(maximumMicros): Promise<CpxProviderCharge> {
            if (finishing || !Number.isSafeInteger(maximumMicros) || maximumMicros < 0) throw unavailable();
            const reservation = await transact<Reservation>((state, time) => {
                const keys = period(time);
                if (!state.leases.some(lease => lease.id === id)) {
                    throw new CpxQuotaError('CPX_REQUEST_EXPIRED', '요청 시간이 초과되었습니다. 다시 시도해 주세요.', 429, 1);
                }
                checkMinute(state.providerTimes, limits.providerCallsPerMinute, time);
                if (state.day.calls >= limits.providerCallsPerDay) {
                    limit('CPX_DAILY_CALL_LIMIT', '오늘의 CPX AI 호출 한도에 도달했습니다. 내일 다시 이용해 주세요.', (keys.dayReset - time) / 1000);
                }
                if (state.month.calls >= limits.providerCallsPerMonth) {
                    limit('CPX_MONTHLY_CALL_LIMIT', '이번 달 CPX AI 호출 한도에 도달했습니다. 관리자에게 문의해 주세요.', (keys.monthReset - time) / 1000);
                }
                if (maximumMicros > 0 && state.day.costMicros + maximumMicros > limits.dailyBudgetMicros) {
                    limit('CPX_DAILY_COST_LIMIT', '오늘의 CPX AI 사용 비용 한도에 도달했습니다. 내일 다시 이용해 주세요.', (keys.dayReset - time) / 1000);
                }
                if (maximumMicros > 0 && state.month.costMicros + maximumMicros > limits.monthlyBudgetMicros) {
                    limit('CPX_MONTHLY_COST_LIMIT', '이번 달 CPX AI 사용 비용 한도에 도달했습니다. 관리자에게 문의해 주세요.', (keys.monthReset - time) / 1000);
                }
                state.providerTimes.push(time);
                state.day.calls++;
                state.month.calls++;
                state.day.costMicros += maximumMicros;
                state.month.costMicros += maximumMicros;
                return { day: keys.day, month: keys.month, maximum: maximumMicros, actual: null } satisfies Reservation;
            });
            reservations.push(reservation);
            return { complete(actual) {
                if (reservation.actual === null && actual !== null && Number.isSafeInteger(actual) && actual >= 0) {
                    reservation.actual = actual;
                }
            } };
        },
        finish() {
            finishing ??= transact(state => {
                // A retry or expired lease cannot refund twice. If the process
                // died before reconciliation, keep the conservative reservation.
                if (!state.leases.some(lease => lease.id === id)) return;
                for (const reservation of reservations) {
                    const difference = (reservation.actual ?? reservation.maximum) - reservation.maximum;
                    if (reservation.day === state.day.key) state.day.costMicros = Math.max(0, state.day.costMicros + difference);
                    if (reservation.month === state.month.key) state.month.costMicros = Math.max(0, state.month.costMicros + difference);
                }
                state.leases = state.leases.filter(lease => lease.id !== id);
            }).catch(() => { console.warn('CPX usage reconciliation unavailable; reservation retained until lease expiry'); });
            return finishing;
        },
    };
}
