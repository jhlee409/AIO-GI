import { createHash } from 'node:crypto';
import type { Firestore, DocumentData } from 'firebase-admin/firestore';
import { EMT_JOB_MAX_ATTEMPTS, EMT_QUEUE_VERSION, isValidEmtJobId } from './emt-queue-policy';
import { CYCLE_STATE_PATH, parseJobTimestampMs, readTrainingCycle, withCycleWriteLease } from './training-cycle';
import { administratorRole, readAdministratorDirectory } from './auth-server';
import { buildResultMessage, RESULT_MAIL_COLLECTION, reviewResultRecipient, type ResultMailRecord } from './simulator-result-mail';
import { readOperationsHealth } from './operations-health';
import {readClientIncidents,CLIENT_INCIDENT_COLLECTION,type ClientIncidentRecord} from './operations-client-incidents.ts';
import {normalizeClientIncident,clientIncidentCodeLabels,clientIncidentStageLabels} from './client-incident-policy.ts';

export type IncidentKind = 'analysis'|'result-mail'|'legacy-analysis'|'browser'|'upload';
export type IncidentAction = 'retry'|'received'|'exclude'|'acknowledge';
export interface Incident {
    kind: IncidentKind; id: string; recipient?: string; version: string;
    title: string; detail: string; state: string; at: number; attempts?: number;
    messageId?: string; occurrences?:number; actions: IncidentAction[];
}
export interface IncidentReview {kind:IncidentKind;title:string;action:IncidentAction;at:number;note:string;state:string}
const DELAY_MS = 5*60_000;
const MAX_DISPATCH_RECOVERIES = 3;
export const LEGACY_ANALYSIS_REVIEWS = 'admin_jobs/operations_legacy_analysis/reviews';
const LEGACY_STALE_MS = 20*60_000;
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const time = (value: unknown) => typeof value==='number'&&Number.isFinite(value)?value:parseJobTimestampMs(value)??0;
const str = (value: unknown) => typeof value==='string'?value:'';
const join = (...values: unknown[]) => values.map(str).filter(Boolean).join(' · ');

/** Only existing, unleased work within its original attempt and time budget can be requeued. */
export function analysisIncident(id: string, row: DocumentData, cycleId: string, now: number): Incident|null {
    if (row.queueVersion!==EMT_QUEUE_VERSION||row.queueMode!=='cloud'||row.queueCycleId!==cycleId) return null;
    const at=time(row.updatedAt)||time(row.createdAt);
    const failed=row.status==='failed';
    if (failed && row.operationsReview?.action==='acknowledge') return null;
    if (!failed && (!['pending','processing'].includes(row.status)||!at||now-at<DELAY_MS)) return null;
    const leased=Number(row.queueLeaseUntil||0)>now;
    const expired=Number(row.queueDeadlineAt||0)<=now||Number(row.queueAttempts||0)>=EMT_JOB_MAX_ATTEMPTS;
    const exhausted=Number(row.queueDispatchRevision||0)>=MAX_DISPATCH_RECOVERIES;
    const retry=!failed&&!leased&&!expired&&!exhausted&&isValidEmtJobId(id);
    return {kind:'analysis',id,at,version:fingerprint([row.status,at,row.queueLeaseUntil,row.queueDeadlineAt,row.queueAttempts,row.queueDispatchRevision,row.operationsReview]),
        title:join(row.version||'EMT',row.name,row.hospital),detail:failed?str(row.error)||'분석 실패':join(row.progressMessage,`${Math.floor((now-at)/60_000)}분 경과`,row.queueDispatchPending?'작업 전송 대기':''),
        state:failed?'분석 실패 · 원본 재제출 필요':leased?'분석 진행 중 · 작업 잠금 유지':expired?'자동 종료·결과 복구 대기':exhausted?'재처리 한도 도달':'분석 지연',
        attempts:Number(row.queueAttempts||0),actions:failed?['acknowledge']:retry?['retry']:[]};
}

/** Preserve the original job; only a separate review can be recorded. */
export function legacyAnalysisIncident(id:string,row:DocumentData,review:DocumentData|undefined,cycleId:string,now:number):Incident|null {
    if(!['pending','processing'].includes(row.status)||row.queueMode==='local'||
        (row.queueVersion===EMT_QUEUE_VERSION&&row.queueCycleId===cycleId))return null;
    const at=time(row.updatedAt)||time(row.createdAt);
    const version=fingerprint([id,row.status,at,row.queueVersion,row.queueCycleId,row.queueLeaseUntil]);
    const reviewed=review?.sourceVersion===version;
    const active=Number(row.queueLeaseUntil||0)>now||!at||now-at<LEGACY_STALE_MS;
    return {kind:'legacy-analysis',id,version,at,title:join(row.version||'EMT',row.name,row.hospital)||id,
        detail:join(row.status==='processing'?'이전 처리 중 기록':'이전 대기 기록',id,reviewed?'검토 이력 별도 보존':''),
        state:reviewed?'검토 완료 · 원본 보존':active?'최근 활동 · 확인 대기':'과거 미종료 분석',
        actions:reviewed||active?[]:['acknowledge']};
}

export function resultMailIncidents(id: string, row: ResultMailRecord, cycleId: string, now: number): Incident[] {
    if (row.mode!=='cloud'||row.cycleId!==cycleId) return [];
    const title=join(row.module,row.name,row.hospital);
    const items: Incident[]=[];
    for (const recipient of row.recipients??[]) {
        const expired=recipient.state==='sending'&&Number(recipient.leaseUntil)<=now;
        const review=recipient.state==='failed'||recipient.state==='uncertain'||expired;
        const delayed=recipient.state==='pending'&&now-Math.max(row.updatedAt,recipient.nextAt)>=DELAY_MS;
        if (!review&&!delayed) continue;
        items.push({kind:'result-mail',id,recipient:recipient.email,version:fingerprint([recipient.state,recipient.attempts,recipient.nextAt,recipient.leaseUntil,recipient.token,recipient.reviewHistory]),
            title,detail:recipient.reason||'메일 발송 진행 확인',state:recipient.state==='failed'?'발송 실패':review?'수신 여부 불확실':'발송 지연',at:row.updatedAt,
            attempts:recipient.attempts,messageId:buildResultMessage(row,recipient.email).messageId,actions:review?['retry','received','exclude']:[]});
    }
    if (row.status==='pending'&&!(row.recipients?.length)&&now-row.createdAt>=DELAY_MS) items.push({kind:'result-mail',id,version:fingerprint([row.updatedAt,row.reason]),title,
        detail:row.reason==='no_authorized_recipient'?'지정된 수신자 없음. 사용자 명단·메일 수신 여부를 확인하세요.':'수신자 조회 또는 발송 대기 중',state:'발송 지연',at:row.createdAt,actions:[]});
    return items;
}

export function clientOperationsIncident(id:string,row:ClientIncidentRecord):Incident|null {
    const report=normalizeClientIncident(row.report);if(!report||row.schemaVersion!==1||!row.owner||typeof row.owner!=='object'||!Number.isFinite(row.lastSeenAt))return null;
    const reviewed=row.review?.action==='acknowledge';
    return {kind:report.kind,id,at:row.lastSeenAt,version:fingerprint([row.lastSeenAt,report,row.review]),
        title:join(report.module!=='unknown'?report.module:'',row.owner.name||row.owner.email,row.owner.hospital,row.owner.position),
        detail:join(clientIncidentCodeLabels[report.code],clientIncidentStageLabels[report.stage],report.route,report.status?`HTTP ${report.status}`:'',report.asset?`${report.asset}:${report.line??0}:${report.column??0}`:''),
        state:reviewed?'검토 완료 · 원본 보존':report.kind==='upload'?(report.stage==='submit'?'제출 등록 확인 실패 · 접수 여부 확인 필요':'서버 작업 등록 전 업로드 실패'):'사용자 브라우저 오류',occurrences:report.count,actions:reviewed?[]:['acknowledge']};
}

export async function listOperationsIncidents(db: Firestore, now=Date.now()) {
    const cycle=await readTrainingCycle(db);
    const [jobs,results,unfinished,health,client]=await Promise.all([
        db.collection('emtJobs').where('queueCycleId','==',cycle.cycleId).get(),
        db.collection(RESULT_MAIL_COLLECTION).where('cycleId','==',cycle.cycleId).get(),
        db.collection('emtJobs').where('status','in',['pending','processing']).get(),
        readOperationsHealth(db,now),
        readClientIncidents(db,now).then(value=>({...value,unavailable:false})).catch(()=>({rows:[],limited:false,unavailable:true})),
    ]);
    const items:Incident[]=[],history:IncidentReview[]=[];
    const addReview=(kind:IncidentKind,title:string,state:string,review:DocumentData|undefined)=>{
        if(review&&typeof review.at==='number')history.push({kind,title,state,action:review.action,at:review.at,note:review.note});
    };
    for (const doc of jobs.docs) {
        const row=doc.data();const incident=analysisIncident(doc.id,row,cycle.cycleId,now);if(incident)items.push(incident);
        addReview('analysis',join(row.version||'EMT',row.name,row.hospital),row.status,row.operationsReview);
    }
    const legacy=unfinished.docs.filter(doc=>legacyAnalysisIncident(doc.id,doc.data(),undefined,cycle.cycleId,now));
    const legacyReviews=await Promise.all(legacy.map(doc=>db.collection(LEGACY_ANALYSIS_REVIEWS).doc(doc.id).get()));
    for(let index=0;index<legacy.length;index++){
        const doc=legacy[index],review=legacyReviews[index].data();
        const incident=legacyAnalysisIncident(doc.id,doc.data(),review,cycle.cycleId,now);
        if(incident){items.push(incident);addReview('legacy-analysis',incident.title,incident.state,review);}
    }
    for (const doc of results.docs) {
        const row=doc.data() as ResultMailRecord;items.push(...resultMailIncidents(doc.id,row,cycle.cycleId,now));
        for(const recipient of row.recipients??[])addReview('result-mail',join(row.module,row.name,recipient.email),recipient.state,recipient.reviewHistory?.at(-1));
    }
    for(const row of client.rows){const incident=clientOperationsIncident(row.id,row.data);if(incident){items.push(incident);addReview(incident.kind,incident.title,incident.state,row.data.review);}}
    return {cycleId:cycle.cycleId,phase:cycle.phase,health,clientWindowDays:30,clientLimited:client.limited,clientUnavailable:client.unavailable,items:items.sort((a,b)=>a.at-b.at),history:history.sort((a,b)=>b.at-a.at).slice(0,100)};
}

export interface IncidentDecision { kind:IncidentKind; id:string; recipient?:string; version:string; action:IncidentAction; note:string; cycleId:string }
export function validDecision(value: unknown):value is IncidentDecision {
    if(!value||typeof value!=='object')return false;
    const v=value as IncidentDecision;
    return ['analysis','result-mail','legacy-analysis','browser','upload'].includes(v.kind)&&(!['browser','upload'].includes(v.kind)||v.action==='acknowledge')&&['retry','received','exclude','acknowledge'].includes(v.action)&&
        typeof v.id==='string'&&/^[a-zA-Z0-9_:-]{1,160}$/.test(v.id)&&typeof v.version==='string'&&/^[a-f0-9]{64}$/.test(v.version)&&
        typeof v.cycleId==='string'&&v.cycleId.length<=160&&typeof v.note==='string'&&v.note.trim().length>=2&&v.note.length<=500&&
        (v.recipient===undefined||(typeof v.recipient==='string'&&v.recipient.length<=320));
}

/** Revalidate the current cycle, administrator and exact incident state in the write transaction. */
export async function resolveOperationsIncident(db: Firestore, decision:IncidentDecision, actor:{uid:string;email:string}, clock=Date.now) {
    return withCycleWriteLease(db,()=>db.runTransaction(async tx=>{
        const cycle=(await tx.get(db.doc(CYCLE_STATE_PATH))).data();
        const admins=await readAdministratorDirectory(db,tx);
        if((cycle?.phase??'active')!=='active'||(cycle?.cycleId??'initial')!==decision.cycleId||!administratorRole(admins,actor.email))return false;
        const now=clock();
        const matches=(incident:Incident|null|undefined)=>Boolean(incident&&incident.version===decision.version&&incident.actions.includes(decision.action));
        const audit={action:decision.action,actorUid:actor.uid,at:now,note:decision.note.trim()};
        if(decision.kind==='browser'||decision.kind==='upload'){
            if(decision.action!=='acknowledge')return false;
            const ref=db.collection(CLIENT_INCIDENT_COLLECTION).doc(decision.id),data=(await tx.get(ref)).data() as ClientIncidentRecord|undefined;
            if(!data||data.report.kind!==decision.kind||!matches(clientOperationsIncident(decision.id,data)))return false;
            tx.update(ref,{review:audit});return true;
        }
        if(decision.kind==='legacy-analysis'){
            if(decision.action!=='acknowledge')return false;
            const ref=db.collection('emtJobs').doc(decision.id),reviewRef=db.collection(LEGACY_ANALYSIS_REVIEWS).doc(decision.id);
            const data=(await tx.get(ref)).data(),review=(await tx.get(reviewRef)).data();
            if(!data||!matches(legacyAnalysisIncident(decision.id,data,review,decision.cycleId,now)))return false;
            tx.set(reviewRef,{...audit,sourceVersion:decision.version,sourceStatus:data.status,reviewCycleId:decision.cycleId,
                ...(review?{previous:[...(review.previous??[]),{action:review.action,at:review.at,actorUid:review.actorUid,note:review.note,sourceVersion:review.sourceVersion}]}:{})});
            return true;
        }
        if(decision.kind==='analysis'){
            const ref=db.collection('emtJobs').doc(decision.id),data=(await tx.get(ref)).data();
            if(!data||!matches(analysisIncident(decision.id,data,decision.cycleId,now)))return false;
            const review={operationsReview:audit,operationsReviewHistory:[...(data.operationsReviewHistory??[]),audit]};
            if(decision.action==='acknowledge')tx.update(ref,review);
            else tx.update(ref,{queueDispatchPending:true,queueDispatchAttemptAt:0,queueDispatchRevision:Number(data.queueDispatchRevision||0)+1,...review,updatedAt:new Date(now).toISOString()});
            return true;
        }
        if(decision.kind==='result-mail'){
            const ref=db.collection(RESULT_MAIL_COLLECTION).doc(decision.id),data=(await tx.get(ref)).data() as ResultMailRecord|undefined;
            if(!data||!decision.recipient||decision.action==='acknowledge'||!matches(resultMailIncidents(decision.id,data,decision.cycleId,now).find(item=>item.recipient===decision.recipient)))return false;
            const fields=reviewResultRecipient(data,decision.recipient,decision.action,actor.uid,decision.note.trim(),now);
            if(!fields)return false;tx.update(ref,fields);return true;
        }
        return false;
    }));
}
