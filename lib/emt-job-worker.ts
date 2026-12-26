import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { Bucket } from '@google-cloud/storage';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { enqueueCloudEmtJob } from '@/lib/emt-cloud-tasks';
import { processEmtJob, cleanupEmtJobVideos, type EmtJobData, type EmtJobResult } from '@/lib/emt-processor';
import type { VideoAnalysisResult } from '@/lib/emt-analysis';
import { newResultMail, resultMailRef, type ResultMailRecord } from '@/lib/simulator-result-mail';
import { ensureEmtAnalysisRead, finishPrivateUpload, matchesUploadObject } from '@/lib/private-upload';
import { usesDedicatedUploadReaders } from '@/lib/runtime-identities';
import { parseJobTimestampMs, readTrainingCycle, TrainingCyclePaused, withCycleWriteLease } from '@/lib/training-cycle';
import type { HealthSample } from '@/lib/operations-health';
import {
    EMT_JOB_MAX_ATTEMPTS, EMT_JOB_RETRY_DELAY_MS, EMT_WORKER_LEASE_MS, EMT_DISPATCH_RETRY_MS,
    isQueuedEmtJob, isValidEmtJobId, EMT_QUEUE_VERSION,
} from '@/lib/emt-queue-policy';

interface QueueJob extends EmtJobData {
    status: 'pending' | 'processing' | 'completed' | 'failed';
    queueVersion: number;
    queueMode: 'cloud' | 'local';
    queueCycleId: string;
    queueDeadlineAt: number;
    queueDispatchPending: boolean;
    queueDispatchAttemptAt?: number;
    queueDispatchRevision?: number;
    queueAttempts: number;
    queueLeaseToken?: string | null;
    queueLeaseUntil?: number;
    queueAnalysisResult?: VideoAnalysisResult | null;
    queueFinalResult?: EmtJobResult | null;
}

export type WorkerOutcome = 'done' | 'retry';
const jobRef = (db: Firestore, jobId: string) => db.collection('emtJobs').doc(jobId);
const terminal = (status: string) => status === 'completed' || status === 'failed';
const iso = () => new Date().toISOString();
// Analysis responses are plain JSON; omit undefined optional metrics before persisting in Firestore.
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

class LeaseLost extends Error {}

async function updateOwnedJob(db: Firestore, jobId: string, token: string, fields: Record<string, unknown>, mail?: ResultMailRecord) {
    return db.runTransaction(async tx => {
        const ref = jobRef(db, jobId);
        const data = (await tx.get(ref)).data() as QueueJob | undefined;
        if (!data || data.queueLeaseToken !== token || terminal(data.status) ||
            Number(data.queueLeaseUntil) <= Date.now()) throw new LeaseLost('EMT worker lease lost');
        if (mail) tx.create(resultMailRef(db, mail.module, jobId), mail);
        tx.update(ref, fields);
    });
}

function finalJobFields(result: EmtJobResult) {
    const common = {
        status: result.success ? 'completed' : 'failed',
        updatedAt: iso(),
        completedAt: iso(),
        progress: result.success ? 100 : 0,
        progressMessage: result.success ? '분석 완료!' : '오류 발생',
        queueLeaseToken: null,
        queueLeaseUntil: 0,
        queueDispatchPending: false,
        queueAnalysisResult: null,
        queueFinalResult: null,
    };
    if (!result.success) return { ...common, error: result.error || 'EMT 분석 처리 중 오류가 발생했습니다.' };
    const { success: _success, retryable: _retryable, error: _error, ...metrics } = result;
    void _success; void _retryable; void _error;
    // Preserve all existing grading metrics and the original response structure.
    return { ...common, result: plain(metrics), error: null };
}

function timeoutResult(): EmtJobResult {
    return { success: false, error: '분석 서버의 자동 재시도 시간이 초과되었습니다. 원본 영상으로 다시 제출해 주세요.' };
}

/** Both Cloud Tasks and the local development dispatcher use this durable worker. */
export async function runQueuedEmtJob(db: Firestore, bucket: Bucket, jobId: string, requiredMode?: 'cloud' | 'local'): Promise<WorkerOutcome> {
    if (!isValidEmtJobId(jobId)) return 'done';
    try {
        // Hold the training-cycle lease until both the job and the upload have been finalized.
        return await withCycleWriteLease(db, async () => {
            const cycle = await readTrainingCycle(db);
            const claim = await db.runTransaction(async tx => {
                const ref = jobRef(db, jobId);
                const data = (await tx.get(ref)).data() as QueueJob | undefined;
                if (!data || data.queueVersion !== EMT_QUEUE_VERSION || terminal(data.status) ||
                    (requiredMode && data.queueMode !== requiredMode) || data.queueCycleId !== cycle.cycleId) return { kind: 'done' as const };
                const now = Date.now();
                if (Number(data.queueLeaseUntil) > now) return { kind: 'retry' as const };
                const token = randomUUID();
                const expired = data.queueDeadlineAt <= now || data.queueAttempts >= EMT_JOB_MAX_ATTEMPTS;
                const attempts = data.queueAttempts + (data.queueFinalResult || expired ? 0 : 1);
                tx.update(ref, {
                    status: 'processing', updatedAt: iso(), queueLeaseToken: token,
                    queueLeaseUntil: now + EMT_WORKER_LEASE_MS,
                    queueAttempts: attempts, queueDispatchPending: false,
                    progressMessage: '분석 준비 중...',
                });
                return { kind: 'claimed' as const, data, token, attempts, expired };
            });
            if (claim.kind !== 'claimed') return claim.kind;
            const { data, token, attempts, expired } = claim;
            const update = (fields: Record<string, unknown>) => updateOwnedJob(db, jobId, token, fields);
            try {
                let result = data.queueFinalResult;
                if (!result) {
                    if (expired) {
                        result = timeoutResult();
                    } else {
                        // A replacement object must never be analyzed on behalf of an old job.
                        // Once the analysis has been saved, retries need only finalize that result.
                        if (!data.queueAnalysisResult && data.videoPath && !data.upload) {
                            result = { success: false, error: '검증된 제출 동영상 정보가 없습니다.' };
                        }
                        if (!data.queueAnalysisResult && data.upload) {
                            try {
                                const [metadata] = await bucket.file(data.upload.path).getMetadata();
                                if (data.videoPath !== data.upload.path || data.upload.claim !== jobId ||
                                    !matchesUploadObject(data.upload, metadata)) {
                                    result = { success: false, error: '검증된 제출 동영상을 확인할 수 없습니다.' };
                                } else if(usesDedicatedUploadReaders()) {
                                    // Existing queued submissions may predate the service-account cutover.
                                    await ensureEmtAnalysisRead(bucket,data.upload);
                                }
                            } catch (error) {
                                if (Number((error as { code?: number }).code) === 404) {
                                    result = { success: false, error: '제출 동영상을 찾을 수 없습니다.' };
                                } else throw error;
                            }
                        }
                        if (!result) {
                            result = await processEmtJob(jobId, data, {
                                checkpoint: data.queueAnalysisResult ?? undefined,
                                saveAnalysis: analysis => update({ queueAnalysisResult: plain(analysis), updatedAt: iso() }),
                                progress: (progress, progressMessage) => update({
                                    progress, ...(progressMessage ? { progressMessage } : {}), updatedAt: iso(),
                                }),
                                assertCurrent: () => update({ updatedAt: iso() }),
                            });
                        }
                    }

                    if (!result.success && result.retryable && attempts < EMT_JOB_MAX_ATTEMPTS &&
                        Date.now() < data.queueDeadlineAt) {
                        await update({
                            status: 'pending', updatedAt: iso(), progress: 35,
                            progressMessage: '일시적인 오류가 발생하여 자동 재시도를 기다리고 있습니다.',
                            queueLeaseToken: null, queueLeaseUntil: 0,
                        });
                        return 'retry';
                    }

                    // Persist the terminal outcome before any destructive cleanup. If the worker
                    // stops after deleting the input, the next delivery finalizes this same result.
                    await update({ queueFinalResult: plain(result), updatedAt: iso() });
                }

                await update({ updatedAt: iso(), progressMessage: '결과 저장 중...' });
                // These operations are idempotent and restricted to verified object generations.
                await cleanupEmtJobVideos(bucket, jobId, data, result);
                if (data.upload) await finishPrivateUpload(db, data.upload, result.success && result.analysisPassed === true);
                // The source job's terminal state and email intent are committed in one transaction.
                // Learning/analysis outcomes are unchanged. Only successful learner submissions and
                // the administrator's own terminal test results enter the delivery outbox.
                const selfOnly=data.isAdmin===true||result.resultRecipientSelfOnly===true;
                const notify=selfOnly || (result.success && result.analysisPassed===true);
                const mail=notify ? newResultMail({submissionId:jobId,module:data.version==='EMT-L'?'EMT-L':'EMT',cycleId:data.queueCycleId,mode:data.queueMode,
                    ownerUid:data.ownerUid||data.upload?.ownerUid||'',ownerEmail:data.userEmail,position:data.position,name:data.name,hospital:data.hospital,
                    selfOnly,submittedAt:data.createdAt||iso(),outcome:!result.success?'error':result.analysisPassed?'passed':'failed',
                    ...(result.reportUrl?{reportUrl:result.reportUrl}:{}),...(result.analysisMessage||result.error?{resultMessage:result.analysisMessage||result.error}:{}),
                    ...(typeof result.analysisScore==='number'?{analysisScore:result.analysisScore}:{}),imageCount:data.imageCount}) : undefined;
                await updateOwnedJob(db,jobId,token,finalJobFields(result),mail);
                return 'done';
            } catch (error) {
                if (!(error instanceof LeaseLost)) {
                    console.warn('[emt-worker] Retryable worker interruption', jobId);
                    // Retaining the analysis/final checkpoints and the object permits a safe retry.
                    await update({
                        status: 'pending', updatedAt: iso(), progressMessage: '분석 결과를 복구하는 중입니다.',
                        queueLeaseToken: null, queueLeaseUntil: 0,
                    }).catch(() => undefined);
                }
                return 'retry';
            }
        });
    } catch (error) {
        // Paused cycles never start a new writer. Queued jobs can resume if the reset is cancelled;
        // after reset the old job is gone or its cycle no longer matches.
        if (!(error instanceof TrainingCyclePaused)) console.warn('[emt-worker] Unable to run job', jobId);
        return 'retry';
    }
}

const localJobs = new Set<string>();
function scheduleLocalJob(jobId: string) {
    if (localJobs.has(jobId)) return;
    localJobs.add(jobId);
    void (async () => {
        try {
            while (await runQueuedEmtJob(getAdminDb(), getAdminStorage().bucket(), jobId, 'local') === 'retry') {
                await new Promise(resolve => setTimeout(resolve, EMT_JOB_RETRY_DELAY_MS));
            }
        } finally {
            localJobs.delete(jobId);
        }
    })().catch(() => console.warn('[emt-worker] Local processing stopped', jobId));
}

/** We acknowledge a submission after it has a durable job record. An ambiguous
 * enqueue leaves an outbox marker for the reconciler, rather than losing the submission. */
export async function dispatchEmtJob(db: Firestore, jobId: string) {
    const ref = jobRef(db, jobId);
    const data = (await ref.get()).data() as QueueJob | undefined;
    if (!data || !isQueuedEmtJob(data as unknown as Record<string, unknown>) || terminal(data.status)) return;
    if (data.queueMode === 'local') {
        scheduleLocalJob(jobId);
        return;
    }
    if (!data.queueDispatchPending) return;
    try {
        // Dispatch changes the job record, so it must also respect the cycle backup/reset lock.
        await withCycleWriteLease(db, async () => {
            const cycle = await readTrainingCycle(db);
            if (data.queueCycleId !== cycle.cycleId) return;
            // A repeated submission, a status poll, and the reconciler may arrive concurrently.
            const claimed = await db.runTransaction(async tx => {
                const current = (await tx.get(ref)).data() as QueueJob | undefined;
                const now = Date.now();
                if (!current || terminal(current.status) || !current.queueDispatchPending ||
                    current.queueCycleId !== cycle.cycleId ||
                    Number(current.queueDispatchAttemptAt || 0) + EMT_DISPATCH_RETRY_MS > now) return false;
                tx.update(ref, { queueDispatchAttemptAt: now });
                return { revision: Number(current.queueDispatchRevision || 0) };
            });
            if (!claimed) return;
            await enqueueCloudEmtJob(jobId, claimed.revision);
            await db.runTransaction(async tx => {
                const current = (await tx.get(ref)).data() as QueueJob | undefined;
                if (current?.queueVersion === EMT_QUEUE_VERSION && current.queueDispatchPending &&
                    Number(current.queueDispatchRevision || 0) === claimed.revision) {
                    tx.update(ref, { queueDispatchPending: false, queueEnqueuedAt: iso() });
                }
            });
        });
    } catch {
        // The deterministic task name allows another request or the scheduler to try safely.
        console.warn('[emt-worker] Cloud Tasks dispatch pending', jobId);
    }
}

/** Invoked periodically by an authenticated Cloud Scheduler request. No legacy
 * job is restarted or changed, and no job crosses an education-cycle boundary. */
export async function reconcileEmtJobs(db: Firestore, bucket: Bucket):Promise<HealthSample> {
    const cycle = await readTrainingCycle(db);
    if (cycle.phase !== 'active') return {outcome:'paused'};
    const jobs = await db.collection('emtJobs').where('status', 'in', ['pending', 'processing']).get();
    const now=Date.now();
    const current = jobs.docs.filter(doc=>{
        const data=doc.data() as QueueJob;
        return data.queueVersion===EMT_QUEUE_VERSION&&data.queueMode==='cloud'&&data.queueCycleId===cycle.cycleId;
    });
    const delayed=current.filter(doc=>{
        const data=doc.data();const at=parseJobTimestampMs(data.updatedAt)??parseJobTimestampMs(data.createdAt);
        return Number(data.queueLeaseUntil||0)<=now&&at!==null&&now-at>=5*60_000;
    });
    const active = current.filter(doc => {
        const data = doc.data() as QueueJob;
        return data.queueDispatchPending || (data.queueDeadlineAt <= now && Number(data.queueLeaseUntil || 0) <= now);
    });
    active.sort((left, right) => {
        const a = left.data() as QueueJob, b = right.data() as QueueJob;
        const expired = Number(b.queueDeadlineAt <= Date.now()) - Number(a.queueDeadlineAt <= Date.now());
        return expired || Number(a.queueDispatchAttemptAt || 0) - Number(b.queueDispatchAttemptAt || 0);
    });
    for (const doc of active.slice(0, 10)) {
        const data = doc.data() as QueueJob;
        if (data.queueDeadlineAt <= Date.now() && Number(data.queueLeaseUntil || 0) <= Date.now()) {
            await runQueuedEmtJob(db, bucket, doc.id, 'cloud');
        } else if (data.queueDispatchPending) {
            await dispatchEmtJob(db, doc.id);
        }
    }
    return {outcome:'success',counts:{pending:current.filter(doc=>doc.data().status==='pending').length,
        processing:current.filter(doc=>doc.data().status==='processing').length,delayed:delayed.length,dispatchDue:active.length}};
}

