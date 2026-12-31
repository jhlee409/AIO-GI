import type {Firestore} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {normalizeClientIncident,type ClientIncidentReport} from './client-incident-policy.ts';
export const CLIENT_INCIDENT_COLLECTION='admin_jobs/operations_client/incidents';
export const CLIENT_INCIDENT_LIMITS='admin_jobs/operations_client/limits';
export const CLIENT_INCIDENT_WINDOW_MS=30*86400000;
export interface ClientIncidentRecord {
    schemaVersion:1;report:ClientIncidentReport;owner:{uid:string;email:string;name:string;hospital:string;position:string};
    firstSeenAt:number;lastSeenAt:number;review?:{action:string;actorUid:string;at:number;note:string};
}
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export async function saveClientIncident(db:Firestore,report:ClientIncidentReport,owner:ClientIncidentRecord['owner'],now=Date.now()) {
    const normalized=normalizeClientIncident(report);if(!normalized)throw Error('Invalid client incident');
    const ref=db.collection(CLIENT_INCIDENT_COLLECTION).doc(hash(owner.uid+'\n'+normalized.id));
    const limit=db.collection(CLIENT_INCIDENT_LIMITS).doc(hash(owner.uid));
    return db.runTransaction(async tx=>{
        const [prior,quota]=await Promise.all([tx.get(ref),tx.get(limit)]);
        // The same queued report can be retried after a lost acknowledgement without duplication.
        if(prior.exists)return 'duplicate' as const;
        const saved=quota.data()??{};
        const minute=Math.floor(now/60000),day=Math.floor(now/86400000);
        const minuteCount=saved.minute===minute?Number(saved.minuteCount||0):0,dayCount=saved.day===day?Number(saved.dayCount||0):0;
        if(minuteCount>=12||dayCount>=120)return 'limited' as const;
        tx.set(limit,{minute,day,minuteCount:minuteCount+1,dayCount:dayCount+1});
        tx.set(ref,{schemaVersion:1,report:normalized,owner:{uid:owner.uid,email:owner.email,name:owner.name,hospital:owner.hospital,position:owner.position},firstSeenAt:now,lastSeenAt:now} satisfies ClientIncidentRecord);
        return 'accepted' as const;
    });
}
export async function readClientIncidents(db:Firestore,now=Date.now()) {
    const rows=await db.collection(CLIENT_INCIDENT_COLLECTION).where('lastSeenAt','>=',now-CLIENT_INCIDENT_WINDOW_MS).orderBy('lastSeenAt','desc').limit(201).get();
    return {rows:rows.docs.slice(0,200).map(doc=>({id:doc.id,data:doc.data() as ClientIncidentRecord})),limited:rows.docs.length>200};
}
