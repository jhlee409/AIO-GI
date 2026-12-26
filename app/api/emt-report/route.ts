import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { isAdminEmail } from '@/lib/auth-server';
import { getAdminStorage } from '@/lib/firebase-admin';
import { readEmtReports } from '@/lib/emt-report-access';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    try {
        const reportId = request.nextUrl.searchParams.get('report');
        if (reportId && !/^[a-f0-9]{64}$/.test(reportId)) return NextResponse.json({ error: '평가서 ID를 확인해 주세요.' }, { status: 400, headers });
        const reports = await readEmtReports(getAdminStorage().bucket(), {
            email: access.email, isAdmin: await isAdminEmail(access.email),
            isInstructor: access.profile?.isInstructor === true, hospital: access.profile?.hospital ?? '',
        }, reportId || undefined);
        if (!reportId) return NextResponse.json({ reports: reports.map(({ id, fileName, name, position, hospital, updated }) => ({ id, fileName, name, position, hospital, updated })) }, { headers });
        if (!reports.length) return NextResponse.json({ error: '조회할 수 있는 평가서가 없습니다.' }, { status: 404, headers });
        const report = reports[0];
        return new NextResponse(new Uint8Array(report.buffer), { headers: {
            ...headers, 'Content-Type': 'text/plain; charset=utf-8',
            'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(report.fileName),
        } });
    } catch {
        return NextResponse.json({ error: '평가서를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, { status: 503, headers });
    }
}
