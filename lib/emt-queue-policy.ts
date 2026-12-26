export const EMT_QUEUE_VERSION = 1;
export const EMT_QUEUE_PROJECT = 'amcgi-bulletin';
export const EMT_QUEUE_REGION = 'asia-northeast3';
export const EMT_QUEUE_NAME = 'emt-analysis';
export const EMT_TASK_WORKER_ORIGIN = 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app';
export const EMT_TASK_WORKER_PATH = '/api/internal/emt-worker';
export const EMT_TASK_DISPATCHER = 'emt-task-dispatcher@amcgi-bulletin.iam.gserviceaccount.com';

export const EMT_JOB_MAX_ATTEMPTS = 3;
export const EMT_JOB_DEADLINE_MS = 45 * 60_000;
export const EMT_WORKER_LEASE_MS = 10 * 60_000;
export const EMT_TASK_HTTP_DEADLINE_SECONDS = 480;
export const EMT_JOB_RETRY_DELAY_MS = 30_000;
export const EMT_DISPATCH_RETRY_MS = 15_000;

export function isQueuedEmtJob(value: Record<string, unknown> | undefined) {
    return value?.queueVersion === EMT_QUEUE_VERSION;
}

export function isValidEmtJobId(value: unknown): value is string {
    return typeof value === 'string' && /^emt-[a-zA-Z0-9_-]{1,120}$/.test(value);
}

export function newEmtQueueFields(cycleId: string, mode: 'cloud' | 'local', now = Date.now()) {
    return {
        queueVersion: EMT_QUEUE_VERSION,
        queueMode: mode,
        queueCycleId: cycleId,
        queueDeadlineAt: now + EMT_JOB_DEADLINE_MS,
        queueDispatchPending: true,
        queueDispatchAttemptAt: 0,
        queueAttempts: 0,
        queueLeaseToken: null,
        queueLeaseUntil: 0,
        progress: 35,
        progressMessage: '분석 작업 대기 중...',
    };
}

