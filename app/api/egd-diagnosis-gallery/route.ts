import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { diagnosisGalleryCatalogue } from '@/lib/egd-diagnosis-gallery-server';
import { egdNextBoundary } from '@/lib/egd-review-policy';
const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: NextRequest) {
    const user = await requireUser(request);
    if (user instanceof NextResponse) return user;
    const level = request.nextUrl.searchParams.get('version');
    if (level !== 'F1' && level !== 'F2') return NextResponse.json({ error: 'Invalid course level' }, { status: 400, headers });
    try {
        const cases = await diagnosisGalleryCatalogue(user, getAdminStorage().bucket(), level);
        if (!cases) return NextResponse.json({ error: '해당 과정의 증례 열람 권한이 없습니다.' }, { status: 403, headers });
        const serverTime = Date.now();
        return NextResponse.json({ cases, serverTime, refreshAt: egdNextBoundary(new Date(serverTime)) }, { headers });
    } catch (error) {
        console.error('Error listing EGD diagnosis gallery:', error);
        return NextResponse.json({ error: '게시된 증례를 불러오지 못했습니다. 다시 시도해 주세요.' }, { status: 500, headers });
    }
}
