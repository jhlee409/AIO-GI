import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, withTrainingCycleWrite } from '@/lib/api-auth';
import { getAdminAuth, getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { backupAndDeleteLogs, requirePrivateLogArchive, UnsafeBackupAccess } from '@/lib/log-archive';
import { getRosterEmail } from '@/lib/user-roster';

export const maxDuration = 480;

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { action, scope, users, extraPositions } = await request.json();
        const all = scope === 'all';
        if (all) return NextResponse.json({ error: '전체 기록은 교육주기 초기화 메뉴에서 지정 PC 폴더의 백업·검증 후 초기화해 주세요.' }, { status: 409 });
        if (action !== 'backup-and-delete' || (!all && (scope !== 'selected' || !Array.isArray(users) ||
            !users.length || !users.every(user => user && typeof user === 'object' && getRosterEmail(user))))) {
            return NextResponse.json({ error: '백업 및 삭제 범위를 선택해 주세요.' }, { status: 400 });
        }
        const bucket = getAdminStorage().bucket();
        const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
        if (!token) return NextResponse.json({ error: '관리자 로그인이 필요합니다.' }, { status: 401 });
        const receipt = await withTrainingCycleWrite(async () => {
            await requirePrivateLogArchive(bucket, token);
            return backupAndDeleteLogs(getAdminDb(), bucket, getAdminAuth(), all ? { all: true } : {
            all: false,
            users,
            extraPositions: Array.isArray(extraPositions) ? extraPositions.filter(value => typeof value === 'string') : [],
        });
        });
        if (receipt instanceof NextResponse) return receipt;
        return NextResponse.json({ success: true, ...receipt });
    } catch (error) {
        if (error instanceof UnsafeBackupAccess) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        console.error('Log backup or cleanup failed', { code: (error as { code?: string } | null)?.code });
        return NextResponse.json({ error: '백업 및 삭제를 완료하지 못했습니다. 백업 경로와 원본 상태를 확인해 주세요.' }, { status: 503 });
    }
}
