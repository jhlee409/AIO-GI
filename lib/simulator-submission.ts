import type { Firestore } from 'firebase-admin/firestore';
import type { Bucket } from '@google-cloud/storage';
import { UPLOAD_COLLECTION, validUploadId } from './private-upload-policy.ts';
import { matchesUploadObject, submittedVideoLink, type UploadRecord } from './private-upload.ts';
import { writeOwnedLearningLog } from './owned-learning-log.ts';
import { newResultMail, resultMailRef, getResultMailStatus, type ResultMailStatus } from './simulator-result-mail.ts';

type SimulatorModule = 'MT'|'SHT'|'LHT';
export type SimulatorLogWriter = (bucket: Bucket, name: string, prefix: string, email: string, body: Buffer) => Promise<string>;

/** The verified claim is durable before any log write. Reconciliation can finish after a browser closes. */
export async function finalizeSimulatorSubmission(db: Firestore, bucket: Bucket, id: string, writeLog: SimulatorLogWriter = writeOwnedLearningLog) {
    if (!validUploadId(id)) throw new Error('Invalid simulator submission');
    const ref = db.collection(UPLOAD_COLLECTION).doc(id);
    const record = (await ref.get()).data() as UploadRecord | undefined;
    if (!record || !['MT','SHT','LHT'].includes(record.scope) || record.claim!=='complete:'+id) throw new Error('Unverified simulator submission');
    const module = record.scope as SimulatorModule;
    if (record.state==='submitted') {
        // Historic completed uploads may already have been notified by the previous client.
        return {logPath:record.simulatorLogPath||`log/${record.position}-${record.name}-${module}`,notification:await getResultMailStatus(db,module,id)};
    }
    const details=record.simulatorCompletion;
    if(record.state!=='processing'||!details||!record.generation)throw new Error('Submission is not ready');
    const [meta]=await bucket.file(record.path).getMetadata();
    if(!matchesUploadObject(record,meta))throw new Error('Submission object changed');
    const fileName=record.path.split('/').at(-1)!;
    const videoUrl=submittedVideoLink(id);
    const values={position:details.position,name:details.name,hospital:details.hospital,email:record.ownerEmail,
        category:module==='LHT'?'Advanced course for F1':'Basic course',...(module==='LHT'?{section:'치료 내시경 기초'}:{}),
        action:module+' Video Upload','Video URL':videoUrl,'File Name':fileName,'File Size':(record.size/1024/1024).toFixed(2)+' MB','File Type':record.contentType};
    const text=Object.entries(values).map(([key,value])=>`${key}: ${value}`).join('\n')+`\nTimestamp: ${details.requestedAt}\nDate: ${new Date(details.requestedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})}`;
    const logPath=await writeLog(bucket,details.position+'-'+details.name+'-'+module,details.position+'-'+details.name+'-',record.ownerEmail,Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(text)]));
    const notification=newResultMail({submissionId:id,module,cycleId:record.cycleId,mode:details.mode,ownerUid:record.ownerUid,ownerEmail:record.ownerEmail,
        position:details.position,name:details.name,hospital:details.hospital,selfOnly:details.selfOnly,submittedAt:details.requestedAt,outcome:'submitted',videoUrl});
    await db.runTransaction(async tx=>{
        const current=(await tx.get(ref)).data() as UploadRecord|undefined;
        if(current?.state==='submitted')return;
        if(!current||current.state!=='processing'||current.claim!==record.claim||current.generation!==record.generation||current.simulatorCompletion?.requestedAt!==details.requestedAt)throw new Error('Submission changed');
        // Completion and notification commit atomically after the original idempotent log is saved.
        tx.create(resultMailRef(db,module,id),notification);
        tx.update(ref,{state:'submitted',expiresAt:null,simulatorWorkKey:null,simulatorLogPath:logPath,resultRecipientSelfOnly:details.selfOnly});
    });
    const mail:ResultMailStatus=await getResultMailStatus(db,module,id);
    return {logPath,notification:mail};
}
