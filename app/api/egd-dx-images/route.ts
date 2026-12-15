import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { listPublishedEgdCases } from '@/lib/egd-completion-storage';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    const version = request.nextUrl.searchParams.get('version') || 'F1';
    if (version !== 'F1' && version !== 'F2') {
        return NextResponse.json({ error: 'Invalid version' }, { status: 400 });
    }
    try {
        const cases = await listPublishedEgdCases(getAdminStorage().bucket(), version);
        return NextResponse.json({ fileNames: cases.map(entry => entry.stem) }, {
            headers: { 'Cache-Control': 'private, no-store' },
        });
    } catch (error) {
        console.error('Error fetching EGD Dx images:', error);
        return NextResponse.json({ error: '이미지 목록을 불러오지 못했습니다.' }, { status: 500 });
    }
}
