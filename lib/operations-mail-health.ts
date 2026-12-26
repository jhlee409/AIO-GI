import type { Firestore } from 'firebase-admin/firestore';
import { AUTOMATIC_DELIVERY_COLLECTION } from './automatic-education-delivery';
import { parseJobTimestampMs, readTrainingCycle } from './training-cycle';
import { emitOperationsEvent, type HealthSample } from './operations-health';
import { RESULT_MAIL_COLLECTION } from './simulator-result-mail';

/** Scheduled read-only check includes interrupted sends that never reached their final result write. */
export async function scanEducationMailAttention(db:Firestore,now=Date.now()):Promise<HealthSample>{
    const cycle=await readTrainingCycle(db);
    if(cycle.phase!=='active')return {outcome:'paused'};
    const [snapshot,resultAttention]=await Promise.all([
        db.collection(AUTOMATIC_DELIVERY_COLLECTION).where('status','in',['sending','uncertain','failed']).get(),
        db.collection(RESULT_MAIL_COLLECTION).where('status','==','attention').get(),
    ]);
    const review=new Set<string>(),expired=new Set<string>();
    for(const doc of snapshot.docs){
        const row=doc.data();if(row.cycleId!==cycle.cycleId)continue;
        const at=typeof row.attemptedAt==='number'?row.attemptedAt:parseJobTimestampMs(row.attemptedAt);
        const staleSending=row.status==='sending'&&at!==null&&now-at>=15*60_000;
        if(row.status==='uncertain'||row.status==='failed'||staleSending){
            const id=String(row.attemptId||doc.id);review.add(id);if(staleSending)expired.add(id);
        }
    }
    const resultReviewRequired=resultAttention.docs.filter(doc=>doc.get('cycleId')===cycle.cycleId&&doc.get('mode')==='cloud').length;
    if(resultReviewRequired>0)emitOperationsEvent('result-mail','attention','uncertain',{reviewRequired:resultReviewRequired});
    return {outcome:'success',counts:{reviewRequired:review.size,expiredSending:expired.size,resultReviewRequired}};
}
