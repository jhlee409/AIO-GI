import { NextRequest, NextResponse } from 'next/server';
import { requireInstructor, requireUser } from '@/lib/api-auth';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { f1ImageFileName, readPilotGeometry, type F1PilotAnnotation } from '@/lib/egd-f1-pilot';

const LEGACY_PILOT_DOCUMENT = 'advanced-f1-pilot';
const caseDocument = (imageName: string) => 'advanced-f1-case:' + imageName;

type StoredAnnotation = F1PilotAnnotation & { zoom?: unknown };

function matchingLegacy(record: StoredAnnotation | undefined, imageName: string) {
    return record?.imageName === imageName ? record : undefined;
}

function error(message: string, status: number) {
    return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
    const query = request.nextUrl.searchParams;
    const edit = query.get('edit') === '1';
    try {
        const access = edit ? await requireInstructor(request) : await requireUser(request);
        if (access instanceof NextResponse) return access;

        const imageName = query.get('imageName');
        const imageRevision = query.get('imageRevision');
        if (!imageName || !f1ImageFileName(imageName, imageRevision)) return error('증례 사진 정보를 확인해 주세요.', 400);

        const collection = getAdminDb().collection('egdDxAnnotations');
        const snapshot = await collection.doc(caseDocument(imageName)).get();
        const perCase = snapshot.data() as StoredAnnotation | undefined;
        // A case document with no shapes is authoritative as well. It records a deliberate deletion.
        const record = perCase ?? matchingLegacy(
            (await collection.doc(LEGACY_PILOT_DOCUMENT).get()).data() as StoredAnnotation | undefined,
            imageName
        );

        const annotation = record?.imageName === imageName && record.imageRevision === imageRevision
            ? readPilotGeometry(record) : null;
        const published = annotation?.shapes.length ? annotation : null;
        return NextResponse.json(
            edit ? { annotation, editVersion: record?.editVersion ?? 0 } : { annotation: published },
            { headers: { 'Cache-Control': 'private, no-store' } }
        );
    } catch (cause) {
        console.error('Error reading Advanced F1 case annotation:', cause);
        return error('경계 표시를 불러오지 못했습니다. 다시 시도해 주세요.', 503);
    }
}

export async function PUT(request: NextRequest) {
    try {
        const access = await requireInstructor(request);
        if (access instanceof NextResponse) return access;

        const body = await request.json().catch(() => null);
        const { imageName, imageRevision, editVersion } = body ?? {};
        const fileName = f1ImageFileName(imageName, imageRevision);
        const geometry = readPilotGeometry(body);
        if (!fileName || !geometry || !Number.isSafeInteger(editVersion) || editVersion < 0 || editVersion >= Number.MAX_SAFE_INTEGER) {
            return error('그린 표시를 확인해 주세요.', 400);
        }
        if (editVersion === 0 && geometry.shapes.length === 0) {
            return error('표시를 하나 이상 그려 주세요.', 400);
        }

        const file = getAdminStorage().bucket().file('EGD_Dx_training/F1/images/' + fileName);
        const [metadata] = await file.getMetadata();
        if (String(metadata.generation) + ':' + fileName !== imageRevision) {
            return error('증례 사진이 변경됐습니다. 증례를 다시 열어 확인해 주세요.', 409);
        }

        const db = getAdminDb();
        const collection = db.collection('egdDxAnnotations');
        const ref = collection.doc(caseDocument(imageName));
        const saved = await db.runTransaction(async tx => {
            const snapshot = await tx.get(ref);
            const perCase = snapshot.data() as StoredAnnotation | undefined;
            const record = perCase ?? matchingLegacy(
                (await tx.get(collection.doc(LEGACY_PILOT_DOCUMENT))).data() as StoredAnnotation | undefined,
                imageName
            );
            if ((record?.editVersion ?? 0) !== editVersion) return null;

            const annotation: F1PilotAnnotation = { ...geometry, imageName, imageRevision, editVersion: editVersion + 1 };
            // Keep a previously saved crop as historical data, outside the current annotations.
            tx.set(ref, record?.zoom === undefined ? annotation : { ...annotation, zoom: record.zoom });
            return annotation;
        });

        if (!saved) return error('이 증례의 저장된 표시가 변경됐습니다. 편집을 다시 열어 주세요.', 409);
        return NextResponse.json({ annotation: geometry, editVersion: saved.editVersion });
    } catch (cause) {
        console.error('Error saving Advanced F1 case annotation:', cause);
        return error('표시를 저장하지 못했습니다. 다시 시도해 주세요.', 503);
    }
}

