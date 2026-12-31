import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
export class RosterSyncBusy extends Error {}
export async function withRosterSyncLease<T>(db: Firestore, work: (assertLease:()=>Promise<void>) => Promise<T>): Promise<T> {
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
        const assertLease=async()=>{await db.runTransaction(async transaction=>{
            const current=await transaction.get(lock);
            if(current.get('owner')!==owner||Number(current.get('expiresAt'))<=Date.now())throw new RosterSyncBusy('명단 작업 잠금이 바뀌어 정리를 중단했습니다.');
            transaction.set(lock,{owner,expiresAt:Date.now()+10*60*1000});
        });};
        return await work(assertLease);
    } finally {
        await db.runTransaction(async transaction => {
            const current = await transaction.get(lock);
            if (current.get('owner') === owner) transaction.delete(lock);
        }).catch(() => console.error('Unable to release roster sync lease'));
    }
}

