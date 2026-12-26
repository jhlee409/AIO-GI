import type { Firestore } from 'firebase-admin/firestore';
import type { Bucket } from '@google-cloud/storage';
import nodemailer from 'nodemailer';
import { asPlainTextHtml } from '@/lib/email-content';
import { findSimulatorResultRecipients } from '@/lib/instructor-utils';
import { getEmtQueueMode } from '@/lib/emt-cloud-tasks';
import { readTrainingCycle, withCycleWriteLease, TrainingCyclePaused } from '@/lib/training-cycle';
import { UPLOAD_COLLECTION } from '@/lib/private-upload-policy';
import { finalizeSimulatorSubmission, noteSimulatorCompletionFailure } from '@/lib/simulator-submission';
import { processResultMail, RESULT_MAIL_COLLECTION, resultWorkKey, type SendResultMessage, type ResolveResultRecipients } from '@/lib/simulator-result-mail';
import type { HealthSample } from '@/lib/operations-health';

function createResultMailer(): {send:SendResultMessage;close:()=>void} {
    const user=process.env.GMAIL_USER,pass=process.env.GMAIL_APP_PASSWORD;
    if(!user||!pass)throw new Error('Result mail configuration unavailable');
    // Use one connection per send. The SMTP pool may requeue a message after disconnect.
    const transport=nodemailer.createTransport({service:'gmail',auth:{user,pass},
        connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000});
    return {async send(message){
        const result=await transport.sendMail({from:user,to:message.to,subject:message.subject,text:message.text,html:asPlainTextHtml(message.text),messageId:message.messageId});
        if(!result.accepted?.length||result.rejected?.length)throw new Error('SMTP acceptance uncertain');
    },close:()=>transport.close()};
}

const resolveRecipients:ResolveResultRecipients=async record=>(await findSimulatorResultRecipients(record.ownerEmail,{name:record.name,hospital:record.hospital},record.selfOnly,true)).map(r=>r.email);

/** Called by the existing 2-minute OIDC-only reconciler. Local development never sends real mail. */
export async function reconcileSimulatorResultMail(db: Firestore,bucket: Bucket):Promise<HealthSample> {
    if(getEmtQueueMode()!=='cloud')return {outcome:'paused'};
    const cycle=await readTrainingCycle(db);
    if(cycle.phase!=='active')return {outcome:'paused'};
    const key=resultWorkKey(cycle.cycleId,'cloud');
    const claims=await db.collection(UPLOAD_COLLECTION).where('simulatorWorkKey','==',key).get();
    const ready=claims.docs.filter(doc=>Number(doc.get('simulatorNextAt')||0)<=Date.now()).sort((a,b)=>Number(a.get('simulatorNextAt')||0)-Number(b.get('simulatorNextAt')||0));
    let errors=0;
    for(const doc of ready.slice(0,10)) {
        try{await withCycleWriteLease(db,async()=>{
            if((await readTrainingCycle(db)).cycleId!==cycle.cycleId)return;
            try{await finalizeSimulatorSubmission(db,bucket,doc.id);}catch(error){errors++;await noteSimulatorCompletionFailure(db,doc.id,error);console.warn('[result-mail] Submission finalization pending');}
        });}
        catch(error){if(error instanceof TrainingCyclePaused)return {outcome:'paused'};errors++;console.warn('[result-mail] Submission finalization pending');}
    }
    const snapshot=await db.collection(RESULT_MAIL_COLLECTION).where('workKey','==',key).get();
    const due=snapshot.docs.filter(doc=>Number(doc.get('nextAt'))<=Date.now()).sort((a,b)=>Number(a.get('nextAt'))-Number(b.get('nextAt')));
    const delayed=due.filter(doc=>Number(doc.get('nextAt'))<Date.now()-5*60_000).length+
        ready.filter(doc=>Number(doc.get('simulatorNextAt')||0)<Date.now()-5*60_000).length;
    const reviewIds=new Set<string>();
    for(const doc of snapshot.docs){
        const recipients=doc.get('recipients') as {state?:string}[]|null|undefined;
        if((Array.isArray(recipients)&&recipients.some(recipient=>recipient.state==='failed'||recipient.state==='uncertain'))||
            (doc.get('reason')==='no_authorized_recipient'&&Number(doc.get('createdAt')||0)<=Date.now()-5*60_000))reviewIds.add(doc.id);
    }
    const sample=():HealthSample=>({outcome:errors>0?'failure':'success',counts:{pending:snapshot.docs.length,submissionPending:claims.docs.length,due:due.length,delayed,errors,reviewRequired:reviewIds.size}});
    if(!due.length)return sample();
    const mailer=createResultMailer();
    const deadline=Date.now()+120_000;
    try{
        for(const doc of due.slice(0,10)){
            if(Date.now()>=deadline)break;
            try{await withCycleWriteLease(db,async()=>{
                if((await readTrainingCycle(db)).cycleId!==cycle.cycleId)return;
                await processResultMail(db,doc.id,key,resolveRecipients,mailer.send,Date.now,2);
            });}catch(error){if(error instanceof TrainingCyclePaused)return {outcome:'paused'};errors++;console.warn('[result-mail] Delivery reconciliation interrupted');}
        }
    }finally{mailer.close();}
    return sample();
}
