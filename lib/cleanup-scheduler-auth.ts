import { OAuth2Client } from 'google-auth-library';
import { EMT_TASK_WORKER_ORIGIN } from './emt-queue-policy.ts';

export const CLEANUP_SCHEDULER_IDENTITY = 'education-cleanup-scheduler@amcgi-bulletin.iam.gserviceaccount.com';
const verifier = new OAuth2Client();

export async function verifyCleanupSchedulerCaller(authorization: string | null): Promise<boolean> {
    const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return false;
    try {
        const result = await verifier.verifyIdToken({ idToken: token, audience: EMT_TASK_WORKER_ORIGIN });
        const claims = result.getPayload();
        return claims?.email_verified === true && claims.email === CLEANUP_SCHEDULER_IDENTITY;
    } catch { return false; }
}
