import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';

export function getReportLearnerEmail(user: Record<string, unknown>): string {
    return String(user['이메일'] || user.email || user.Email || user.EMAIL || '').trim();
}

export function normalizeLearnerEmail(email: string): string {
    return email.trim().toLowerCase();
}

export async function getReportLearners(db: Firestore) {
    const [current, legacy] = await Promise.all([
        db.collection('users').get(),
        db.collection('patients').get(),
    ]);
    const learners: Array<Record<string, unknown>> = [];
    const emails = new Set<string>();
    for (const doc of [...current.docs, ...legacy.docs]) {
        const learner = { id: doc.id, ...doc.data() };
        const email = normalizeLearnerEmail(getReportLearnerEmail(learner));
        if (email && emails.has(email)) continue;
        if (email) emails.add(email);
        learners.push(learner);
    }
    return learners;
}

function retiredIdentityRef(db: Firestore, uid: string) {
    return db.doc('retired_auth_identities/uid-' + encodeURIComponent(uid));
}

export async function preserveRetiredAuthIdentity(db: Firestore, uid: string, email: string) {
    const ref = retiredIdentityRef(db, uid);
    const owner = normalizeLearnerEmail(email);
    await db.runTransaction(async transaction => {
        const saved = await transaction.get(ref);
        if (!saved.exists) {
            transaction.create(ref, { uid, email: owner });
        } else if (saved.get('uid') !== uid || saved.get('email') !== owner) {
            throw new Error('Retired Auth UID already has a different owner');
        }
    });
}

export async function getReportAccountIds(db: Firestore, auth: Auth, emails: Iterable<string>, uids: Iterable<string>) {
    const selected = new Set(Array.from(emails, normalizeLearnerEmail));
    const ids = [...new Set(uids)];
    const accounts = new Map<string, string>();
    if (!selected.size) return accounts;

    for (let offset = 0; offset < ids.length; offset += 100) {
        const batch = ids.slice(offset, offset + 100);
        const result = await auth.getUsers(batch.map(uid => ({ uid })));
        const liveUids = new Set(result.users.map(user => user.uid));
        for (const user of result.users) {
            const email = normalizeLearnerEmail(user.email ?? '');
            if (email && selected.has(email)) accounts.set(user.uid, email);
        }
        const missing = batch.filter(uid => !liveUids.has(uid));
        if (!missing.length) continue;
        const retired = await db.getAll(...missing.map(uid => retiredIdentityRef(db, uid)));
        for (const [index, record] of retired.entries()) {
            const uid = missing[index];
            const email = record.get('email');
            if (record.get('uid') === uid && typeof email === 'string' && selected.has(email)) {
                accounts.set(uid, email);
            }
        }
    }
    return accounts;
}
