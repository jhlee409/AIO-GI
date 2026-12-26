import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { getEmtQueueMode, verifyEmtTaskCaller } from '@/lib/emt-cloud-tasks';
import { isValidEmtJobId } from '@/lib/emt-queue-policy';
import { reconcileEmtJobs, runQueuedEmtJob } from '@/lib/emt-job-worker';
import { reconcileSimulatorResultMail } from '@/lib/simulator-result-delivery';
import { checkEmtAnalysisServiceHealth } from '@/lib/emt-analysis';
import { boundedTelemetry, monitorAnalysisProbe, monitorOperationsWork, emitOperationsEvent } from '@/lib/operations-health';
import { scanEducationMailAttention } from '@/lib/operations-mail-health';

export const runtime = 'nodejs';
export const maxDuration = 480;

export async function POST(request: NextRequest) {
    if (getEmtQueueMode() !== 'cloud' || !await verifyEmtTaskCaller(request.headers.get('authorization'))) {
        return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
    }
    let body: { action?: unknown; jobId?: unknown };
    try { body = await request.json(); } catch {
        return NextResponse.json({ error: 'Invalid task' }, { status: 400 });
    }
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid task' }, { status: 400 });
    try {
        const db = getAdminDb(), bucket = getAdminStorage().bucket();
        if (body.action === 'reconcile') {
            const results=await Promise.allSettled([
                monitorOperationsWork(db,'emt-reconcile',()=>reconcileEmtJobs(db,bucket)),
                monitorOperationsWork(db,'result-mail',()=>reconcileSimulatorResultMail(db,bucket)),
                monitorAnalysisProbe(db,checkEmtAnalysisServiceHealth),
                monitorOperationsWork(db,'education-mail',()=>boundedTelemetry(scanEducationMailAttention(db))),
            ]);
            const success=results.slice(0,2).every(result=>result.status==='fulfilled');
            return NextResponse.json({success},{status:success?200:503});
        }
        if (!isValidEmtJobId(body.jobId)) return NextResponse.json({ error: 'Invalid task' }, { status: 400 });
        // Cloud Tasks acknowledges only a terminal/idempotent delivery; 503 schedules a retry.
        const outcome = await runQueuedEmtJob(db, bucket, body.jobId, 'cloud');
        return NextResponse.json({ success: outcome === 'done' }, { status: outcome === 'done' ? 200 : 503 });
    } catch {
        if(body.action==='reconcile')emitOperationsEvent('emt-reconcile','health','failure');
        return NextResponse.json({ error: 'Worker temporarily unavailable' }, { status: 503 });
    }
}

