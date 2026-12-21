/** Read standard DOCX text, tables, embedded raster images and safe hyperlinks. */
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { htmlToRichContent, safeRasterDataUrl } from '@/lib/egd-rich-document-server';
import { extractSelectedImageAnnotation, verifySelectedImageAnnotation } from '@/lib/egd-selected-image';
import { prepareAnswerMarkers } from '@/lib/egd-answer-marker-server';
import mammoth from 'mammoth';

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
        const file = bucket.file(`EGD_Dx_training/${version}/instructions/${imageName}_${fileNumber}.docx`);
        const [exists] = await file.exists();
        if (!exists) return NextResponse.json({ error: 'File not found' }, { status: 404 });
        const maxBytes = 32 * 1024 * 1024;
        if (Number(file.metadata?.size) > maxBytes) {
            return NextResponse.json({ error: '문서 용량이 너무 큽니다.' }, { status: 413 });
        }
        const generation = String(file.metadata?.generation ?? '');
        const reading = /^\d{1,30}$/.test(generation) ? bucket.file(file.name, { generation }) : file;
        const [buffer] = await reading.download();
        if (buffer.length > maxBytes) return NextResponse.json({ error: '문서 용량이 너무 큽니다.' }, { status: 413 });
        const prepared = fileNumber === '2' ? await prepareAnswerMarkers(buffer, annotation =>
            verifySelectedImageAnnotation(bucket, version, imageName, imageRevision, annotation)) : null;
        const [plain, rich] = await Promise.all([
            mammoth.extractRawText({ buffer }),
            mammoth.convertToHtml({ buffer: prepared?.buffer ?? buffer }, {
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
