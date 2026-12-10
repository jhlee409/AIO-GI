import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { isAdminEmail } from '@/lib/auth-server';
import { fingerprintEmtImage, createEmtImageBatchReceipt, finalizeEmtImageReceipts, EmtImageCheckUnavailable } from '@/lib/emt-image-check';
import { EMT_IMAGE_BATCH_COUNT, EMT_IMAGE_BATCH_BYTES, EMT_IMAGE_MAX_BYTES,
    EMT_IMAGE_RULE_CODE, EMT_IMAGE_RULE_MESSAGE, EmtImageRuleViolation } from '@/lib/emt-image-policy';

export const runtime = 'nodejs';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'private, no-store' };
function fail(): never { throw new EmtImageRuleViolation(); }

async function limitedBody(request: NextRequest, max: number): Promise<Buffer> {
    const length = request.headers.get('content-length');
    if (length && (!/^\d+$/.test(length) || Number(length) > max)) fail();
    if (!request.body) fail();
    const reader = request.body.getReader(), chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const result = await reader.read(); if (result.done) break;
            size += result.value.byteLength;
            if (size > max) { await reader.cancel(); fail(); }
            chunks.push(result.value);
        }
    } finally { reader.releaseLock(); }
    return Buffer.concat(chunks);
}

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    try {
        const contentType = request.headers.get('content-type') || '';
        const multipart = contentType.startsWith('multipart/form-data;');
        if (!multipart && !contentType.startsWith('application/json')) fail();
        const bytes = await limitedBody(request, multipart ? 6 * 1024 * 1024 : 2 * 1024 * 1024);
        let count: number, version: 'EMT' | 'EMT-L', videoPath: string;
        let form: FormData | undefined, body: Record<string, unknown> | undefined;
        if (multipart) form = await new Response(new Uint8Array(bytes), { headers: { 'Content-Type': contentType } }).formData();
        else body = JSON.parse(bytes.toString('utf8'));
        const get = (key: string): unknown => form ? form.get(key) : body?.[key];
        const selectedVersion = get('version');
        if (selectedVersion !== 'EMT' && selectedVersion !== 'EMT-L') fail();
        version = selectedVersion;
        count = Number(get('count'));
        const pathValue = get('videoPath');
        if (typeof pathValue !== 'string' || pathValue.length > 1024) fail();
        videoPath = pathValue;
        let admin: boolean;
        try { admin = await isAdminEmail(access.email); } catch { throw new EmtImageCheckUnavailable(); }
        const min = version === 'EMT' ? 62 : 42, max = version === 'EMT' ? 66 : 48;
        if (!Number.isSafeInteger(count) || count < 1 || count > 66 || (!admin && (count < min || count > max))) fail();
        const context = { uid: access.uid, version, videoPath, count };
        if (!form) {
            const imageValidation = finalizeEmtImageReceipts(get('receipts'), context);
            return NextResponse.json({ success: true, imageValidation }, { headers });
        }
        const files = form.getAll('images');
        const start = Number(form.get('start'));
        const sessionId = form.get('sessionId');
        if (typeof sessionId !== 'string' || !Number.isSafeInteger(start) || start < 0 || !files.length
            || files.length > EMT_IMAGE_BATCH_COUNT || start + files.length > count) fail();
        let totalBytes = 0;
        const images = [];
        for (const file of files) {
            if (!(file instanceof Blob) || !file.size || file.size > EMT_IMAGE_MAX_BYTES) fail();
            totalBytes += file.size; if (totalBytes > EMT_IMAGE_BATCH_BYTES) fail();
            images.push(await fingerprintEmtImage(Buffer.from(await file.arrayBuffer())));
        }
        const receipt = createEmtImageBatchReceipt(context, sessionId, start, images);
        return NextResponse.json({ success: true, receipt }, { headers });
    } catch (error) {
        if (error instanceof EmtImageCheckUnavailable || !(error instanceof EmtImageRuleViolation
            || error instanceof SyntaxError || error instanceof TypeError)) {
            return NextResponse.json({ error: '이미지 검사를 실행할 수 없습니다. 잠시 후 다시 시도해주세요.' }, { status: 503, headers });
        }
        // Do not disclose which image or which rule failed; never log image pixels or patient text.
        return NextResponse.json({ success: false, analysisPassed: false, code: EMT_IMAGE_RULE_CODE,
            error: EMT_IMAGE_RULE_MESSAGE }, { status: 422, headers });
    }
}
