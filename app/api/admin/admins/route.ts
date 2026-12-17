import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, getAdminAuth } from '@/lib/firebase-admin';
import { AdministratorChangeError, administratorRole, changeAdministrator, readAdministratorDirectory } from '@/lib/auth-server';
import { requireAdmin } from '@/lib/api-auth';
import { isValidRosterEmail } from '@/lib/user-roster';
import { withRosterSyncLease } from '@/lib/roster-auth-sync';

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const entries = await readAdministratorDirectory();
        return NextResponse.json({ admins: entries.map(entry => entry.email), entries, canManage: Boolean(administratorRole(entries, access.email)) }, { headers: { 'Cache-Control': 'no-store' } });
    } catch { return NextResponse.json({ error: '관리자 명단을 조회하지 못했습니다.' }, { status: 500 }); }
}

async function change(request: NextRequest, remove: boolean) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { email } = await request.json();
        if (typeof email !== 'string' || !isValidRosterEmail(email.trim()) || email.includes('/')) {
            return NextResponse.json({ error: '이메일을 확인해 주세요.' }, { status: 400 });
        }
        const normalized = email.trim().toLowerCase();
        const db = getAdminDb();
        return await withRosterSyncLease(db, async () => {
            if (!administratorRole(await readAdministratorDirectory(db), access.email)) {
                return NextResponse.json({ error: '관리자만 관리자 권한을 변경할 수 있습니다.' }, { status: 403 });
            }
            if (!remove) {
                try {
                    const account = await getAdminAuth().getUserByEmail(normalized);
                    if (account.disabled) return NextResponse.json({ error: '활성화된 Firebase Auth 계정을 선택해 주세요.' }, { status: 400 });
                } catch { return NextResponse.json({ error: 'Firebase Authentication에 등록된 사용자를 선택해 주세요.' }, { status: 404 }); }
            }
            const result = await changeAdministrator(db, access.email, normalized, remove);
            return NextResponse.json({ success: true, email: normalized, ...result });
        });
    } catch (error) {
        if (error instanceof AdministratorChangeError) return NextResponse.json({ error: error.message }, { status: error.status });
        return NextResponse.json({ error: '관리자 권한을 변경하지 못했습니다. 다시 시도해 주세요.' }, { status: 409 });
    }
}

export async function POST(request: NextRequest) { return change(request, false); }
export async function DELETE(request: NextRequest) { return change(request, true); }
