/**
 * API Route: Users Management
 * CRUD operations for user data in Firestore
 * CRITICAL: Only accessible from server-side
 */
import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';
import { readRoster, reconcileRosterAuth } from '@/lib/roster-auth-sync';
import { requireAdmin } from '@/lib/api-auth';
import { administratorRole, readAdministratorDirectory } from '@/lib/auth-server';
import { normalizeRosterJoinDate, getRosterEmail, getRosterPassword, isValidRosterEmail, hasRosterEmailMatching, isRosterCollection, isRosterDocumentId, isRosterPasswordField, normalizeRosterMailReceipt, getRosterMailReceipt, ROSTER_MAIL_RECEIPT_FIELDS, ROSTER_MAIL_RECEIPT_FIELD, ROSTER_EMAIL_FIELDS } from '@/lib/user-roster';
import { liveRosterRow, persistRosterYear, recordRosterRemovals, rosterAdditionFields, rosterMutationCycle } from '@/lib/roster-history';
import { readTrainingCycle } from '@/lib/training-cycle';
import { getErrorDetails } from '@/lib/error-handler';

const USERS_COLLECTION = 'users';
export const maxDuration = 300;

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const db = getAdminDb();
        const [roster, cycle, admins] = await Promise.all([readRoster(db), readTrainingCycle(db), readAdministratorDirectory(db)]);
        const users = roster.docs.map(doc => liveRosterRow(doc, roster.collection, cycle.cycleId));
        return NextResponse.json({ users, collection: roster.collection, protectedEmails: admins.map(entry => entry.email) });
    } catch {
        return NextResponse.json({ error: '사용자 명단을 읽지 못했습니다.' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { users } = await request.json();
        if (!Array.isArray(users) || users.length === 0 || users.length > 450 ||
            !users.every(row => row && typeof row === 'object' && !Array.isArray(row))) {
            return NextResponse.json({ error: '등록할 명단은 1~450행이어야 합니다.' }, { status: 400 });
        }

        const invalidRows: number[] = [];
        const valid = users.flatMap((row: Record<string, unknown>, index: number) => {
            const user = ROSTER_MAIL_RECEIPT_FIELDS.some(field => Object.hasOwn(row, field))
                ? normalizeRosterMailReceipt(row) : { ...row };
            for (const field of ['id', '_id', 'createdAt', 'updatedAt', 'authPasswordPending', '_rosterAddedCycle', '_rosterAddedAt']) delete user[field];
            for (const field of Object.keys(user)) {
                if (!ROSTER_EMAIL_FIELDS.some(emailField => emailField === field) && !isRosterPasswordField(field)) continue;
                const value = user[field];
                if (typeof value === 'string' || typeof value === 'number') user[field] = String(value).trim();
            }
            if(Object.hasOwn(user,'합류일')) {const date=normalizeRosterJoinDate(user['합류일']);if(date===null){invalidRows.push(index+1);return [];}user['합류일']=date;}
            const email = getRosterEmail(user).toLowerCase();
            if (!isValidRosterEmail(email)) {
                invalidRows.push(index + 1);
                return [];
            }
            return [{ user, email }];
        });

        const db = getAdminDb();
        const { collection, inserted } = await db.runTransaction(async transaction => {
            const cycle = await rosterMutationCycle(db, transaction);
            const now = new Date();
            const current = await transaction.get(db.collection(USERS_COLLECTION));
            const legacy = current.empty ? await transaction.get(db.collection('patients')) : null;
            const collection = legacy && !legacy.empty ? 'patients' as const : 'users' as const;
            const existing = new Set((legacy && !legacy.empty ? legacy : current).docs
                .map(doc => getRosterEmail(doc.data()).toLowerCase()));
            const inserted: Array<{ id: string; email: string }> = [];
            persistRosterYear(db, transaction, cycle);
            for (const { user, email } of valid) {
                if (existing.has(email)) continue;
                const id = 'member-' + createHash('sha256').update(email).digest('hex');
                const ref = db.collection(collection).doc(id);
                transaction.create(ref, { ...user, ...rosterAdditionFields(cycle, now), authPasswordPending: Boolean(getRosterPassword(user)), createdAt: now, updatedAt: now });
                inserted.push({ id, email });
                existing.add(email);
            }
            return { collection, inserted };
        });

        let results;
        if (inserted.length > 0) {
            try {
                results = await reconcileRosterAuth(db, getAdminAuth(), {
                    mode: 'selected',
                    collection,
                    userIds: inserted.map(user => user.id),
                });
            } catch {
                // A successful roster write is kept even if the Auth part must be retried.
                results = { collection, failedRows: inserted.map(user => ({
                    ...user, reason: '명단은 저장했습니다. 이 행의 Auth 등록을 다시 시도해 주세요.',
                })) };
            }
        }
        return NextResponse.json({
            success: true, added: inserted.length, skipped: valid.length - inserted.length,
            invalidRows, total: users.length, results,
        });
    } catch {
        return NextResponse.json({ error: '사용자 명단을 저장하지 못했습니다.' }, { status: 500 });
    }
}

export async function PATCH(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { userId, collection = USERS_COLLECTION, fields } = await request.json();
        if (!isRosterCollection(collection) || !isRosterDocumentId(userId) ||
            !fields || typeof fields !== 'object' || Array.isArray(fields)) {
            return NextResponse.json({ error: '수정할 사용자 ID와 항목을 확인해 주세요.' }, { status: 400 });
        }
        const allowed = ['합류일', '이름', '병원', '직위', '년도', '활성상태', '교육자', '비밀번호'];
        const values = Object.fromEntries(allowed.filter(key => typeof fields[key] === 'string')
            .map(key => [key, fields[key].trim()]));
        if (ROSTER_MAIL_RECEIPT_FIELDS.some(field => Object.hasOwn(fields, field))) {
            values[ROSTER_MAIL_RECEIPT_FIELD] = getRosterMailReceipt(fields);
        }
        if(Object.hasOwn(fields,'합류일')) {const date=normalizeRosterJoinDate(fields['합류일']);if(date===null)return NextResponse.json({error:'합류일은 올바른 YYYY-MM-DD 날짜여야 합니다.'},{status:400});values['합류일']=date;}
        const password = getRosterPassword(values);
        if (password && password.length < 6) {
            return NextResponse.json({ error: '새 비밀번호는 6자 이상이어야 합니다.' }, { status: 400 });
        }
        if (!password) delete values['비밀번호'];
        const db = getAdminDb();
        const ref = db.collection(collection).doc(userId);
        const saved = await db.runTransaction(async transaction => {
            const cycle = await rosterMutationCycle(db, transaction);
            const doc = await transaction.get(ref);
            const admins = await readAdministratorDirectory(db, transaction);
            if (!doc.exists) return 'missing';
            if (password && hasRosterEmailMatching(doc.data() ?? {}, email => administratorRole(admins, email) !== null)) return 'protected-password';
            persistRosterYear(db, transaction, cycle);
            transaction.update(ref, {
                ...values,
                ...(password ? { authPasswordPending: true } : {}),
                updatedAt: new Date(),
            });
            return 'saved';
        });
        if (saved === 'protected-password') return NextResponse.json({ error: '관리자 인증 비밀번호는 명단에서 변경할 수 없습니다.' }, { status: 403 });
        if (saved === 'missing') return NextResponse.json({ error: '이 사용자 기록은 수정할 수 없습니다.' }, { status: 409 });
        return NextResponse.json({ success: true });
    } catch {
        return NextResponse.json({ error: '사용자 정보를 저장하지 못했습니다.' }, { status: 500 });
    }
}

// DELETE: Delete a user
export async function DELETE(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { userId, collection = USERS_COLLECTION } = await request.json();

        if (!isRosterDocumentId(userId) || !isRosterCollection(collection)) {
            return NextResponse.json(
                { error: 'User ID is required' },
                { status: 400 }
            );
        }

        const adminDb = getAdminDb();

        const ref = adminDb.collection(collection).doc(userId);
        const outcome = await adminDb.runTransaction(async transaction => {
            const cycle = await rosterMutationCycle(adminDb, transaction);
            const userDoc = await transaction.get(ref);
            if (!userDoc.exists) return 'missing';
            const admins = await readAdministratorDirectory(adminDb, transaction);
            if (hasRosterEmailMatching(userDoc.data() ?? {}, email => administratorRole(admins, email) !== null)) return 'protected';
            persistRosterYear(adminDb, transaction, cycle);
            recordRosterRemovals(adminDb, transaction, cycle, collection, [userDoc]);
            transaction.delete(ref);
            return 'deleted';
        });
        if (outcome === 'protected') {
            return NextResponse.json({ error: '관리자 기록은 관리자 관리에서 권한을 해제한 뒤 삭제할 수 있습니다.' }, { status: 403 });
        }
        if (outcome === 'missing') {
            return NextResponse.json({ error: '사용자 기록이 없습니다.' }, { status: 404 });
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error deleting user:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to delete user' },
            { status: 500 }
        );
    }
}

