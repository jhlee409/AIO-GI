import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { reviewCatalogue } from '@/lib/egd-review-server';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    const version = request.nextUrl.searchParams.get('version') || undefined;
    if (version !== undefined && version !== 'F1' && version !== 'F2') {
        return NextResponse.json({ error: 'Invalid version' }, { status: 400 });
    }
    try {
        const catalogue = await reviewCatalogue(access, getAdminStorage().bucket(), version, { readOnly: request.nextUrl.searchParams.get('readOnly') === '1' });
        if (!catalogue) return NextResponse.json({ error: '교육 증례 열람 권한이 없습니다.' }, { status: 403 });
        const current = catalogue.groups.find(group => group.id === catalogue.defaultGroup);
        return NextResponse.json({ ...catalogue, fileNames: current?.cases.map(entry => entry.code) ?? [] }, {
            headers: { 'Cache-Control': 'private, no-store' },
        });
    } catch (error) {
        console.error('Error fetching EGD Dx images:', error);
        return NextResponse.json({ error: '이미지 목록을 불러오지 못했습니다.' }, { status: 500 });
    }
}
