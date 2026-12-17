import { randomUUID } from 'node:crypto';
import type { Auth, UpdateRequest, UserRecord } from 'firebase-admin/auth';
import type { Firestore, DocumentSnapshot } from 'firebase-admin/firestore';
import { readAdministratorDirectory } from '@/lib/auth-server';
import { normalizeLearnerEmail, preserveRetiredAuthIdentity } from '@/lib/report-learners';
import { getRosterEmail, getRosterPassword, isValidRosterEmail, isRosterInactive, type RosterCollection } from '@/lib/user-roster';

type RosterSnapshot = { collection: RosterCollection; docs: DocumentSnapshot[] };
type RosterAuthRequest =
    | { mode: 'mirror' }
    | { mode: 'mirror-delete' | 'selected'; collection: RosterCollection; userIds: string[] };
export type RosterAuthFailure = { id: string; email: string; reason: string };

export class RosterSyncBusy extends Error {}
export class RosterMirrorEmpty extends Error {}

export async function readRoster(db: Firestore): Promise<RosterSnapshot> {
    const current = await db.collection('users').get();
    if (!current.empty) return { collection: 'users', docs: current.docs };
    const legacy = await db.collection('patients').get();
    return legacy.empty ? { collection: 'users', docs: [] } : { collection: 'patients', docs: legacy.docs };
}

export async function withRosterSyncLease<T>(db: Firestore, work: () => Promise<T>): Promise<T> {
    const lock = db.doc('admin_jobs/roster_auth_sync');
    const owner = randomUUID();
    const acquired = await db.runTransaction(async transaction => {
        const current = await transaction.get(lock);
        if (Number(current.get('expiresAt')) > Date.now()) return false;
        transaction.set(lock, { owner, expiresAt: Date.now() + 10 * 60 * 1000 });
        return true;
    });
    if (!acquired) throw new RosterSyncBusy('다른 명단 미러링이 진행 중입니다. 완료 후 다시 시도해 주세요.');
    try {
        return await work();
    } finally {
        await db.runTransaction(async transaction => {
            const current = await transaction.get(lock);
            if (current.get('owner') === owner) transaction.delete(lock);
        }).catch(() => console.error('Unable to release roster sync lease'));
    }
}

function authCode(error: unknown) {
    return (error as { code?: string } | null)?.code;
}

async function listAuthUsers(auth: Auth) {
    const users: UserRecord[] = [];
    let pageToken: string | undefined;
    do {
        const page = await auth.listUsers(1000, pageToken);
        users.push(...page.users);
        pageToken = page.pageToken;
    } while (pageToken);
    return users;
}

export async function reconcileRosterAuth(
    db: Firestore,
    auth: Auth,
    request: RosterAuthRequest,
) {
    return withRosterSyncLease(db, async () => {
        const administratorEmails = new Set((await readAdministratorDirectory(db)).map(entry => entry.email));
        const mirror = request.mode !== 'selected';
        const roster: RosterSnapshot = request.mode !== 'selected' ? await readRoster(db) : {
            collection: request.collection,
            docs: await db.getAll(...request.userIds.map(id => db.collection(request.collection).doc(id))),
        };
        if (request.mode === 'mirror' && !roster.docs.length) {
            throw new RosterMirrorEmpty('표에 등록된 사용자가 없어 전체 미러링을 중단했습니다.');
        }

        const deleteMissing = request.mode === 'mirror-delete';
        const matchesRequestedRoster = (snapshot: RosterSnapshot) => {
            if (request.mode !== 'mirror-delete') return true;
            const ids = new Set(request.userIds);
            return snapshot.collection === request.collection &&
                snapshot.docs.length === ids.size && snapshot.docs.every(doc => ids.has(doc.id));
        };
        const accounts = mirror ? await listAuthUsers(auth) : [];
        const byEmail = new Map(accounts.map(account => [account.email?.toLowerCase(), account]));
        const emails = new Set<string>();
        const duplicated = new Set<string>();
        for (const doc of roster.docs) {
            const email = getRosterEmail(doc.data() ?? {}).toLowerCase();
            if (!email) continue;
            if (emails.has(email)) duplicated.add(email);
            emails.add(email);
        }

        const results = {
            success: 0, alreadyExists: 0, updated: 0, disabledOutsideRoster: 0, deletedOutsideRoster: 0, outsideRosterFailures: 0,
            failedRows: [] as RosterAuthFailure[], rosterChanged: !matchesRequestedRoster(roster), invalidRosterEmail: false,
        };
        const fail = (id: string, email: string, reason: string) => {
            results.failedRows.push({ id, email, reason });
        };
        for (const doc of roster.docs) {
            const data = doc.data() ?? {};
            const email = getRosterEmail(data);
            const key = email.toLowerCase();
            if (administratorEmails.has(key)) continue;
            if (!doc.exists || !isValidRosterEmail(email) || duplicated.has(key)) {
                fail(doc.id, email, duplicated.has(key) ? '중복 이메일을 정리해 주세요.' : '명단의 이메일을 확인해 주세요.');
                continue;
            }

            const password = getRosterPassword(data);
            const pending = data.authPasswordPending === true;
            const disabled = isRosterInactive(data);
            const displayName = String(data['이름'] || data['성명'] || data.name || '').trim();
            try {
                let account = byEmail.get(key);
                if (!mirror) {
                    account = await auth.getUserByEmail(email).catch(error => {
                        if (authCode(error) === 'auth/user-not-found') return undefined;
                        throw error;
                    });
                }
                if ((!account || pending) && password.length < 6) {
                    fail(doc.id, email, '비밀번호를 6자 이상으로 수정해 주세요.');
                    continue;
                }
                if (!account) {
                    await auth.createUser({ email, password, disabled, displayName: displayName || undefined });
                    results.success++;
                } else {
                    const update: UpdateRequest = {};
                    if (account.disabled !== disabled) update.disabled = disabled;
                    if (displayName && account.displayName !== displayName) update.displayName = displayName;
                    if (pending) update.password = password;
                    if (Object.keys(update).length) {
                        await auth.updateUser(account.uid, update);
                        results.updated++;
                    } else {
                        results.alreadyExists++;
                    }
                }
                if (pending && doc.updateTime) {
                    await doc.ref.update({ authPasswordPending: false }, { lastUpdateTime: doc.updateTime });
                }
            } catch (error) {
                fail(doc.id, email, authCode(error) === 'auth/email-already-exists'
                    ? '동시에 등록된 계정입니다. 이 행을 다시 확인해 주세요.'
                    : 'Firebase Auth에 반영하지 못했습니다.');
            }
        }
        if (mirror) {
            const latest = await readRoster(db);
            const latestEmails = new Set(latest.docs.map(doc => getRosterEmail(doc.data() ?? {}).toLowerCase()).filter(Boolean));
            results.rosterChanged ||= !matchesRequestedRoster(latest) || latest.collection !== roster.collection ||
                emails.size !== latestEmails.size || [...emails].some(email => !latestEmails.has(email));
            results.invalidRosterEmail = deleteMissing && latest.docs.some(doc => !isValidRosterEmail(getRosterEmail(doc.data() ?? {})));
            if (!results.rosterChanged && !results.invalidRosterEmail && (deleteMissing || [...emails].some(isValidRosterEmail))) {
                for (const account of accounts) {
                    const email = normalizeLearnerEmail(account.email ?? '');
                    if (!email || administratorEmails.has(email) || latestEmails.has(email)) continue;
                    if (!deleteMissing && account.disabled) continue;
                    try {
                        if (deleteMissing) {
                            const current = await auth.getUser(account.uid);
                            if (normalizeLearnerEmail(current.email ?? '') !== email) {
                                results.outsideRosterFailures++;
                                continue;
                            }
                            await preserveRetiredAuthIdentity(db, account.uid, email);
                            await auth.deleteUser(account.uid);
                            results.deletedOutsideRoster++;
                        } else {
                            await auth.updateUser(account.uid, { disabled: true });
                            results.disabledOutsideRoster++;
                        }
                    } catch (error) {
                        if (authCode(error) !== 'auth/user-not-found') results.outsideRosterFailures++;
                    }
                }
            }
        }
        return { ...results, collection: roster.collection, failed: results.failedRows.length,
            errors: results.failedRows.slice(0, 10).map(row => (row.email || row.id) + ': ' + row.reason) };
    });
}
