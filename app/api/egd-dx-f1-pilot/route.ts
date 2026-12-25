import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, requireUser } from '@/lib/api-auth';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { findEgdImage } from '@/lib/egd-completion-storage';
import { checkEgdFile } from '@/lib/egd-review-server';
import { f1ImageFileName, readPilotGeometry } from '@/lib/egd-f1-pilot';
import { AnnotationConflict, loadF1Annotation, saveF1Annotation } from '@/lib/egd-annotation-store';

function error(message: string, status: number) {
    return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
    const query = request.nextUrl.searchParams;
    const edit = query.get('edit') === '1';
    try {
        const access = edit ? await requireAdmin(request) : await requireUser(request);
        if (access instanceof NextResponse) return access;
        const imageName = query.get('imageName');
        const imageRevision = query.get('imageRevision');
        if (!imageName || !imageRevision || !f1ImageFileName(imageName, imageRevision)) {
            return error('증례 사진 정보를 확인해 주세요.', 400);
        }
        const bucket = getAdminStorage().bucket();
        const file = await findEgdImage(bucket, 'F1', imageName);
        if (!file || !await checkEgdFile(access, 'F1', imageName, file)) return error('해당 월의 증례 열람 권한이 없습니다.', 403);
        const { record, warning } = await loadF1Annotation(getAdminDb(), getAdminStorage().bucket(), imageName, imageRevision);
        const annotation = record ? readPilotGeometry(record) : null;
        return NextResponse.json(
            edit ? { annotation, editVersion: record?.editVersion ?? 0, ...(warning ? { warning } : {}) }
                : { annotation: annotation?.shapes.length ? annotation : null },
            { headers: { 'Cache-Control': 'private, no-store' } }
        );
    } catch (cause) {
        if (cause instanceof AnnotationConflict) return error(cause.message, 409);
        console.error('Error reading Advanced F1 image annotation:', cause);
        return error('경계 표시를 불러오지 못했습니다. 다시 시도해 주세요.', 503);
    }
}

export async function PUT(request: NextRequest) {
    try {
        const access = await requireAdmin(request);
        if (access instanceof NextResponse) return access;
        const body = await request.json().catch(() => null);
        const { imageName, imageRevision, editVersion } = body ?? {};
        const geometry = readPilotGeometry(body);
        if (!f1ImageFileName(imageName, imageRevision) || !geometry || !Number.isSafeInteger(editVersion)
            || editVersion < 0 || editVersion >= Number.MAX_SAFE_INTEGER) {
            return error('그린 표시를 확인해 주세요.', 400);
        }
        if (editVersion === 0 && geometry.shapes.length === 0) return error('표시를 하나 이상 그려 주세요.', 400);
        const saved = await saveF1Annotation(getAdminDb(), getAdminStorage().bucket(), imageName, imageRevision, editVersion, geometry.shapes);
        return NextResponse.json({ annotation: geometry, editVersion: saved.editVersion });
    } catch (cause) {
        if (cause instanceof AnnotationConflict) return error(cause.message, 409);
        console.error('Error saving Advanced F1 image annotation:', cause);
        return error('표시를 저장하지 못했습니다. 다시 시도해 주세요.', 503);
    }
}
