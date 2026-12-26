import { getAdminDb } from '@/lib/firebase-admin';
import { isRosterInactive, ROSTER_EMAIL_FIELDS } from '@/lib/user-roster';

export interface VerifiedUserProfile {
    position: string;
    name: string;
    hospital: string;
}

export async function getVerifiedUserProfile(email: string): Promise<VerifiedUserProfile | null> {
    const trimmed = email.trim();
    if (!trimmed) return null;
    const candidates = [...new Set([trimmed, trimmed.toLowerCase()])];
    const db = getAdminDb();
    for (const collection of ['users', 'patients']) {
        for (const field of ROSTER_EMAIL_FIELDS) {
            for (const candidate of candidates) {
                const snapshot = await db.collection(collection).where(field, '==', candidate).limit(1).get();
                if (snapshot.empty) continue;
                const data = snapshot.docs[0].data();
                if (isRosterInactive(data)) return null;
                return {
                    position: String(data['직위'] || data['position'] || '').trim(),
                    name: String(data['이름'] || data['성명'] || data['name'] || '').trim(),
                    hospital: String(data['병원'] || data['병원명'] || data['hospital'] || '').trim(),
                };
            }
        }
    }
    return null;
}
