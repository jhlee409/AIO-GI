import { createHash } from 'node:crypto';
import type { Bucket } from '@google-cloud/storage';

export function alternateOwnedLogPath(fileName: string, prefix: string, email: string) {
    const owner = createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 16);
    return 'log/' + prefix + 'u' + owner + '-' + fileName.slice(prefix.length);
}

/** First successfully recorded completion stays intact, including when roster names collide. */
export async function writeOwnedLearningLog(bucket: Bucket, fileName: string, prefix: string, email: string, buffer: Buffer) {
    for (const path of ['log/' + fileName, alternateOwnedLogPath(fileName, prefix, email)]) {
        const file = bucket.file(path);
        const [exists] = await file.exists();
        if (!exists) {
            try {
                await file.save(buffer, { metadata: { contentType: 'text/plain; charset=utf-8' }, preconditionOpts: { ifGenerationMatch: 0 } });
                return path;
            } catch (error) {
                if (Number((error as { code?: number }).code) !== 412) throw error;
            }
        }
        const [old] = await file.download();
        const stored = /^Email:[ \t]*([^\r\n]+)/im.exec(old.toString('utf8').replace(/^\uFEFF/, ''))?.[1]?.trim();
        if (stored?.toLowerCase() === email.trim().toLowerCase()) return path;
    }
    throw new Error('기존 학습 기록의 소유자를 확인하지 못했습니다.');
}
