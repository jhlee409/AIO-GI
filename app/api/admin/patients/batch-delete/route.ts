import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/api-auth';
import { administratorRole, readAdministratorDirectory } from '@/lib/auth-server';
import { persistRosterYear, recordRosterRemovals, rosterMutationCycle } from '@/lib/roster-history';
import { getRosterDuplicateGroups, hasRosterEmailMatching, isRosterCollection, isRosterDocumentId } from '@/lib/user-roster';

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { userIds, collection = 'users', duplicateKeepIds } = await request.json();
        if (!isRosterCollection(collection) || !Array.isArray(userIds) || userIds.length === 0 ||
            userIds.length > 200 || !userIds.every(isRosterDocumentId)) {
            return NextResponse.json({ error: '한 번에 1~200명의 유효한 사용자 ID를 선택해 주세요.' }, { status: 400 });
        }

        const ids = new Set<string>(userIds);
        if (duplicateKeepIds !== undefined &&
            (!Array.isArray(duplicateKeepIds) || !duplicateKeepIds.length ||
                !duplicateKeepIds.every(id => isRosterDocumentId(id) && !ids.has(id)))) {
            return NextResponse.json({ error: '중복 미리보기를 다시 열어 주세요.' }, { status: 400 });
        }
        const keepIds = new Set<string>(duplicateKeepIds);
        const db = getAdminDb();
        const roster = db.collection(collection);
        const refs = [...ids, ...keepIds].map(id => roster.doc(id));
        const result = await db.runTransaction(async transaction => {
            const cycle = await rosterMutationCycle(db, transaction);
            const docs = (await transaction.getAll(...refs)).filter(doc => doc.exists);
            const targets = docs.filter(doc => ids.has(doc.id));
            const admins = await readAdministratorDirectory(db, transaction);
            if (targets.some(doc => hasRosterEmailMatching(doc.data() ?? {}, email => administratorRole(admins, email) !== null))) {
                return { status: 403, error: '관리자 기록은 관리자 관리에서 권한을 해제한 뒤 삭제할 수 있습니다.' };
            }
            if (keepIds.size) {
                const groups = getRosterDuplicateGroups(docs.map(doc => ({ ...doc.data(), _id: doc.id })));
                const confirmed = new Set(groups.filter(group => keepIds.has(group.keep._id))
                    .flatMap(group => group.remove.map(user => user._id)));
                if (docs.length !== refs.length || [...ids].some(id => !confirmed.has(id))) {
                    return { status: 409, error: '명단이 바뀌었습니다. 중복 미리보기를 다시 열어 주세요.' };
                }
            }
            if (targets.length) persistRosterYear(db, transaction, cycle);
            recordRosterRemovals(db, transaction, cycle, collection, targets);
            targets.forEach(doc => transaction.delete(doc.ref));
            return { status: 200, deletedIds: targets.map(doc => doc.id) };
        });
        if (!result.deletedIds) {
            return NextResponse.json({ error: result.error }, { status: result.status });
        }
        return NextResponse.json({ success: true, deleted: result.deletedIds.length, deletedIds: result.deletedIds });
    } catch (error) {
        console.error('Error batch deleting roster users:', error);
        return NextResponse.json({ error: '사용자 기록을 삭제하지 못했습니다.' }, { status: 500 });
    }
}
