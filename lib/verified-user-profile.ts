import { getAdminDb } from '@/lib/firebase-admin';
import { getRosterEmail, isRosterInactive, ROSTER_EMAIL_FIELDS } from '@/lib/user-roster';

export interface VerifiedUserProfile {
    position: string;
    name: string;
    hospital: string;
    isInstructor?: boolean;
}

// Only fetch the fields used for identity, profile and active-state decisions.
const VERIFIED_PROFILE_FIELDS = [
    ...ROSTER_EMAIL_FIELDS, '직위', '직책', 'position', '이름', '성명', 'name',
    '병원', '병원명', 'hospital', '교육자', 'instructor', '활성상태', 'active', 'Active', 'ACTIVE',
] as const;

function profileFrom(data: FirebaseFirestore.DocumentData): VerifiedUserProfile {
    return {
        position: String(data['직위'] || data['직책'] || data['position'] || '').trim(),
        name: String(data['이름'] || data['성명'] || data['name'] || '').trim(),
        hospital: String(data['병원'] || data['병원명'] || data['hospital'] || '').trim(),
        isInstructor: String(data['교육자'] ?? data['instructor'] ?? '').trim().toLowerCase() === 'yes',
    };
}

export async function lookupRosterMembership(email: string): Promise<{ status: 'active'; profile: VerifiedUserProfile } | { status: 'inactive' | 'missing' }> {
    const trimmed = email.trim();
    if (!trimmed) return { status: 'missing' };
    const normalized = trimmed.toLowerCase();
    const candidates = [...new Set([trimmed, normalized])];
    const db = getAdminDb();
    for (const collection of ['users', 'patients']) {
        const ref = db.collection(collection).select(...VERIFIED_PROFILE_FIELDS);
        // Fast path: check canonical Korean email field with exact input first (1 RTT for standard rows).
        const primary = await ref.where(ROSTER_EMAIL_FIELDS[0], '==', trimmed).limit(1).get();
        if (!primary.empty) {
            const data = primary.docs[0].data();
            return isRosterInactive(data) ? { status: 'inactive' } : { status: 'active', profile: profileFrom(data) };
        }
        // Run remaining (field, candidate) lookups in parallel while preserving deterministic precedence.
        const remainingQueries: Array<{ field: string; candidate: string }> = [];
        for (const field of ROSTER_EMAIL_FIELDS) {
            for (const candidate of candidates) {
                if (field === ROSTER_EMAIL_FIELDS[0] && candidate === trimmed) continue;
                remainingQueries.push({ field, candidate });
            }
        }
        const snapshots = await Promise.allSettled(
            remainingQueries.map(({ field, candidate }) => ref.where(field, '==', candidate).limit(1).get())
        );
        // Preserve ordered lookup semantics even when later parallel requests fail.
        for (const snapshot of snapshots) {
            if (snapshot.status === 'rejected') throw snapshot.reason;
            if (!snapshot.value.empty) {
                const data = snapshot.value.docs[0].data();
                return isRosterInactive(data) ? { status: 'inactive' } : { status: 'active', profile: profileFrom(data) };
            }
        }
        // Older imported Excel rows can contain arbitrary mixed-case email spellings.
        // Preserve their access without changing the stored roster or relying on an auth UID.
        const legacy = (await ref.get()).docs.filter(doc => getRosterEmail(doc.data()).toLowerCase() === normalized);
        if (legacy.length > 1) return { status: 'inactive' };
        if (legacy.length === 1) {
            const data = legacy[0].data();
            return isRosterInactive(data) ? { status: 'inactive' } : { status: 'active', profile: profileFrom(data) };
        }
    }
    return { status: 'missing' };
}

export async function getVerifiedUserProfile(email: string): Promise<VerifiedUserProfile | null> {
    const result = await lookupRosterMembership(email);
    return result.status === 'active' ? result.profile : null;
}
