import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { AdministratorEntry } from './auth';
export const ADMIN_DIRECTORY_PATH = 'admin_jobs/administrator_roles';
export const INITIAL_ADMIN_EMAIL = 'jhlee409@gmail.com';
const MAX_ADMINS = 2;
export async function readAdministratorDirectory(db: Firestore, transaction?: Transaction): Promise<AdministratorEntry[]> {
    const ref = db.doc(ADMIN_DIRECTORY_PATH);
    const current = transaction ? await transaction.get(ref) : await ref.get();
    if (current.exists) {
        const data = current.data();
        const saved = data?.entries as (AdministratorEntry & { role?: string })[] | undefined;
        if (data?.schemaVersion !== undefined && data.schemaVersion !== 2) throw new Error('지원하지 않는 관리자 권한 정보입니다.');
        if (!Array.isArray(saved) || saved.some(entry => !entry || typeof entry.email !== 'string' || !entry.email || entry.email !== entry.email.trim().toLowerCase()) ||
            new Set(saved.map(entry => entry.email)).size !== saved.length) throw new Error('관리자 권한 정보가 올바르지 않습니다.');
        // The previous two-tier directory had at most two full-authority holders.
        // Only those holders become administrators of the new single-tier directory.
        const entries = data?.schemaVersion === 2 ? saved : saved.filter(entry => entry.role === 'superadmin');
        if (!entries.length || entries.length > MAX_ADMINS) throw new Error('관리자 인원 정보가 올바르지 않습니다.');
        return entries.map(({ email, appointedAt, appointedBy }) => ({ email, appointedAt: appointedAt ?? null, appointedBy: appointedBy ?? null }));
    }
    // Bootstrap is available only until the authoritative directory is first saved.
    const legacy = db.collection('admins');
    const snapshot = transaction ? await transaction.get(legacy) : await legacy.get();
    const entries: AdministratorEntry[] = [{ email: INITIAL_ADMIN_EMAIL, appointedAt: null, appointedBy: null }];
    const delegates = snapshot.docs.filter(doc => doc.id.trim().toLowerCase() !== INITIAL_ADMIN_EMAIL);
    // Keep a sole existing delegate within capacity; where several existed, the
    // initial administrator selects the second account explicitly.
    if (delegates.length === 1) {
        const doc = delegates[0];
        const data = doc.data();
        entries.push({ email: doc.id.trim().toLowerCase(), appointedAt: typeof data.addedAt === 'string' ? data.addedAt : null,
            appointedBy: typeof data.addedBy === 'string' ? data.addedBy : null });
    }
    return entries;
}

