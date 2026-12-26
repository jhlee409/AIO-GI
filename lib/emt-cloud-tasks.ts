import { createHash } from 'node:crypto';
import { GoogleAuth, OAuth2Client } from 'google-auth-library';
import {
    EMT_QUEUE_PROJECT, EMT_QUEUE_REGION, EMT_QUEUE_NAME,
    EMT_TASK_WORKER_ORIGIN, EMT_TASK_WORKER_PATH, EMT_TASK_DISPATCHER,
    EMT_TASK_HTTP_DEADLINE_SECONDS,
    isValidEmtJobId,
} from '@/lib/emt-queue-policy';

const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
const oidc = new OAuth2Client();

export function getEmtQueueMode(): 'cloud' | 'local' {
    return process.env.K_SERVICE || process.env.FUNCTION_TARGET ? 'cloud' : 'local';
}

export function buildEmtTask(jobId: string, revision = 0) {
    if (!isValidEmtJobId(jobId)) throw new Error('Invalid EMT job ID');
    const queue = `projects/${EMT_QUEUE_PROJECT}/locations/${EMT_QUEUE_REGION}/queues/${EMT_QUEUE_NAME}`;
    const taskId = 'emt-' + createHash('sha256').update(revision ? `${jobId}:${revision}` : jobId).digest('hex');
    return {
        queue,
        task: {
            name: queue + '/tasks/' + taskId,
            dispatchDeadline: EMT_TASK_HTTP_DEADLINE_SECONDS + 's',
            httpRequest: {
                httpMethod: 'POST',
                url: EMT_TASK_WORKER_ORIGIN + EMT_TASK_WORKER_PATH,
                headers: { 'Content-Type': 'application/json' },
                body: Buffer.from(JSON.stringify({ jobId })).toString('base64'),
                oidcToken: {
                    serviceAccountEmail: EMT_TASK_DISPATCHER,
                    audience: EMT_TASK_WORKER_ORIGIN,
                },
            },
        },
    };
}

/** Deterministic task names make repeated or ambiguous create responses safe. */
export async function enqueueCloudEmtJob(jobId: string, revision = 0) {
    const { queue, task } = buildEmtTask(jobId, revision);
    const token = await auth.getAccessToken();
    if (!token) throw new Error('Cloud Tasks authentication unavailable');
    const response = await fetch(`https://cloudtasks.googleapis.com/v2/${queue}/tasks`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ task }),
        signal: AbortSignal.timeout(10000),
    });
    if (response.ok || response.status === 409) return;
    throw new Error('Cloud Tasks enqueue failed (HTTP ' + response.status + ')');
}

/** Task headers are informational; only a verified Google-signed identity token grants access. */
export async function verifyEmtTaskCaller(authorization: string | null): Promise<boolean> {
    const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return false;
    try {
        const ticket = await oidc.verifyIdToken({ idToken: token, audience: EMT_TASK_WORKER_ORIGIN });
        const claims = ticket.getPayload();
        return claims?.email_verified === true && claims.email === EMT_TASK_DISPATCHER;
    } catch {
        return false;
    }
}

