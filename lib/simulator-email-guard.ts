import { alternateOwnedLogPath } from '@/lib/owned-learning-log';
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
    profile: VerifiedUserProfile,
    email: string
): Promise<boolean> {
    if (!profile.position || !profile.name) return false;
    const prefix = profile.position + '-' + profile.name + '-';
    const fileName = prefix + moduleName;
    const bucket = getAdminStorage().bucket();
    for(const path of ['log/'+fileName,alternateOwnedLogPath(fileName,prefix,email)]){
        const file=bucket.file(path);
        if(!(await file.exists())[0])continue;
        const [buffer]=await file.download();
        const owner=/^Email:[ \t]*([^\r\n]+)/im.exec(buffer.toString('utf8').replace(/^\uFEFF/,''))?.[1]?.trim().toLowerCase();
        if(owner===email.trim().toLowerCase())return true;
    }
    return false;
}
