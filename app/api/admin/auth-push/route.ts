import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { reconcileRosterAuth, RosterMirrorEmpty, RosterSyncBusy } from '@/lib/roster-auth-sync';
import { isRosterCollection, isRosterDocumentId } from '@/lib/user-roster';

export const maxDuration = 300;

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { mode = 'selected', userIds, collection = 'users' } = await request.json();
        const db = getAdminDb();
        const auth = getAdminAuth();
        if (mode === 'mirror') {
            return NextResponse.json({ success: true, results: await reconcileRosterAuth(db, auth, { mode }) });
        }
        if ((mode !== 'selected' && mode !== 'mirror-delete') || !isRosterCollection(collection) || !Array.isArray(userIds) ||
            (mode === 'selected' && !userIds.length) || !userIds.every(isRosterDocumentId)) {
            return NextResponse.json({ error: '등록할 사용자 ID가 필요합니다.' }, { status: 400 });
        }
        const results = await reconcileRosterAuth(db, auth, { mode, collection, userIds: [...new Set<string>(userIds)] });
        return NextResponse.json({ success: true, results });
    } catch (error) {
        if (error instanceof RosterSyncBusy || error instanceof RosterMirrorEmpty) {
            return NextResponse.json({ error: error.message }, { status: 409 });
        }
        console.error('Roster Auth sync failed', (error as { code?: string } | null)?.code);
        return NextResponse.json({ error: 'Firebase Auth 미러링을 완료하지 못했습니다.' }, { status: 503 });
    }
}
