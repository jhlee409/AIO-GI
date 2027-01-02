/** Read standard DOCX text, tables, embedded raster images and safe hyperlinks. */
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { egdDocxIndentationOptions, htmlToRichContent, safeRasterDataUrl } from '@/lib/egd-rich-document-server';
import { extractSelectedImageAnnotation, verifySelectedImageAnnotation } from '@/lib/egd-selected-image';
import { prepareAnswerMarkers } from '@/lib/egd-answer-marker-server';
import mammoth from 'mammoth';
import { egdImageRevision, findEgdImage } from '@/lib/egd-completion-storage';
import { checkEgdFile } from '@/lib/egd-review-server';
import { egdStoragePath } from '@/lib/egd-f1-pilot';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    const imageName = request.nextUrl.searchParams.get('imageName');
    const fileNumber = request.nextUrl.searchParams.get('fileNumber');
    const version = request.nextUrl.searchParams.get('version') || 'F1';
    const imageRevision = request.nextUrl.searchParams.get('imageRevision');
    if ((version !== 'F1' && version !== 'F2') || !imageName || imageName.length > 180
        || /[\\/\x00-\x1f]/.test(imageName) || imageName.includes('..') || (fileNumber !== '1' && fileNumber !== '2')) {
        return NextResponse.json({ error: 'Invalid document parameters' }, { status: 400 });
    }
    try {
        const bucket = getAdminStorage().bucket();
        const image = await findEgdImage(bucket, version, imageName);
        if (!image || !(await checkEgdFile(access, version, imageName, image)))
            return NextResponse.json({ error: '해당 월의 증례 열람 권한이 없습니다.' }, { status: 403 });
        const expectedRevision = request.nextUrl.searchParams.get('expectedRevision');
        if (expectedRevision && expectedRevision !== egdImageRevision(image)) return NextResponse.json({ error: '게시된 사진이 변경되었습니다. 갤러리 목록을 새로고침해 주세요.' }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } });
        const storedImageName = image.name.split('/').pop()!.replace(/\.[^.]+$/, '');
        const path = egdStoragePath(version, 'instructions', storedImageName + '_' + fileNumber + '.docx');
        if (!path) return NextResponse.json({ error: 'Invalid month' }, { status: 400 });
        const file = bucket.file(path);
        const [exists] = await file.exists();
        if (!exists) return NextResponse.json({ error: 'File not found' }, { status: 404 });
        const metadata = typeof file.getMetadata === 'function' ? (await file.getMetadata())[0] : file.metadata;
        const maxBytes = 32 * 1024 * 1024;
        if (Number(metadata?.size) > maxBytes) {
            return NextResponse.json({ error: '문서 용량이 너무 큽니다.' }, { status: 413 });
        }
        const generation = String(metadata?.generation ?? '');
        const reading = /^\d{1,30}$/.test(generation) ? bucket.file(file.name, { generation }) : file;
        const [buffer] = await reading.download();
        if (buffer.length > maxBytes) return NextResponse.json({ error: '문서 용량이 너무 큽니다.' }, { status: 413 });
        const prepared = fileNumber === '2' ? await prepareAnswerMarkers(buffer, annotation =>
            verifySelectedImageAnnotation(bucket, version, imageName, imageRevision, annotation)) : null;
        const [plain, rich] = await Promise.all([
            mammoth.extractRawText({ buffer }),
            mammoth.convertToHtml({ buffer: prepared?.buffer ?? buffer }, {
                ...egdDocxIndentationOptions(),
                externalFileAccess: false,
                convertImage: mammoth.images.imgElement(async image => {
                    const alt = (image as { altText?: string }).altText;
                    if (alt && prepared?.markers.has(alt)) return { src: '' };
                    const src = `data:${image.contentType};base64,${await image.read('base64')}`;
                    return { src: safeRasterDataUrl(src) ?? '' };
                }),
            }),
        ]);
        const imported = fileNumber === '1' ? await extractSelectedImageAnnotation(buffer) : { annotation: null };
        let annotation = imported.annotation;
        let annotationWarning = imported.warning;
        if (annotation) {
            try {
                if (!(await verifySelectedImageAnnotation(bucket, version, imageName, imageRevision, annotation))) {
                    annotation = null;
                    annotationWarning = '사진과 편집기 마커의 원본이 일치하지 않아 마커를 불러오지 않았습니다. 증례를 다시 열어 확인해 주세요.';
                }
            } catch {
                annotation = null;
                annotationWarning = '사진의 원본을 확인하지 못해 편집기 마커를 불러오지 않았습니다. 증례를 다시 열어 주세요.';
            }
        }
        return NextResponse.json({
            text: plain.value,
            richContent: htmlToRichContent(rich.value, prepared?.markers),
            annotation,
            ...(annotationWarning ? { annotationWarning } : {}),
            ...(prepared?.legacyMarker ? { legacyAnswerMarker: prepared.legacyMarker } : {}),
            ...(prepared?.warning ? { answerMarkerWarning: prepared.warning } : {}),
            messages: [...plain.messages, ...rich.messages].map(message => message.message),
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error reading EGD DOCX:', error);
        return NextResponse.json({ error: '문서를 불러오지 못했습니다. 다시 시도해 주세요.' }, { status: 500 });
    }
}
