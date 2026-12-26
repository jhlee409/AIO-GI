import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { TrainingCyclePaused, withCycleWriteLease } from './training-cycle.ts';
import { isAdminEmail } from '@/lib/auth-server';
import { lookupRosterMembership, type VerifiedUserProfile } from '@/lib/verified-user-profile';

export interface ApiUser {
    uid: string;
    email: string;
    profile?: VerifiedUserProfile;
}

export interface InstructorUser extends ApiUser {
    isAdmin: boolean;
    hospital: string;
}

const unauthorized = () => NextResponse.json({ error: 'Authentication required' }, { status: 401 });
const forbidden = () => NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });

async function authenticateUser(request: NextRequest, bodyToken?: string | null): Promise<ApiUser | NextResponse> {
    const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] || bodyToken;
    if (!token) return unauthorized();
    try {
        const decoded = await getAdminAuth().verifyIdToken(token, true);
        if (!decoded.email) return unauthorized();
        return { uid: decoded.uid, email: decoded.email.trim() };
    } catch {
        return unauthorized();
    }
}

// A Firebase ID token proves account identity; membership is a separate live authorization check.
export async function requireUser(request: NextRequest, bodyToken?: string | null): Promise<ApiUser | NextResponse> {
    const user = await authenticateUser(request, bodyToken);
    if (user instanceof NextResponse) return user;
    try {
        const membership = await lookupRosterMembership(user.email);
        if (membership.status === 'active') return { ...user, profile: membership.profile };
        if (await isAdminEmail(user.email)) return user;
        return NextResponse.json({ error: membership.status === 'inactive'
            ? '비활성화된 계정입니다. 관리자에게 문의해주세요.'
            : '등록된 사용자 정보와 일치하지 않습니다. 관리자에게 문의해주세요.' }, { status: 403 });
    } catch {
        return NextResponse.json({ error: '사용자 명단을 확인하지 못했습니다. 잠시 후 다시 시도해주세요.' }, { status: 503 });
    }
}

export async function requireAdmin(request: NextRequest): Promise<ApiUser | NextResponse> {
    const user = await authenticateUser(request);
    if (user instanceof NextResponse) return user;
    return await isAdminEmail(user.email) ? user : forbidden();
}

export async function requireInstructor(request: NextRequest): Promise<InstructorUser | NextResponse> {
    const user = await requireUser(request);
    if (user instanceof NextResponse) return user;
    if (await isAdminEmail(user.email)) return { ...user, isAdmin: true, hospital: '' };
    const profile = user.profile;
    if (!profile?.isInstructor) return forbidden();
    if (!profile.hospital) return NextResponse.json({ error: 'Hospital information is required' }, { status: 403 });
    return { ...user, isAdmin: false, hospital: profile.hospital };
}

/** Hold a cycle writer lease until all completion writes in the request finish. */
export async function withTrainingCycleWrite<T>(action: () => Promise<T>): Promise<T | NextResponse> {
    try { return await withCycleWriteLease(getAdminDb(), action); }
    catch (error) {
        if (error instanceof TrainingCyclePaused) return NextResponse.json({ error: error.message, code: 'TRAINING_CYCLE_PAUSED' }, { status: 503 });
        throw error;
    }
}
