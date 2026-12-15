import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { parseEgdCaseId } from '@/lib/egd-completion';
import { egdImageRevision, findEgdImage } from '@/lib/egd-completion-storage';
import { getEgdImageHash } from '@/lib/egd-selected-image';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    try {
        const imageName = request.nextUrl.searchParams.get('imageName');
        const version = request.nextUrl.searchParams.get('version') || 'F1';
        if ((version !== 'F1' && version !== 'F2') || !imageName || !parseEgdCaseId(version, imageName)) {
            return NextResponse.json({ error: 'Invalid image name or version' }, { status: 400 });
        }
        const bucket = getAdminStorage().bucket();
        const file = await findEgdImage(bucket, version, imageName);
        if (!file) return NextResponse.json({ error: 'Image not found' }, { status: 404 });
        const imageRevision = egdImageRevision(file);
        const generation = imageRevision.split(':', 1)[0];
        const [[url], imageSha256] = await Promise.all([
            file.getSignedUrl({ action: 'read', version: 'v4', expires: Date.now() + 3600 * 1000, queryParams: { generation } }),
            getEgdImageHash(bucket, file.name, generation),
        ]);
        return NextResponse.json({ url, imageRevision, imageSha256 }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching EGD Dx image URL:', error);
        return NextResponse.json({ error: 'Error fetching image URL' }, { status: 500 });
    }
}
