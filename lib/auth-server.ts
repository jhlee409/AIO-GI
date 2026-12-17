/** Authoritative Firebase administrator directory, limited to two equal administrators. */
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import type { AdministratorEntry } from '@/lib/auth';

export const ADMIN_DIRECTORY_PATH = 'admin_jobs/administrator_roles';
export const INITIAL_ADMIN_EMAIL = 'jhlee409@gmail.com';
const MAX_ADMINS = 2;

export function administratorRole(entries: AdministratorEntry[], email: string | null | undefined): 'admin' | null {
    return entries.some(entry => entry.email === email?.trim().toLowerCase()) ? 'admin' : null;
}

export async function readAdministratorDirectory(db: Firestore = getAdminDb(), transaction?: Transaction): Promise<AdministratorEntry[]> {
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

export async function getAdministratorRole(email: string | null | undefined): Promise<'admin' | null> {
    if (!email) return null;
    try { return administratorRole(await readAdministratorDirectory(), email); }
    catch (error) { console.error('Error checking admin status:', error); return null; }
}

export async function isAdminEmail(email: string | null | undefined): Promise<boolean> {
    return (await getAdministratorRole(email)) !== null;
}

export class AdministratorChangeError extends Error {
    constructor(message: string, public readonly status: number) { super(message); }
}

export async function changeAdministrator(db: Firestore, actor: string, email: string, remove: boolean) {
    return db.runTransaction(async transaction => {
        let entries = await readAdministratorDirectory(db, transaction);
        if (!administratorRole(entries, actor)) throw new AdministratorChangeError('관리자만 관리자 권한을 변경할 수 있습니다.', 403);
        const existing = administratorRole(entries, email);
        if (remove) {
            if (!existing) throw new AdministratorChangeError('등록된 관리자가 아닙니다.', 404);
            if (entries.length === 1) throw new AdministratorChangeError('관리자는 최소 1명이 필요합니다. 다른 관리자를 먼저 임명해 주세요.', 409);
            entries = entries.filter(entry => entry.email !== email);
        } else {
            if (existing) throw new AdministratorChangeError('이미 관리자 권한이 있습니다.', 409);
            if (entries.length >= MAX_ADMINS) throw new AdministratorChangeError('관리자는 최대 2명입니다. 기존 관리자 한 명의 권한을 먼저 해제해 주세요.', 409);
            entries = [...entries, { email, appointedAt: new Date().toISOString(), appointedBy: actor.trim().toLowerCase() }];
        }
        transaction.set(db.doc(ADMIN_DIRECTORY_PATH), { schemaVersion: 2, entries });
        return { entries };
    });
}
