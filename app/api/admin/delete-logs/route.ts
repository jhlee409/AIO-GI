import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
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
        if (action !== 'backup-and-delete' || (!all && (scope !== 'selected' || !Array.isArray(users) ||
            !users.length || !users.every(user => user && typeof user === 'object' && getRosterEmail(user))))) {
            return NextResponse.json({ error: '백업 및 삭제 범위를 선택해 주세요.' }, { status: 400 });
        }
        const bucket = getAdminStorage().bucket();
        const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
        if (!token) return NextResponse.json({ error: '관리자 로그인이 필요합니다.' }, { status: 401 });
        await requirePrivateLogArchive(bucket, token);
        const receipt = await backupAndDeleteLogs(getAdminDb(), bucket, getAdminAuth(), all ? { all: true } : {
            all: false,
            users,
            extraPositions: Array.isArray(extraPositions) ? extraPositions.filter(value => typeof value === 'string') : [],
        });
        return NextResponse.json({ success: true, ...receipt });
    } catch (error) {
        if (error instanceof UnsafeBackupAccess) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        console.error('Log backup or cleanup failed', { code: (error as { code?: string } | null)?.code });
        return NextResponse.json({ error: '백업 및 삭제를 완료하지 못했습니다. 백업 경로와 원본 상태를 확인해 주세요.' }, { status: 503 });
    }
}
