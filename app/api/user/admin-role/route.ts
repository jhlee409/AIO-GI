import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdministratorRole } from '@/lib/auth-server';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    const role = await getAdministratorRole(access.email);
    return NextResponse.json({ role: role ? 'admin' : 'user' }, { headers: { 'Cache-Control': 'no-store' } });
}
