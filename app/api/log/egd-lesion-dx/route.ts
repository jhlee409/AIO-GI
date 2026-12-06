import { NextRequest, NextResponse } from 'next/server';
import { getAdminStorage } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { getEgdCompletionPath, parseEgdCaseId, readEgdCompletionFile } from '@/lib/egd-completion';

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    try {
        const { level, imageName, fileName, content } = await request.json();
        const legacyInfo = typeof fileName === 'string' && !/[\\/\x00-\x1f]/.test(fileName)
            ? readEgdCompletionFile(fileName)
            : null;
        const lesion = (level === 'F1' || level === 'F2') && typeof imageName === 'string'
            ? parseEgdCaseId(level, imageName)
            : legacyInfo?.lesion;
        if (!lesion || typeof content !== 'string' || Buffer.byteLength(content) > 8192) {
            return NextResponse.json({ error: 'Invalid lesion completion record' }, { status: 400 });
        }

        const logEmail = /^Email:[ \t]*([^\r\n]+)/im.exec(content)?.[1]?.trim();
        if (!logEmail || logEmail.toLowerCase() !== access.email.toLowerCase()) {
            return NextResponse.json({ error: 'Log identity does not match the signed-in user' }, { status: 403 });
        }

        const path = getEgdCompletionPath(access.uid, lesion);
        const file = getAdminStorage().bucket().file(path);
        try {
            await file.save(Buffer.from('\uFEFF' + content, 'utf8'), {
                resumable: false,
                preconditionOpts: { ifGenerationMatch: 0 },
                metadata: { contentType: 'text/plain; charset=utf-8' },
            });
        } catch (error) {
            // A repeated completion leaves the first successful record and its time intact.
            if (Number((error as { code?: number | string } | null)?.code) !== 412) throw error;
        }
        return NextResponse.json({ success: true, path });
    } catch (error) {
        console.error('Error saving EGD lesion Dx completion:', error);
        return NextResponse.json({ error: 'Failed to save lesion completion' }, { status: 500 });
    }
}
