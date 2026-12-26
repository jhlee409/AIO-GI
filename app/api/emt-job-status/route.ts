/**
 * API Route: EMT Job Status
 * Returns the current status of an EMT analysis job
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { findSimulatorResultRecipients } from '@/lib/instructor-utils';
import { getErrorDetails } from '@/lib/error-handler';
import { parseJobTimestampMs } from '@/lib/training-cycle';
import { EMT_REPORT_PREFIX, emtReportLink, isEmtReportPath } from '@/lib/emt-report-access';

const STALE_POLL_JOB_MS = 10 * 60 * 1000;

// CORS headers for external access
const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// Handle OPTIONS request for CORS preflight
export async function OPTIONS() {
    return new NextResponse(null, {
        status: 200,
        headers: corsHeaders,
    });
}

// Runtime config
export const runtime = 'nodejs';
export const maxDuration = 30;

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    const { searchParams } = new URL(request.url);
    const jobId = searchParams.get('jobId');
    
    if (!jobId) {
        return NextResponse.json(
            { error: 'jobId parameter is required' },
            { status: 400, headers: corsHeaders }
        );
    }
    
    try {
        const adminDb = getAdminDb();
        const jobDoc = await adminDb.collection('emtJobs').doc(jobId).get();
        
        if (!jobDoc.exists) {
            return NextResponse.json(
                { error: 'Job not found' },
                { status: 404, headers: corsHeaders }
            );
        }
        
        const jobData = jobDoc.data();
        if (String(jobData?.userEmail || '').toLowerCase() !== access.email.toLowerCase()) {
            return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403, headers: corsHeaders });
        }

        const currentStatus = String(jobData?.status || 'unknown');
        const lastTouchMs = parseJobTimestampMs(jobData?.updatedAt) ?? parseJobTimestampMs(jobData?.createdAt);
        if ((currentStatus === 'pending' || currentStatus === 'processing') && lastTouchMs !== null && Date.now() - lastTouchMs >= STALE_POLL_JOB_MS) {
            const nowIso = new Date().toISOString();
            const timeoutError = '분석 서버 응답이 중단되었습니다. 잠시 후 다시 시도해 주세요.';
            await adminDb.collection('emtJobs').doc(jobId).update({
                status: 'failed',
                progress: 0,
                progressMessage: '분석 시간 초과',
                error: timeoutError,
                updatedAt: nowIso,
                completedAt: nowIso,
            }).catch(err => console.warn(`[emt-job-status] Failed to mark stale job ${jobId} as failed:`, err));
            return NextResponse.json({
                jobId,
                status: 'failed',
                progress: 0,
                progressMessage: '분석 시간 초과',
                createdAt: jobData?.createdAt,
                updatedAt: nowIso,
                completedAt: nowIso,
                result: null,
                error: timeoutError,
            }, { headers: corsHeaders });
        }

        // Old successful jobs may contain an expired signed URL or a public ACL URL.
        const result = jobData?.result ? { ...jobData.result } : null;
        if (result?.analysisPassed === true) {
            try {
                result.instructors = await findSimulatorResultRecipients(access.email, access.profile ?? {
                    name: String(jobData?.name || ''), hospital: String(jobData?.hospital || ''),
                }, jobData?.isAdmin === true);
            } catch {
                result.instructors = [];
            }
        }
        if (result?.analysisPassed === true && result.reportUrl && !String(result.reportUrl).includes('/emt-report?report=') && jobData?.position && jobData?.name) {
            const suffix = jobData.version === 'EMT-L' ? 'EMT-L_result' : 'EMT_result';
            const path = EMT_REPORT_PREFIX + jobData.position + '-' + jobData.name + '-' + suffix + '.txt';
            result.reportUrl = isEmtReportPath(path) ? emtReportLink(path) : '';
        }
        return NextResponse.json({
            jobId,
            status: currentStatus,
            progress: jobData?.progress || undefined,
            progressMessage: jobData?.progressMessage || undefined,
            createdAt: jobData?.createdAt,
            updatedAt: jobData?.updatedAt,
            completedAt: jobData?.completedAt,
            result,
            error: jobData?.error || null,
        }, {
            headers: corsHeaders,
        });
    } catch (error) {
        const errorDetails = getErrorDetails(error);
        console.error('[emt-job-status] Error:', {
            message: errorDetails.message,
            stack: errorDetails.stack?.substring(0, 500),
        });
        
        return NextResponse.json(
            { 
                error: errorDetails.message || 'Failed to get job status',
            },
            { 
                status: 500,
                headers: corsHeaders,
            }
        );
    }
}

