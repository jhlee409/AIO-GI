import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { emitOperationsEvent } from './operations-health.ts';

export const RESULT_MAIL_COLLECTION = 'admin_jobs/simulator_result_mail/outbox';
export type ResultModule = 'EMT' | 'EMT-L' | 'MT' | 'SHT' | 'LHT';
export type ResultFamily = Exclude<ResultModule, 'EMT-L'>;
export type ResultMode = 'cloud' | 'local';
export type ResultMailState = 'queued' | 'sent' | 'needs_review' | 'local' | 'not_planned';
export interface ResultMailStatus { state: ResultMailState; sentCount: number; pendingCount: number; reviewCount: number; reason?: string }
export interface ResultFacts {
    submissionId: string; module: ResultModule; cycleId: string; mode: ResultMode;
    ownerUid: string; ownerEmail: string; position: string; name: string; hospital: string;
    selfOnly: boolean; submittedAt: string; outcome: 'submitted' | 'passed' | 'failed' | 'error';
    reportUrl?: string; videoUrl?: string; resultMessage?: string; analysisScore?: number; imageCount?: number;
}
type RecipientState = 'pending' | 'sending' | 'sent' | 'uncertain' | 'failed' | 'skipped';
export interface RecipientDelivery {
    email: string; state: RecipientState; attempts: number; nextAt: number;
    token?: string | null; leaseUntil?: number; reason?: string;
    reviewHistory?: Array<{ action: string; actorUid: string; at: number; note: string; previousState: RecipientState; attempts: number }>;
}
export interface ResultMailRecord extends ResultFacts {
    schemaVersion: 1; status: 'pending' | 'complete' | 'attention' | 'local'; workKey: string | null;
    nextAt: number; recipients: RecipientDelivery[] | null; reason: string; createdAt: number; updatedAt: number;
    manualRecovery?: boolean;
}
export type ResolveResultRecipients = (record: ResultMailRecord) => Promise<string[]>;
export interface ResultMessage { to: string; subject: string; text: string; messageId: string }
export type SendResultMessage = (message: ResultMessage) => Promise<void>;
const SMTP_LEASE_MS = 5 * 60_000;
const MAX_ATTEMPTS = 8;
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const address = (email: string) => email.trim().toLowerCase();
const validEmail = (email: string) => /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9.-]+\.[a-zA-Z0-9-]+$/.test(email);
export const resultFamily = (module: ResultModule): ResultFamily => module === 'EMT-L' ? 'EMT' : module;
export const resultMailId = (module: ResultModule, submissionId: string) => hash(resultFamily(module) + ':' + submissionId);
export const resultWorkKey = (cycleId: string, mode: ResultMode) => mode + ':' + cycleId;
export const resultMailRef = (db: Firestore, module: ResultModule, id: string) => db.collection(RESULT_MAIL_COLLECTION).doc(resultMailId(module, id));

export function newResultMail(facts: ResultFacts, now = Date.now()): ResultMailRecord {
    return { ...facts, ownerEmail: address(facts.ownerEmail), schemaVersion: 1,
        status: facts.mode === 'cloud' ? 'pending' : 'local', workKey: facts.mode === 'cloud' ? resultWorkKey(facts.cycleId, facts.mode) : null,
        nextAt: now, recipients: null, reason: '', createdAt: now, updatedAt: now };
}

export function mailStatus(record?: ResultMailRecord): ResultMailStatus {
    if (!record) return { state: 'not_planned', sentCount: 0, pendingCount: 0, reviewCount: 0 };
    const recipients = record.recipients ?? [];
    const sentCount = recipients.filter(r => r.state === 'sent').length;
    const pendingCount = recipients.filter(r => r.state === 'pending' || r.state === 'sending').length;
    const reviewCount = recipients.filter(r => r.state === 'uncertain' || r.state === 'failed').length;
    return { state: record.status === 'local' ? 'local' : record.status === 'complete' ? (sentCount ? 'sent' : 'not_planned') : record.status === 'attention' || reviewCount > 0 ? 'needs_review' : 'queued',
        sentCount, pendingCount, reviewCount, ...(record.reason ? {reason: record.reason} : {}) };
}

export async function getResultMailStatus(db: Firestore, module: ResultModule, submissionId: string) {
    return mailStatus((await resultMailRef(db, module, submissionId).get()).data() as ResultMailRecord | undefined);
}

function safeLink(value: string | undefined, expectedPath: string) {
    try {
        const url = new URL(value || '');
        return url.origin === 'https://amcgi-bulletin.web.app' && url.pathname === expectedPath ? url.href : '';
    } catch { return ''; }
}

export function buildResultMessage(record: ResultMailRecord, to: string): ResultMessage {
    const course = record.module, isEmt = resultFamily(course) === 'EMT';
    const name = record.name.replace(/[\r\n]+/g, ' ').slice(0, 120);
    const title = isEmt ? `EGD Method Training (${course})` : course === 'MT' ? 'Memory Training (MT)' : course === 'SHT' ? 'Speech-Hearing Training (SHT)' : 'Left Hand Trainer (LHT)';
    const outcome = record.outcome === 'passed' ? '합격' : record.outcome === 'failed' ? '불합격' : record.outcome === 'error' ? '분석 오류' : '제출 완료';
    const subject = `[${course}] ${name}님의 ${isEmt ? '수행 동영상 및 이미지 분석 결과' : course === 'MT' ? '암기 동영상 제출' : '수행 동영상 제출'}`;
    const time = new Date(record.submittedAt);
    const lines = ['안녕하세요,', '', `${record.position} ${name}님의 ${title} ${isEmt ? '분석 결과입니다.' : '동영상 제출을 확인했습니다.'}`, '', '제출 정보:',
        `- 발신자: ${record.position} ${name} (${record.ownerEmail})`, `- 병원: ${record.hospital}`, `- 제출 일시: ${Number.isFinite(time.getTime()) ? time.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : record.submittedAt}`, `- 결과: ${outcome}`];
    if (Number.isFinite(record.analysisScore)) lines.push(`- 판단 점수: ${record.analysisScore}`);
    if (Number.isFinite(record.imageCount)) lines.push(`- 이미지 개수: ${record.imageCount}`);
    if (record.resultMessage) lines.push(`- 분석 안내: ${record.resultMessage.slice(0, 1500)}`);
    const link = isEmt ? safeLink(record.reportUrl, '/emt-report') : safeLink(record.videoUrl, '/submitted-video');
    if (link) lines.push('', isEmt ? '평가서 다운로드 링크:' : '동영상 링크:', link, '', '로그인 후 위 링크에서 자료를 확인할 수 있습니다.');
    lines.push('', '감사합니다.');
    return {to,subject:subject.slice(0,200),text:lines.join('\n'),messageId:`<aio-result-${hash(resultMailId(course,record.submissionId)+':'+to)}@amcgi-bulletin.web.app>`};
}

/** SMTP can accept a message before a connection drops. Only definite non-acceptance can retry. */
export function classifyResultMailError(error: unknown): 'retry' | 'failed' | 'uncertain' {
    const e = error as {code?: unknown; responseCode?: unknown; command?: unknown};
    const code = String(e?.code || '').toUpperCase(), command = String(e?.command || '').toUpperCase();
    const status = Number(e?.responseCode || 0);
    if (['EAUTH','ENOTFOUND','EDNS','ECONNREFUSED'].includes(code)) return 'retry';
    if (status >= 400 && status < 500) return 'retry';
    if (status >= 500 && status < 600) return 'failed';
    if (['ECONNECTION','ETIMEDOUT','ESOCKET'].includes(code) && ['CONN','CONNECT','GREETING'].includes(command)) return 'retry';
    return 'uncertain';
}

function nextFields(recipients: RecipientDelivery[], now: number) {
    const waiting = recipients.filter(r=>r.state==='pending'||r.state==='sending');
    const review = recipients.some(r=>r.state==='failed'||r.state==='uncertain');
    const manuallyClosed = recipients.length > 0 && recipients.every(r=>r.state==='sent'||(r.state==='skipped'&&r.reason==='admin_excluded'));
    const state = waiting.length ? 'pending' : review || (!manuallyClosed && !recipients.some(r=>r.state==='sent')) ? 'attention' : 'complete';
    const nextAt = waiting.length ? Math.min(...waiting.map(r=>r.state==='sending' ? r.leaseUntil || now : r.nextAt)) : now;
    return {status:state, nextAt, reason: review?'delivery_needs_review':state==='attention'?'no_authorized_recipient':'',updatedAt:now};
}

export async function processResultMail(db: Firestore, id: string, workKey: string,
    resolveRecipients: ResolveResultRecipients, send: SendResultMessage, clock = Date.now, maxSends = 4) {
    const ref = db.collection(RESULT_MAIL_COLLECTION).doc(id);
    for (let attempt=0; attempt<maxSends; attempt++) {
        const record = (await ref.get()).data() as ResultMailRecord | undefined;
        const now = clock();
        if (!record || record.status!=='pending' || record.workKey!==workKey || record.nextAt>now) return;
        if(record.recipients?.some(recipient=>recipient.state==='sending'&&Number(recipient.leaseUntil)<=now))
            emitOperationsEvent('result-mail','attention','uncertain');
        let allowed: string[];
        try {
            const raw = record.selfOnly ? [record.ownerEmail] : await resolveRecipients(record);
            allowed = [...new Set(raw.map(address).filter(validEmail))];
        } catch {
            // Even a failed directory lookup must surface an expired in-flight SMTP claim.
            await db.runTransaction(async tx=>{
                const current=(await tx.get(ref)).data() as ResultMailRecord|undefined;
                if(current?.status==='pending'&&current.workKey===workKey){
                    const recipients=(current.recipients??[]).map(r=>r.state==='sending'&&Number(r.leaseUntil)<=now?{...r,state:'uncertain' as const,token:null,reason:'acceptance_unknown'}:r);
                    if(recipients.length){const fields=nextFields(recipients,now);tx.update(ref,{recipients,...fields,workKey:fields.status==='pending'?workKey:null,...(fields.status==='pending'?{nextAt:Math.max(fields.nextAt,now+60_000),reason:'recipient_lookup_retry'}:{})});}
                    else tx.update(ref,{nextAt:now+60_000,reason:'recipient_lookup_retry',updatedAt:now});
                }
            });
            return;
        }
        const claim = await db.runTransaction(async tx => {
            const current = (await tx.get(ref)).data() as ResultMailRecord | undefined;
            if (!current || current.status!=='pending' || current.workKey!==workKey || current.nextAt>now) return null;
            const authorized = current.selfOnly ? allowed.filter(email=>email===current.ownerEmail) : allowed;
            let recipients: RecipientDelivery[] = [...(current.recipients ?? [])];
            // An expired send claim might have reached SMTP. Never repeat it automatically.
            recipients = recipients.map(r=>r.state==='sending'&&Number(r.leaseUntil)<=now ? {...r,state:'uncertain',token:null,reason:'acceptance_unknown'} : r);
            if (!authorized.length) {
                if (recipients.some(r=>r.state==='sending')) {tx.update(ref,{recipients,...nextFields(recipients,now)});return null;}
                if (recipients.some(r=>r.state==='uncertain'||r.state==='failed')) {
                    const states=recipients.map(r=>r.state==='pending'?{...r,state:'skipped' as const,reason:'recipient_removed'}:r);
                    tx.update(ref,{recipients:states,...nextFields(states,now),workKey:null});return null;
                }
                tx.update(ref,{recipients:recipients.length?recipients:null,nextAt:now+15*60_000,reason:'no_authorized_recipient',updatedAt:now});return null;
            }
            // Recheck directory authorization before every attempt, including after a delayed retry.
            recipients = recipients.map(r=>r.state==='pending'&&!authorized.includes(r.email)?{...r,state:'skipped',reason:'recipient_removed'}:r);
            if (!current.manualRecovery) for (const email of authorized) if (!recipients.some(r=>r.email===email)) recipients.push({email,state:'pending',attempts:0,nextAt:now});
            const selected=recipients.find(r=>r.state==='pending'&&r.nextAt<=now&&authorized.includes(r.email));
            if(!selected){const fields=nextFields(recipients,now);tx.update(ref,{recipients,...fields,workKey:fields.status==='pending'?workKey:null});return null;}
            const token=randomUUID();
            const updated: RecipientDelivery={...selected,state:'sending',attempts:selected.attempts+1,token,leaseUntil:now+SMTP_LEASE_MS,reason:''};
            recipients=recipients.map(r=>r.email===selected.email?updated:r);
            tx.update(ref,{recipients,...nextFields(recipients,now),workKey});
            return {record:current,email:selected.email,token,attempts:updated.attempts};
        });
        if (!claim) return;
        let outcome: 'sent'|'retry'|'failed'|'uncertain' = 'sent';
        try { await send(buildResultMessage(claim.record, claim.email)); }
        catch (error) { outcome=classifyResultMailError(error); }
        const finished=clock();
        const savedState=await db.runTransaction(async tx=>{
            const current=(await tx.get(ref)).data() as ResultMailRecord|undefined;
            if(!current||current.workKey!==workKey||!current.recipients)return;
            const target=current.recipients.find(r=>r.email===claim.email&&r.state==='sending'&&r.token===claim.token);
            if(!target)return;
            const nextState:RecipientState=outcome==='retry'?(target.attempts<MAX_ATTEMPTS?'pending':'failed'):outcome;
            const delay=Math.min(60*60_000,60_000*2**Math.min(6,target.attempts-1));
            const recipients=current.recipients.map(r=>r.email===claim.email?{...r,state:nextState,token:null,leaseUntil:0,nextAt:finished+delay,reason:outcome==='uncertain'?'acceptance_unknown':nextState==='failed'?'smtp_failed':nextState==='pending'?'smtp_retry':''}:r);
            const fields=nextFields(recipients,finished);
            tx.update(ref,{recipients,...fields,workKey:fields.status==='pending'?workKey:null});
            return nextState;
        });
        if(savedState==='uncertain'||savedState==='failed')emitOperationsEvent('result-mail','attention',savedState);
    }
}

/** A human must explicitly confirm an uncertain outcome before a retry is enabled. */
export function reviewResultRecipient(record: ResultMailRecord, email: string, action: 'retry'|'received'|'exclude', actorUid: string, note: string, now: number) {
    const target = record.recipients?.find(r=>r.email===email);
    if (!target || (target.state!=='failed' && target.state!=='uncertain' && !(target.state==='sending' && Number(target.leaseUntil)<=now))) return null;
    if (record.selfOnly && email!==record.ownerEmail) return null;
    const history = [...(target.reviewHistory??[]), {action,actorUid,at:now,note,previousState:target.state,attempts:target.attempts}];
    const updated: RecipientDelivery = {...target,reviewHistory:history,token:null,leaseUntil:0,nextAt:now,
        state:action==='retry'?'pending':action==='received'?'sent':'skipped',
        attempts:action==='retry'?0:target.attempts,reason:action==='retry'?'admin_retry':action==='received'?'admin_received':'admin_excluded'};
    const recipients = record.recipients!.map(r=>r.email===email?updated:r);
    const fields = nextFields(recipients,now);
    return {...fields,recipients,manualRecovery:true,workKey:fields.status==='pending'?resultWorkKey(record.cycleId,record.mode):null};
}
