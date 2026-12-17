/**
 * API Route: Get User Profile
 * Gets user information (position, name) from users collection by email
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { isAdminEmail } from '@/lib/auth-server';
import { getErrorDetails } from '@/lib/error-handler';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    try {
        // Firebase Admin SDK 초기화 (lazy initialization)
        const adminDb = getAdminDb();

        const email = request.nextUrl.searchParams.get('email');

        if (!email) {
            return NextResponse.json(
                { error: 'Email is required' },
                { status: 400 }
            );
        }
        if (email.toLowerCase() !== access.email.toLowerCase()) {
            return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
        }

        // Search for user in users collection by email (fallback to patients for backward compatibility)

        // Try users collection first
        const usersRef = adminDb.collection('users');
        let snapshot = await usersRef
            .where('이메일', '==', email)
            .limit(1)
            .get();

        if (snapshot.empty) {
            // Try alternative email field names in users collection
            snapshot = await usersRef
                .where('email', '==', email)
                .limit(1)
                .get();
        }

        if (snapshot.empty) {
            // Fallback to patients collection for backward compatibility
            const patientsRef = adminDb.collection('patients');
            snapshot = await patientsRef
                .where('이메일', '==', email)
                .limit(1)
                .get();
            
            if (snapshot.empty) {
                // Try alternative email field names in patients collection
                snapshot = await patientsRef
                    .where('email', '==', email)
                    .limit(1)
                    .get();
            }
        }

        if (snapshot.empty) {
            return NextResponse.json(
                { error: 'User not found' },
                { status: 404 }
            );
        }

        const userData: Record<string, unknown> = snapshot.docs[0].data();
        return NextResponse.json({
            position: userData['직위'] || userData['position'] || '',
            name: userData['이름'] || userData['name'] || '',
            hospital: userData['병원'] || userData['병원명'] || userData['hospital'] || '',
            isInstructor: userData['교육자'] === 'yes' || userData['instructor'] === 'yes',
            canEditEgdAnnotations: await isAdminEmail(access.email),
            email: email,
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching user profile:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to fetch user profile' },
            { status: 500 }
        );
    }
}

