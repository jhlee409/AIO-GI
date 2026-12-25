import { NextRequest, NextResponse } from 'next/server';
import { getAdminStorage } from '@/lib/firebase-admin';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { checkEgdFile } from '@/lib/egd-review-server';
import { getEgdCompletionPath, parseEgdCaseId } from '@/lib/egd-completion';
import { egdImageRevision, findEgdImage } from '@/lib/egd-completion-storage';
import { f1ImageFileName } from '@/lib/egd-f1-pilot';
import { getEgdImageHash } from '@/lib/egd-selected-image';

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    return withTrainingCycleWrite(async () => {
    try {
        const { level, imageName, imageRevision, content } = await request.json();
        if (typeof imageRevision !== 'string') {
            return NextResponse.json({ error: '페이지를 새로고침한 뒤 증례를 다시 열어 주세요.' }, { status: 409 });
        }
        const lesion = (level === 'F1' || level === 'F2') && typeof imageName === 'string'
            ? parseEgdCaseId(level, imageName)
            : null;
        if (!lesion || !f1ImageFileName(imageName, imageRevision) || typeof content !== 'string' || Buffer.byteLength(content) > 8192) {
            return NextResponse.json({ error: 'Invalid lesion completion record' }, { status: 400 });
        }
        const logEmail = /^Email:[ \t]*([^\r\n]+)/im.exec(content)?.[1]?.trim();
        if (!logEmail || logEmail.toLowerCase() !== access.email.toLowerCase()) {
            return NextResponse.json({ error: 'Log identity does not match the signed-in user' }, { status: 403 });
        }

        const bucket = getAdminStorage().bucket();
        const image = await findEgdImage(bucket, lesion.level, imageName);
        if (!image || egdImageRevision(image) !== imageRevision) {
            return NextResponse.json({ error: '증례 사진이 변경되었습니다. 증례를 다시 열어 주세요.' }, { status: 409 });
        }
        const permission = await checkEgdFile(access, lesion.level, imageName, image);
        if (egdImageRevision(image) !== imageRevision)
            return NextResponse.json({ error: '증례 사진이 변경되었습니다. 증례를 다시 열어 주세요.' }, { status: 409 });
        if (!permission?.canComplete) {
            return NextResponse.json({ error: '복습 증례 및 종료된 월은 수료 실적에 반영하지 않습니다.' }, { status: 403 });
        }
        const generation = imageRevision.split(':', 1)[0];
        let imageSha256: string;
        try {
            imageSha256 = await getEgdImageHash(bucket, image.name, generation);
        } catch (error) {
            if (Number((error as { code?: unknown })?.code) !== 404) throw error;
            return NextResponse.json({ error: '증례 사진이 변경되었습니다. 증례를 다시 열어 주세요.' }, { status: 409 });
        }
        const completedAt = new Date();
        if (permission.deadline !== undefined && completedAt.getTime() >= permission.deadline)
            return NextResponse.json({ error: '학습 월이 마감되었습니다. 복습으로 이용해 주세요.' }, { status: 403 });
        const path = getEgdCompletionPath(access.uid, lesion, imageSha256);
        try {
            await bucket.file(path).save(Buffer.from('\uFEFFCompleted At: ' + completedAt.toISOString() + '\n' + content, 'utf8'), {
                resumable: false,
                preconditionOpts: { ifGenerationMatch: 0 },
                metadata: { contentType: 'text/plain; charset=utf-8',
                    metadata: { completedAt: completedAt.toISOString(), caseKey: lesion.key, imageSha256 } },
            });
        } catch (error) {
            // Keep the first record and its time when this account repeats the same photo.
            if (Number((error as { code?: unknown })?.code) !== 412) throw error;
        }
        return NextResponse.json({ success: true, path });
    } catch (error) {
        console.error('Error saving EGD lesion Dx completion:', error);
        return NextResponse.json({ error: 'Failed to save lesion completion' }, { status: 500 });
    }
    });
}
