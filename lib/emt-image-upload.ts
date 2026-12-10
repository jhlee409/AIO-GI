import {
    EMT_IMAGE_MAX_BYTES, EMT_IMAGE_MAX_PIXELS, EMT_IMAGE_BATCH_BYTES, EMT_IMAGE_BATCH_COUNT,
    EMT_IMAGE_RULE_CODE, EmtImageRuleViolation,
} from './emt-image-policy';

/** Lossless BMP -> PNG transport; keep the original BMP name for the file list. */
export async function prepareEmtBmp(file: File): Promise<File> {
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve(); image.onerror = () => reject(new EmtImageRuleViolation()); image.src = url;
        });
        if (image.naturalWidth < 160 || image.naturalHeight < 120
            || image.naturalWidth * image.naturalHeight > EMT_IMAGE_MAX_PIXELS) throw new EmtImageRuleViolation();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('이미지 검사를 준비할 수 없습니다.');
        context.drawImage(image, 0, 0);
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob || blob.size > EMT_IMAGE_MAX_BYTES) throw new EmtImageRuleViolation();
        return new File([blob], file.name, { type: 'image/png', lastModified: file.lastModified });
    } finally { URL.revokeObjectURL(url); }
}

type AuthenticatedFetch = (input: string, init?: RequestInit) => Promise<Response>;

async function responseData(response: Response): Promise<Record<string, unknown>> {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        if (data.code === EMT_IMAGE_RULE_CODE) throw new EmtImageRuleViolation();
        throw new Error(typeof data.error === 'string' ? data.error : '이미지 검사를 완료하지 못했습니다. 다시 시도해주세요.');
    }
    return data;
}

export async function checkEmtImages(
    images: File[], version: 'EMT' | 'EMT-L', videoPath: string, fetcher: AuthenticatedFetch,
    onProgress: (done: number, total: number) => void,
): Promise<string> {
    if (!images.length || images.length > 66) throw new EmtImageRuleViolation();
    const sessionId = crypto.randomUUID();
    const receipts: string[] = [];
    for (let start = 0; start < images.length;) {
        const form = new FormData();
        form.set('version', version); form.set('videoPath', videoPath); form.set('sessionId', sessionId);
        form.set('count', String(images.length)); form.set('start', String(start));
        let batchBytes = 0, count = 0;
        while (start + count < images.length && count < EMT_IMAGE_BATCH_COUNT) {
            const image = images[start + count];
            if (!image.size || image.size > EMT_IMAGE_MAX_BYTES) throw new EmtImageRuleViolation();
            if (count && batchBytes + image.size > EMT_IMAGE_BATCH_BYTES) break;
            form.append('images', image, 'image.png'); batchBytes += image.size; count++;
        }
        const data = await responseData(await fetcher('/api/emt-image-check', { method: 'POST', body: form }));
        if (typeof data.receipt !== 'string') throw new Error('이미지 검사 증명을 받지 못했습니다.');
        receipts.push(data.receipt); start += count; onProgress(start, images.length);
    }
    const data = await responseData(await fetcher('/api/emt-image-check', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version, videoPath, count: images.length, receipts }),
    }));
    if (typeof data.imageValidation !== 'string') throw new Error('이미지 검사 증명을 받지 못했습니다.');
    return data.imageValidation;
}
