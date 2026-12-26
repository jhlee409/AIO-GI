import { createHash, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { withTrainingCycleWrite } from '@/lib/api-auth';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { cleanVisualizationFrames, runAutomaticCleanup } from '@/lib/automatic-cleanup';
import { verifyCleanupSchedulerCaller } from '@/lib/cleanup-scheduler-auth';
import { recordOperationsHealth, type HealthOutcome } from '@/lib/operations-health';

export const runtime = 'nodejs';
export const maxDuration = 300;
const headers = { 'X-AIO-Cleanup-Version': '2', 'Cache-Control': 'no-store' };

function legacyTokenValid(authorization: string | null) {
    const secret = process.env.CLEANUP_SECRET_TOKEN;
    if (!authorization || !secret) return false;
    return timingSafeEqual(createHash('sha256').update(authorization).digest(),
        createHash('sha256').update(`Bearer ${secret}`).digest());
}

async function execute(dryRun: boolean, visualOnly: boolean) {
    try {
        return await withTrainingCycleWrite(async () => {
            const bucket = getAdminStorage().bucket();
            const result = visualOnly ? { dryRun, visualization: await cleanVisualizationFrames(bucket, dryRun) }
                : await runAutomaticCleanup(getAdminDb(), bucket, dryRun);
            const failed = Object.values(result).some(value => typeof value === 'object' && value.failed > 0);
            console.info('[automatic-cleanup]', JSON.stringify(result));
            return NextResponse.json({ success: !failed, ...result }, { headers, status: failed ? 503 : 200 });
        });
    } catch {
        console.error('[automatic-cleanup] Storage or Firestore unavailable');
        return NextResponse.json({ error: 'Cleanup temporarily unavailable' }, { headers, status: 503 });
    }
}

// Existing shared-token callers can only clear old generated frames.
export async function GET(request: NextRequest) {
    if (!legacyTokenValid(request.headers.get('authorization')))
        return NextResponse.json({ error: 'Unauthorized' }, { headers, status: 401 });
    return execute(false, true);
}

// Only the assigned Google-signed identity can plan or perform all scheduled retention.
export async function POST(request: NextRequest) {
    const authorization = request.headers.get('authorization');
    if (!await verifyCleanupSchedulerCaller(authorization)) {
        if (legacyTokenValid(authorization)) return execute(false, true);
        return NextResponse.json({ error: 'Unauthorized' }, { headers, status: 401 });
    }
    let body: { action?: unknown };
    try { body = await request.json(); } catch {
        return NextResponse.json({ error: 'Invalid action' }, { headers, status: 400 });
    }
    if (body?.action !== 'plan' && body?.action !== 'prune')
        return NextResponse.json({ error: 'Invalid action' }, { headers, status: 400 });
    const startedAt=Date.now();
    const response=await execute(body.action === 'plan', false);
    if(body.action==='prune'){
        const payload=await response.clone().json().catch(()=>({})) as Record<string,unknown>;
        const outcome:HealthOutcome=response.ok?'success':payload.code==='TRAINING_CYCLE_PAUSED'?'paused':'failure';
        const counts:Record<string,number>={};
        for(const [key,value] of Object.entries(payload)){
            if(value&&typeof value==='object'&&['visualization','videos','temporaryUploads'].includes(key)){
                const category=value as {deleted?:number;failed?:number};
                if(typeof category.deleted==='number')counts[`${key}Deleted`]=category.deleted;
                if(typeof category.failed==='number')counts[`${key}Failed`]=category.failed;
            }
        }
        await recordOperationsHealth(getAdminDb,'cleanup',{outcome,counts},startedAt);
    }
    return response;
}
