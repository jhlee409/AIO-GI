import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import sharp from 'sharp';
import { checkEgdFile } from '@/lib/egd-review-server';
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
        const permission = await checkEgdFile(access, version, imageName, file);
        if (!permission) return NextResponse.json({ error: '해당 월의 증례 열람 권한이 없습니다.' }, { status: 403 });
        const imageRevision = egdImageRevision(file);
        const expectedRevision = request.nextUrl.searchParams.get('expectedRevision');
        if (expectedRevision && expectedRevision !== imageRevision) return NextResponse.json({ error: '게시된 사진이 변경되었습니다. 갤러리 목록을 새로고침해 주세요.' }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
        if (request.nextUrl.searchParams.get('thumbnail') === '1') {
            if (Number(file.metadata?.size) > 32 * 1024 * 1024) return NextResponse.json({ error: '이미지가 너무 큽니다.' }, { status: 413 });
            const generation = imageRevision.split(':', 1)[0];
            const [image] = await bucket.file(file.name, { generation }).download();
            if (image.length > 32 * 1024 * 1024) return NextResponse.json({ error: '이미지가 너무 큽니다.' }, { status: 413 });
            const thumbnail = await sharp(image, { limitInputPixels: 40_000_000 }).resize(480, 360, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 83 }).toBuffer();
            return new NextResponse(new Uint8Array(thumbnail), { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'private, no-store' } });
        }
        const generation = imageRevision.split(':', 1)[0];
        const expires = Math.min(Date.now() + 3600 * 1000, permission.refreshAt ?? Infinity);
        if (expires <= Date.now()) return NextResponse.json({ error: '증례 공개 기간이 변경되었습니다. 다시 열어 주세요.' }, { status: 403 });
        const [[url], imageSha256] = await Promise.all([
            file.getSignedUrl({ action: 'read', version: 'v4', expires, queryParams: { generation } }),
            getEgdImageHash(bucket, file.name, generation),
        ]);
        return NextResponse.json({ url, imageRevision, imageSha256, mode: permission.mode, canComplete: permission.canComplete, serverTime: permission.serverTime, refreshAt: permission.refreshAt }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching EGD Dx image URL:', error);
        return NextResponse.json({ error: 'Error fetching image URL' }, { status: 500 });
    }
}
