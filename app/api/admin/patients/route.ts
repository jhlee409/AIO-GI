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
import { isSuperAdminEmail } from '@/lib/auth-server';
import { getRosterEmail, getRosterPassword, isValidRosterEmail, hasRosterEmailMatching, isRosterCollection, isRosterDocumentId, isRosterPasswordField, omitRosterPasswords, ROSTER_EMAIL_FIELDS } from '@/lib/user-roster';
import { getErrorDetails } from '@/lib/error-handler';

const USERS_COLLECTION = 'users';
export const maxDuration = 300;

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const roster = await readRoster(getAdminDb());
        const users = roster.docs.map(doc => {
            const data = omitRosterPasswords(doc.data() ?? {});
            delete data.authPasswordPending;
            return { ...data, id: doc.id };
        });
        return NextResponse.json({ users, collection: roster.collection });
    } catch {
        return NextResponse.json({ error: '사용자 명단을 읽지 못했습니다.' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { users } = await request.json();
        if (!Array.isArray(users) || users.length === 0 || users.length > 500 ||
            !users.every(row => row && typeof row === 'object' && !Array.isArray(row))) {
            return NextResponse.json({ error: '등록할 명단은 1~500행이어야 합니다.' }, { status: 400 });
        }

        const invalidRows: number[] = [];
        const valid = users.flatMap((row: Record<string, unknown>, index: number) => {
            const user = { ...row };
            for (const field of ['id', '_id', 'createdAt', 'updatedAt', 'authPasswordPending']) delete user[field];
            for (const field of Object.keys(user)) {
                if (!ROSTER_EMAIL_FIELDS.some(emailField => emailField === field) && !isRosterPasswordField(field)) continue;
                const value = user[field];
                if (typeof value === 'string' || typeof value === 'number') user[field] = String(value).trim();
            }
            const email = getRosterEmail(user).toLowerCase();
            if (!isValidRosterEmail(email)) {
                invalidRows.push(index + 1);
                return [];
            }
            return [{ user, email }];
        });

        const db = getAdminDb();
        const { collection, inserted } = await db.runTransaction(async transaction => {
            const current = await transaction.get(db.collection(USERS_COLLECTION));
            const legacy = current.empty ? await transaction.get(db.collection('patients')) : null;
            const collection = legacy && !legacy.empty ? 'patients' as const : 'users' as const;
            const existing = new Set((legacy && !legacy.empty ? legacy : current).docs
                .map(doc => getRosterEmail(doc.data()).toLowerCase()));
            const inserted: Array<{ id: string; email: string }> = [];
            for (const { user, email } of valid) {
                if (existing.has(email)) continue;
                const id = 'member-' + createHash('sha256').update(email).digest('hex');
                const ref = db.collection(collection).doc(id);
                transaction.create(ref, { ...user, authPasswordPending: Boolean(getRosterPassword(user)), createdAt: new Date(), updatedAt: new Date() });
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
        const allowed = ['이름', '병원', '직위', '년도', '활성상태', '교육자', '대표여부', '비밀번호'];
        const values = Object.fromEntries(allowed.filter(key => typeof fields[key] === 'string')
            .map(key => [key, fields[key].trim()]));
        const password = getRosterPassword(values);
        if (password && password.length < 6) {
            return NextResponse.json({ error: '새 비밀번호는 6자 이상이어야 합니다.' }, { status: 400 });
        }
        if (!password) delete values['비밀번호'];
        const db = getAdminDb();
        const ref = db.collection(collection).doc(userId);
        const saved = await db.runTransaction(async transaction => {
            const doc = await transaction.get(ref);
            if (!doc.exists || hasRosterEmailMatching(doc.data() ?? {}, isSuperAdminEmail)) return false;
            transaction.update(ref, {
                ...values,
                ...(password ? { authPasswordPending: true } : {}),
                updatedAt: new Date(),
            });
            return true;
        });
        if (!saved) return NextResponse.json({ error: '이 사용자 기록은 수정할 수 없습니다.' }, { status: 409 });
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
            const userDoc = await transaction.get(ref);
            if (!userDoc.exists) return 'missing';
            if (hasRosterEmailMatching(userDoc.data() ?? {}, isSuperAdminEmail)) return 'protected';
            transaction.delete(ref);
            return 'deleted';
        });
        if (outcome === 'protected') {
            return NextResponse.json({ error: '최고관리자 기록은 삭제할 수 없습니다.' }, { status: 403 });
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

