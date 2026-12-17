import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { readRosterHistory, rosterHistoryCatalog } from '@/lib/roster-history';

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const db = getAdminDb();
        const cycleId = request.nextUrl.searchParams.get('cycle');
        const cycles = await rosterHistoryCatalog(db);
        if (!cycleId) return NextResponse.json({ cycles }, { headers: { 'Cache-Control': 'no-store' } });
        if (!cycles.some(cycle => cycle.cycleId === cycleId)) return NextResponse.json({ error: '보관된 교육연도가 없습니다.' }, { status: 404 });
        const users = await readRosterHistory(db, cycleId);
        if (!users) return NextResponse.json({ error: '보관된 명단이 없습니다.' }, { status: 404 });
        return NextResponse.json({ cycles, users }, { headers: { 'Cache-Control': 'no-store' } });
    } catch {
        return NextResponse.json({ error: '연도별 사용자 명단을 조회하지 못했습니다.' }, { status: 500 });
    }
}
