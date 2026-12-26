/** Return the authenticated user's instructor flag from the same verified roster used by report APIs. */
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    const email = request.nextUrl.searchParams.get('email');
    if (!email) return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    if (email.trim().toLowerCase() !== access.email.trim().toLowerCase()) {
        return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
    }
    return NextResponse.json({ isInstructor: access.profile?.isInstructor === true }, {
        headers: { 'Cache-Control': 'private, no-store' },
    });
}
