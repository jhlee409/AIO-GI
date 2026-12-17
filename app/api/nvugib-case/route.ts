import { NextRequest, NextResponse } from 'next/server';
import mammoth from 'mammoth';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { HEMOSTASIS_CASE_VIDEO_TITLES } from '@/lib/report-watch-time';
import { htmlToRichContent, safeRasterDataUrl } from '@/lib/egd-rich-document-server';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    const caseName = request.nextUrl.searchParams.get('case');
    if (!caseName || !HEMOSTASIS_CASE_VIDEO_TITLES.includes(caseName)) {
        return NextResponse.json({ error: '등록된 지혈술 증례가 아닙니다.' }, { status: 400 });
    }

    try {
        const bucket = getAdminStorage().bucket();
        const base = `EGD_Hemostasis_training/cases/${caseName}`;
        const document = bucket.file(base + '.docx');
        const preview = bucket.file(base + '_prevideo.mp4');
        const fullVideo = bucket.file(base + '.mp4');
        const [[hasDocument], [hasPreview], [hasFullVideo]] = await Promise.all([
            document.exists(), preview.exists(), fullVideo.exists(),
        ]);
        if (!hasDocument || !hasPreview || !hasFullVideo) {
            const missing = [!hasDocument && '증례 문서', !hasPreview && '사전 영상', !hasFullVideo && '전체 증례 영상'].filter(Boolean);
            return NextResponse.json({ error: `${missing.join(', ')} 파일을 찾을 수 없습니다.` }, { status: 404 });
        }

        const maxBytes = 32 * 1024 * 1024;
        if (Number(document.metadata?.size) > maxBytes) {
            return NextResponse.json({ error: '문서 용량이 너무 큽니다.' }, { status: 413 });
        }
        const expires = Date.now() + 60 * 60 * 1000;
        const [[buffer], [previewUrl], [videoUrl]] = await Promise.all([
            document.download(),
            preview.getSignedUrl({ action: 'read', expires }),
            fullVideo.getSignedUrl({ action: 'read', expires }),
        ]);
        if (buffer.length > maxBytes) {
            return NextResponse.json({ error: '문서 용량이 너무 큽니다.' }, { status: 413 });
        }
        const rich = await mammoth.convertToHtml({ buffer }, {
            externalFileAccess: false,
            convertImage: mammoth.images.imgElement(async image => ({
                src: safeRasterDataUrl(`data:${image.contentType};base64,${await image.read('base64')}`) ?? '',
            })),
        });
        return NextResponse.json({
            content: htmlToRichContent(rich.value), previewUrl, videoUrl,
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error loading NVUGIB case:', error);
        return NextResponse.json({ error: '증례 자료를 불러오지 못했습니다. 다시 시도해 주세요.' }, { status: 500 });
    }
}
