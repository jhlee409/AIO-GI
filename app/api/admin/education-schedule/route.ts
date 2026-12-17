import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import {
    compareEducationScheduleVersions, EDUCATION_SCHEDULE_PREFIX, latestEducationSchedules,
    MAX_EDUCATION_SCHEDULE_BYTES, parseEducationScheduleName,
    type EducationScheduleView,
} from '@/lib/education-schedule';
import { readEducationScheduleWorkbook } from '@/lib/education-schedule-workbook';

const privateHeaders = { 'Cache-Control': 'private, no-store' };

function errorResponse(error: string, status: number) {
    return NextResponse.json({ error }, { status, headers: privateHeaders });
}

async function listSchedules(bucket: ReturnType<ReturnType<typeof getAdminStorage>['bucket']>) {
    const [files] = await bucket.getFiles({ prefix: EDUCATION_SCHEDULE_PREFIX });
    return latestEducationSchedules(files.map(file => file.name));
}

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;

    const year = request.nextUrl.searchParams.get('year');
    const institution = request.nextUrl.searchParams.get('institution');
    if ((year !== null || institution !== null) && (!year || !/^\d{4}$/.test(year) || !institution)) {
        return errorResponse('연도와 교육기관을 선택해 주세요.', 400);
    }

    try {
        const bucket = getAdminStorage().bucket();
        const schedules = await listSchedules(bucket);
        const schedule = schedules.find(item => item.year === year && item.institution === institution) ?? null;
        const view: EducationScheduleView = { schedules, schedule, sheets: [] };
        if (schedule) {
            const file = bucket.file(EDUCATION_SCHEDULE_PREFIX + schedule.fileName);
            const [metadata] = await file.getMetadata();
            if (Number(metadata.size) > MAX_EDUCATION_SCHEDULE_BYTES) {
                return errorResponse('일정표 파일이 10MB를 초과합니다.', 413);
            }
            const source = metadata.generation ? bucket.file(file.name, { generation: metadata.generation }) : file;
            const [buffer] = await source.download();
            if (buffer.length > MAX_EDUCATION_SCHEDULE_BYTES) {
                return errorResponse('일정표 파일이 10MB를 초과합니다.', 413);
            }
            try {
                view.sheets = readEducationScheduleWorkbook(buffer);
            } catch (error) {
                return errorResponse(error instanceof Error ? error.message : '일정표 내용을 읽을 수 없습니다.', 422);
            }
        }
        return NextResponse.json(view, { headers: privateHeaders });
    } catch (error) {
        console.error('Education schedule read failed:', error);
        return errorResponse('교육기관 일정을 불러오지 못했습니다. 다시 시도해 주세요.', 500);
    }
}

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;

    if (Number(request.headers.get('content-length')) > MAX_EDUCATION_SCHEDULE_BYTES + 64 * 1024) {
        return errorResponse('일정표 파일은 10MB 이하로 올려 주세요.', 413);
    }
    try {
        const form = await request.formData();
        const file = form.get('file');
        if (!(file instanceof File)) {
            return errorResponse('XLSX 일정표 파일을 선택해 주세요.', 400);
        }
        if (!file.size || file.size > MAX_EDUCATION_SCHEDULE_BYTES) {
            return errorResponse('0바이트보다 크고 10MB 이하인 일정표 파일을 선택해 주세요.', 413);
        }
        const parsed = parseEducationScheduleName(file.name);
        if (!parsed) {
            return errorResponse('파일 이름은 연간일정_교육기관_연도_v버전.xlsx 형식이어야 합니다.', 400);
        }
        // The file itself identifies the destination, including the first
        // workbook in an empty catalog. Respect explicit target fields if an
        // older client supplies them.
        const selectedYear = form.get('year');
        const selectedInstitution = form.get('institution');
        if ((selectedYear !== null && selectedYear !== parsed.year) ||
            (selectedInstitution !== null && selectedInstitution !== parsed.institution)) {
            return errorResponse('선택한 연도·교육기관과 파일 이름의 정보가 다릅니다.', 400);
        }
        const { year, institution } = parsed;

        const bucket = getAdminStorage().bucket();
        const schedules = await listSchedules(bucket);
        const previous = schedules.find(item => item.year === year && item.institution === institution);
        if (previous && compareEducationScheduleVersions(parsed.version, previous.version) <= 0) {
            return errorResponse(`현재 최신 버전 v${previous.version}보다 높은 버전의 파일을 선택해 주세요.`, 409);
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        try {
            readEducationScheduleWorkbook(buffer);
        } catch (error) {
            return errorResponse(error instanceof Error ? error.message : '유효한 일정표 XLSX 파일이 아닙니다.', 400);
        }

        // Store the original workbook bytes under a new name. A concurrent or
        // repeated upload may never overwrite an existing version.
        await bucket.file(EDUCATION_SCHEDULE_PREFIX + parsed.fileName).save(buffer, {
            resumable: false,
            preconditionOpts: { ifGenerationMatch: 0 },
            metadata: {
                contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                cacheControl: 'private, no-store',
            },
        });
        return NextResponse.json({ uploaded: parsed }, { status: 201, headers: privateHeaders });
    } catch (error) {
        if (Number((error as { code?: unknown })?.code) === 412) {
            return errorResponse('동일한 이름의 일정표가 이미 등록되었습니다. 더 높은 버전을 선택해 주세요.', 409);
        }
        console.error('Education schedule upload failed:', error);
        return errorResponse('일정표를 업로드하지 못했습니다. 다시 시도해 주세요.', 500);
    }
}
