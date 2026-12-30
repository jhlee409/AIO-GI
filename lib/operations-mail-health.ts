import type { Firestore } from 'firebase-admin/firestore';
import { readTrainingCycle } from './training-cycle';
import { emitOperationsEvent, type HealthSample } from './operations-health';
import { RESULT_MAIL_COLLECTION } from './simulator-result-mail';

/** Scheduled read-only check scans simulator result mail records that need administrator review. */
export async function scanEducationMailAttention(db:Firestore):Promise<HealthSample>{
    const cycle=await readTrainingCycle(db);
    if(cycle.phase!=='active')return {outcome:'paused'};
    const resultAttention=await db.collection(RESULT_MAIL_COLLECTION).where('status','==','attention').get();
    const resultReviewRequired=resultAttention.docs.filter(doc=>doc.get('cycleId')===cycle.cycleId&&doc.get('mode')==='cloud').length;
    if(resultReviewRequired>0)emitOperationsEvent('result-mail','attention','uncertain',{reviewRequired:resultReviewRequired});
    return {outcome:'success',counts:{resultReviewRequired}};
}
