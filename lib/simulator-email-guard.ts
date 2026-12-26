import { getAdminStorage } from '@/lib/firebase-admin';
import type { VerifiedUserProfile } from '@/lib/verified-user-profile';

export type SimulatorEmailModule = 'EMT' | 'MT' | 'LHT' | 'SHT';

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 5;
const recentEmailRequests = new Map<string, number[]>();

export function hasEmailHeaderInjection(subject: string): boolean {
    return /[\r\n]/.test(subject);
}

export function checkSimulatorEmailRateLimit(
    email: string,
    moduleName: SimulatorEmailModule,
    nowMs = Date.now()
): boolean {
    const key = `${email.trim().toLowerCase()}:${moduleName}`;
    const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
    const recent = (recentEmailRequests.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
        recentEmailRequests.set(key, recent);
        return false;
    }
    recent.push(nowMs);
    recentEmailRequests.set(key, recent);
    return true;
}

export function resetSimulatorEmailRateLimitForTests(): void {
    recentEmailRequests.clear();
}

export async function hasVerifiedSimulatorLog(
    moduleName: SimulatorEmailModule,
    profile: VerifiedUserProfile
): Promise<boolean> {
    if (!profile.position || !profile.name) return false;
    const logPath = `log/${profile.position}-${profile.name}-${moduleName}`;
    const bucket = getAdminStorage().bucket();
    const [exists] = await bucket.file(logPath).exists();
    return Boolean(exists);
}
