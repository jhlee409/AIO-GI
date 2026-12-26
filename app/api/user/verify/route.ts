/**
 * API Route: Verify Signed-In User Roster & Active Status
 * Requires a verified Firebase Auth ID token; never reads or compares plaintext passwords.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { isAdminEmail } from '@/lib/auth-server';
import { isRosterInactive, ROSTER_EMAIL_FIELDS } from '@/lib/user-roster';
import { getErrorDetails } from '@/lib/error-handler';

async function findRosterRecordByEmail(email: string): Promise<Record<string, unknown> | null> {
    const trimmed = email.trim();
    if (!trimmed) return null;
    const candidates = [...new Set([trimmed, trimmed.toLowerCase()])];
    const adminDb = getAdminDb();

    for (const collection of ['users', 'patients']) {
        const ref = adminDb.collection(collection);
        for (const field of ROSTER_EMAIL_FIELDS) {
            for (const candidate of candidates) {
                const snapshot = await ref.where(field, '==', candidate).limit(1).get();
                if (!snapshot.empty) {
                    return snapshot.docs[0].data() as Record<string, unknown>;
                }
            }
        }
    }

    return null;
}

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;

    try {
        const userData = await findRosterRecordByEmail(access.email);

        if (!userData) {
            const isAdmin = await isAdminEmail(access.email);
            if (isAdmin) {
                return NextResponse.json({
                    success: true,
                    position: '',
                    name: '',
                    hospital: '',
                    email: access.email,
                    isInstructor: false,
                    isAdmin: true,
                });
            }
            return NextResponse.json(
                { error: '등록된 사용자 정보와 일치하지 않습니다. 관리자에게 문의해주세요.' },
                { status: 403 }
            );
        }

        if (isRosterInactive(userData)) {
            return NextResponse.json(
                { error: '비활성화된 계정입니다. 관리자에게 문의해주세요.' },
                { status: 403 }
            );
        }

        return NextResponse.json({
            success: true,
            position: userData['직위'] || userData['position'] || '',
            name: userData['이름'] || userData['성명'] || userData['name'] || '',
            hospital: userData['병원'] || userData['병원명'] || userData['hospital'] || '',
            email: access.email,
            isInstructor: userData['교육자'] === 'yes' || userData['instructor'] === 'yes',
            isAdmin: userData['관리자'] === 'yes' || userData['admin'] === 'yes',
        });
    } catch (error) {
        console.error('Error verifying user account:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to verify user account' },
            { status: 500 }
        );
    }
}

