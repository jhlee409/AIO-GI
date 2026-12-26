/**
 * API Route: Get User Profile
 * Gets user information (position, name) from users collection by email
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { isAdminEmail } from '@/lib/auth-server';
import { getErrorDetails } from '@/lib/error-handler';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    try {
        const email = request.nextUrl.searchParams.get('email');
        if (!email) return NextResponse.json({ error: 'Email is required' }, { status: 400 });
        if (email.toLowerCase() !== access.email.toLowerCase()) return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
        const profile = access.profile;
        if (!profile) return NextResponse.json({ error: 'User not found' }, { status: 404 });
        return NextResponse.json({
            position: profile.position, name: profile.name, hospital: profile.hospital,
            isInstructor: profile.isInstructor === true, canEditEgdAnnotations: await isAdminEmail(access.email), email: access.email,
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error fetching user profile:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to fetch user profile' },
            { status: 500 }
        );
    }
}

