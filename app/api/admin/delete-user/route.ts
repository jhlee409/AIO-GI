/**
 * API Route: Delete User
 * Uses Firebase Admin SDK to delete a user from Authentication
 * CRITICAL: Only accessible from server-side
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { administratorRole, readAdministratorDirectory } from '@/lib/auth-server';
import { withRosterSyncLease } from '@/lib/roster-auth-sync';
import { requireAdmin } from '@/lib/api-auth';
import { getErrorDetails } from '@/lib/error-handler';

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { uid } = await request.json();

        if (!uid) {
            return NextResponse.json(
                { error: 'User ID is required' },
                { status: 400 }
            );
        }

        const db = getAdminDb();
        return await withRosterSyncLease(db, async () => {
            const adminAuth = getAdminAuth();
            const user = await adminAuth.getUser(uid);
            const admins = await readAdministratorDirectory(db);
            if (administratorRole(admins, user.email)) return NextResponse.json({ error: '관리자 권한을 해제한 뒤 계정을 삭제할 수 있습니다.' }, { status: 403 });
            await adminAuth.deleteUser(uid);
            return NextResponse.json({ success: true });
        });
    } catch (error) {
        const errorDetails = getErrorDetails(error);
        console.error('Error deleting user:', error);
        
        // Check if error is already our custom error
        if (errorDetails.status === 403) {
            return NextResponse.json(
                { error: errorDetails.message },
                { status: 403 }
            );
        }
        
        return NextResponse.json(
            { error: errorDetails.message || 'Failed to delete user' },
            { status: 500 }
        );
    }
}
