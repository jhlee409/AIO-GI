import { getAdminDb } from '@/lib/firebase-admin';
import { getRosterEmail, isRosterInactive, ROSTER_EMAIL_FIELDS } from '@/lib/user-roster';

export interface VerifiedUserProfile {
    position: string;
    name: string;
    hospital: string;
    isInstructor?: boolean;
}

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
        const ref = db.collection(collection);
        for (const field of ROSTER_EMAIL_FIELDS) {
            for (const candidate of candidates) {
                const snapshot = await ref.where(field, '==', candidate).limit(1).get();
                if (snapshot.empty) continue;
                const data = snapshot.docs[0].data();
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
