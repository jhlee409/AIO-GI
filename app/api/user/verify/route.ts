/**
 * API Route: Verify Signed-In User Roster & Active Status
 * Requires a verified Firebase Auth ID token; never reads or compares plaintext passwords.
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { isAdminEmail } from '@/lib/auth-server';
import { getErrorDetails } from '@/lib/error-handler';

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;

    try {
        const profile = access.profile;
        return NextResponse.json({
            success: true,
            position: profile?.position || '',
            name: profile?.name || '',
            hospital: profile?.hospital || '',
            email: access.email,
            isInstructor: profile?.isInstructor === true,
            isAdmin: await isAdminEmail(access.email),
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error verifying user account:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to verify user account' },
            { status: 500 }
        );
    }
}

