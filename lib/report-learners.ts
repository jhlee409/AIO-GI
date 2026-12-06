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

export async function getReportAccountIds(auth: Auth, emails: string[]): Promise<Map<string, string>> {
    const selected = [...new Set(emails.map(normalizeLearnerEmail).filter(Boolean))];
    const accounts = new Map<string, string>();
    for (let offset = 0; offset < selected.length; offset += 100) {
        const result = await auth.getUsers(selected.slice(offset, offset + 100).map(email => ({ email })));
        for (const user of result.users) {
            if (user.email) accounts.set(user.uid, normalizeLearnerEmail(user.email));
        }
    }
    return accounts;
}
