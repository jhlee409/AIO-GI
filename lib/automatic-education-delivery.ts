import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import nodemailer from 'nodemailer';
import { asPlainTextHtml } from './email-content';
import { CYCLE_STATE_PATH } from './training-cycle';
import { administratorRole, readAdministratorDirectory } from './auth-server';
import { AUTOMATIC_SCOPES, type AutomaticScope, type DeliveryPreview, type PreviewMail, type PreviewMode } from './automatic-education';
import { emitOperationsEvent } from './operations-health';

const SETTINGS_PATH = 'admin_jobs/automatic_education';
export const AUTOMATIC_DELIVERY_COLLECTION = `${SETTINGS_PATH}/deliveries`;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export interface AutomaticSettings {
    enabled: boolean;
    revision: string;
}
const initialSettings: AutomaticSettings = { enabled: false, revision: 'initial' };
function settingsFrom(data: FirebaseFirestore.DocumentData | undefined): AutomaticSettings {
    return data?.enabled === true && typeof data.revision === 'string'
        ? { enabled: true, revision: data.revision }
        : { enabled: false, revision: typeof data?.revision === 'string' ? data.revision : initialSettings.revision };
}

export type AutomaticSettingsByScope = Record<AutomaticScope, AutomaticSettings>;

function settingsByScope(data: FirebaseFirestore.DocumentData | undefined): AutomaticSettingsByScope {
    const legacy = settingsFrom(data);
    return Object.fromEntries(AUTOMATIC_SCOPES.map(scope => [
        scope, data?.scopes && Object.hasOwn(data.scopes, scope) ? settingsFrom(data.scopes[scope]) :
            (scope === 'AMC' || scope === 'all-centers' ? legacy : initialSettings),
    ])) as AutomaticSettingsByScope;
}

export async function readAutomaticSettingsByScope(db: Firestore) {
    return settingsByScope((await db.doc(SETTINGS_PATH).get()).data());
}
export async function readAutomaticSettings(db: Firestore, scope: AutomaticScope = 'AMC') {
    return (await readAutomaticSettingsByScope(db))[scope];
}

export async function setAutomaticEnabled(db: Firestore, enabled: boolean, actorUid: string, scope: AutomaticScope | 'all' = 'AMC') {
    const ref = db.doc(SETTINGS_PATH);
    return db.runTransaction(async transaction => {
        const current = settingsByScope((await transaction.get(ref)).data());
        const scopes = scope === 'all' ? AUTOMATIC_SCOPES : [scope];
        for (const key of scopes) {
            if (current[key].enabled !== enabled) current[key] = { enabled, revision: randomUUID() };
        }
        transaction.set(ref, { ...current.AMC, scopes: current, updatedAt: new Date(), updatedBy: actorUid });
        return current;
    });
}

export function koreanDate(now = new Date()) {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export interface DeliveryContext {
    cycleId: string; year: string; scheduleRevision: string; mode: PreviewMode; periodId: string; scope?: AutomaticScope;
}

// A module's recipient/date/event identity is independent of checkbox selection and report values.
function deliveryKeys(context: DeliveryContext, mail: PreviewMail) {
    const base = [context.cycleId, context.year, context.mode, mail.plannedDate, mail.to.trim().toLowerCase()];
    // Preserve the original AMC/administrator claim keys when migrating from the pilot.
    if (context.scope && context.scope !== 'AMC' && context.scope !== 'all-centers') base.push(context.scope);
    if (mail.audience === 'administrator') return [hash([...base, 'all-centers'])];
    const moduleColumn = mail.audience === 'learner' ? 0 : 2;
    return mail.rows.map(row => hash([...base, row[moduleColumn].trim().toLowerCase(),
        // A center can schedule the same module for R3 and F1 on the same date.
        ...(mail.audience === 'educator' && context.scope && context.scope !== 'AMC' ? [row[1].trim().toUpperCase()] : []),
    ]));
}

const deliveryRef = (db: Firestore, key: string) => db.doc(`${SETTINGS_PATH}/deliveries/${key}`);

// Read recorded attempts once for the entire dashboard, including uncertain and declined items.
export async function readCycleDeliveryRecords(db: Firestore, cycleId: string): Promise<Map<string, unknown>> {
    const snapshot = await db.collection(`${SETTINGS_PATH}/deliveries`).where('cycleId', '==', cycleId).get();
    return new Map(snapshot.docs.map(doc => [doc.id, doc.get('status')]));
}

export function pendingDeliveryMails(context: DeliveryContext, mails: PreviewMail[], recorded: ReadonlyMap<string, unknown>, date: string) {
    return mails.filter(mail => mail.plannedDate <= date).flatMap(mail => {
        const mailKeys = deliveryKeys(context, mail);
        const alreadyClaimed = (key: string) => recorded.has(key) && recorded.get(key) !== 'retry_ready';
        const rows = mail.audience === 'administrator' ? (alreadyClaimed(mailKeys[0]) ? [] : mail.rows)
            : mail.rows.filter((_, index) => !alreadyClaimed(mailKeys[index]));
        if (!rows.length) return [];
        const late = mail.plannedDate < date;
        const intro = late ? mail.intro.replace('오늘 시작하는', '시작 예정이었던').replace('오늘 종료되는', '마감 예정일이 지난') : mail.intro;
        const note = mail.note.replace(' · 현재 조회한 학습 기록 기준 미리보기', late ? ` · 발송일 ${date} (예정일 이후 현재 기록 기준)` : '');
        return [{ ...mail, rows, intro, note }];
    });
}

// The alert displays groups and counts, so bind a bulk decline to the exact
// recipient/module claim keys. Ordinary send approval still binds the full text.
export function bulkDeclineDigest(context: DeliveryContext, settingsRevision: string, date: string, mails: PreviewMail[]) {
    const keys = [...new Set(mails.flatMap(mail => deliveryKeys(context, mail)))].sort();
    return hash([context, settingsRevision, date, keys]);
}

export async function prepareDelivery(db: Firestore, context: DeliveryContext, mails: PreviewMail[], date = koreanDate()): Promise<DeliveryPreview> {
    const settings = await readAutomaticSettings(db, context.scope ?? (context.mode === 'summary' ? 'all-centers' : 'AMC'));
    const keys = [...new Set(mails.filter(mail => mail.plannedDate <= date).flatMap(mail => deliveryKeys(context, mail)))];
    const existing = keys.length ? await db.getAll(...keys.map(key => deliveryRef(db, key))) : [];
    const recorded = new Map(existing.filter(doc => doc.exists).map(doc => [doc.id, doc.get('status')]));
    const uncertainCount = [...recorded.values()].filter(status => !['sent','declined','retry_ready'].includes(String(status))).length;
    const pending = pendingDeliveryMails(context, mails, recorded, date);
    const retryVersions = Object.fromEntries(existing.filter(doc=>doc.get('status')==='retry_ready').map(doc=>[doc.id,String(doc.get('retryRevision')||'')]));
    const retryState=Object.entries(retryVersions).sort(([a],[b])=>a.localeCompare(b));
    return { enabled: settings.enabled, settingsRevision: settings.revision, date, mails: pending, recordedCount: recorded.size, uncertainCount,
        retryVersions, approvalDigest: settings.enabled && pending.length ? hash([context, settings.revision, date, pending,...(retryState.length?[retryState]:[])]) : '' };
}

type SendMail = (mail: PreviewMail, attemptId?: string) => Promise<void>;

interface ApprovedDeliveryGroup {
    context: DeliveryContext;
    settingsRevision: string;
    mails: PreviewMail[];
}

function claimData(context: DeliveryContext, plannedDate: string, uid: string, status: 'sending' | 'declined', mail?: PreviewMail, attemptId?: string) {
    return { status, cycleId: context.cycleId, year: context.year, mode: context.mode, scope: context.scope ?? 'AMC',
        plannedDate, approvedBy: uid, attemptedAt: new Date(), ...(mail && attemptId ? {attemptId, recipient:mail.to.trim().toLowerCase(),
            audience:mail.audience, subject:mail.subject, failureKind:null, finishedAt:null} : {}) };
}

async function canClaimDelivery(db: Firestore, transaction: FirebaseFirestore.Transaction,
    groups: Pick<ApprovedDeliveryGroup, 'context' | 'settingsRevision'>[], actorEmail: string) {
    const settings = settingsByScope((await transaction.get(db.doc(SETTINGS_PATH))).data());
    const cycle = (await transaction.get(db.doc(CYCLE_STATE_PATH))).data();
    const admins = await readAdministratorDirectory(db, transaction);
    return (cycle?.phase ?? 'active') === 'active' && Boolean(administratorRole(admins, actorEmail)) &&
        groups.every(({ context, settingsRevision }) => {
            const current = settings[context.scope ?? (context.mode === 'summary' ? 'all-centers' : 'AMC')];
            return current.enabled && current.revision === settingsRevision && (cycle?.cycleId ?? 'initial') === context.cycleId;
        });
}

// An explicit decline uses the same transactional claim keys as delivery.
async function claimDelivery(db: Firestore, context: DeliveryContext, settingsRevision: string, actor: { uid: string; email: string },
    refs: FirebaseFirestore.DocumentReference[], mail: PreviewMail, status: 'sending' | 'declined', retryVersions: Record<string,string> = {}) {
    return db.runTransaction(async transaction => {
        if (!await canClaimDelivery(db, transaction, [{ context, settingsRevision }], actor.email)) return false;
        const snapshots = await transaction.getAll(...refs);
        if (snapshots.some(doc => doc.exists ? doc.get('status')!=='retry_ready'||!retryVersions[doc.id]||doc.get('retryRevision')!==retryVersions[doc.id] : Boolean(retryVersions[doc.id]))) return false;
        const attemptId = randomUUID();
        for (let index=0;index<refs.length;index++) {
            const fields = claimData(context, mail.plannedDate, actor.uid, status, mail, attemptId);
            if (snapshots[index].exists) transaction.set(refs[index], {...snapshots[index].data(),...fields});
            else transaction.create(refs[index], fields);
        }
        return attemptId;
    });
}

export async function declineApprovedMails(db: Firestore, context: DeliveryContext, settingsRevision: string, actor: { uid: string; email: string },
    delivery: DeliveryPreview) {
    let declined = 0, skipped = 0;
    for (const mail of delivery.mails) {
        const refs = [...new Set(deliveryKeys(context, mail))].map(key => deliveryRef(db, key));
        if (await claimDelivery(db, context, settingsRevision, actor, refs, mail, 'declined', delivery.retryVersions)) declined++;
        else skipped++;
    }
    return { declined, skipped };
}

/**
 * Store selections in bounded Firestore transactions. Existing send/decline claims
 * remain authoritative, including ones created by another administrator concurrently.
 */
export async function declineApprovedMailGroups(db: Firestore, groups: ApprovedDeliveryGroup[], actor: { uid: string; email: string }) {
    const entries = groups.flatMap(group => group.mails.map(mail => ({
        group, mail, keys: [...new Set(deliveryKeys(group.context, mail))],
    })));
    const claims = new Map(entries.flatMap(entry => entry.keys.map(key => [key, entry] as const)));
    const keys = [...claims.keys()];
    const created = new Set<string>();
    const processed = new Set<string>();
    const chunkSize = 200; // Well below Firestore's transaction write limit.
    let interrupted = false;
    for (let offset = 0; offset < keys.length; offset += chunkSize) {
        const chunk = keys.slice(offset, offset + chunkSize);
        const refs = chunk.map(key => deliveryRef(db, key));
        const affected = [...new Set(chunk.map(key => claims.get(key)!.group))];
        const confirmed = await db.runTransaction(async transaction => {
            if (!await canClaimDelivery(db, transaction, affected, actor.email)) return null;
            const snapshots = await transaction.getAll(...refs);
            const missing = snapshots.filter(snapshot => !snapshot.exists || snapshot.get('status')==='retry_ready').map(snapshot => snapshot.id);
            for (const key of missing) {
                const entry = claims.get(key)!;
                const previous = snapshots.find(snapshot=>snapshot.id===key);
                const fields = claimData(entry.group.context, entry.mail.plannedDate, actor.uid, 'declined', entry.mail, randomUUID());
                if (previous?.exists) transaction.set(deliveryRef(db, key), {...previous.data(),...fields});
                else transaction.create(deliveryRef(db, key), fields);
            }
            return missing;
        });
        if (!confirmed) { interrupted = true; break; }
        confirmed.forEach(key => created.add(key));
        chunk.forEach(key => processed.add(key));
    }
    const finished = entries.filter(entry => entry.keys.every(key => processed.has(key)));
    const declined = finished.filter(entry => entry.keys.some(key => created.has(key))).length;
    return { declined, skipped: finished.length - declined, remaining: entries.length - finished.length, interrupted };
}

const SYSTEMIC_SMTP_ABORT_CODES = new Set(['EAUTH', 'ECONNECTION', 'ECONNREFUSED', 'ENOTFOUND', 'EDNS']);

function isSystemicSmtpFailure(error: unknown): boolean {
    if (!error || typeof error !== 'object' || !('code' in error)) return false;
    return SYSTEMIC_SMTP_ABORT_CODES.has(String((error as { code?: unknown }).code ?? '').toUpperCase());
}

export function automaticMailFailureKind(error: unknown): 'failed'|'uncertain' {
    const value = error as {code?:unknown; responseCode?:unknown; command?:unknown};
    const code = String(value?.code||'').toUpperCase(), command = String(value?.command||'').toUpperCase();
    const status = Number(value?.responseCode||0);
    if (['EAUTH','ENOTFOUND','EDNS','ECONNREFUSED'].includes(code) || (status>=400&&status<600) ||
        (['ECONNECTION','ETIMEDOUT','ESOCKET'].includes(code)&&['CONN','CONNECT','GREETING'].includes(command))) return 'failed';
    return 'uncertain';
}

/** SMTP acceptance may happen before a network failure is reported. Retain an uncertain claim to prevent duplicate mail. */
export async function deliverApprovedMails(db: Firestore, context: DeliveryContext, settingsRevision: string, actor: { uid: string; email: string },
    delivery: DeliveryPreview, send: SendMail) {
    let sent = 0, skipped = 0, uncertain = 0;
    for (let index = 0; index < delivery.mails.length; index++) {
        const mail = delivery.mails[index];
        const refs = [...new Set(deliveryKeys(context, mail))].map(key => deliveryRef(db, key));
        const claimed = await claimDelivery(db, context, settingsRevision, actor, refs, mail, 'sending', delivery.retryVersions);
        if (!claimed) { skipped++; continue; }
        let status = 'sent', failureKind: 'failed'|'uncertain'|null = null;
        let abortRemaining = false;
        try { await send(mail, claimed); sent++; }
        catch (error) {
            status = 'uncertain';
            failureKind = automaticMailFailureKind(error);
            uncertain++;
            abortRemaining = isSystemicSmtpFailure(error);
        }
        // Never overwrite a later human decision or a new attempt if an SMTP call outlives its claim.
        if(failureKind)emitOperationsEvent('education-mail','attention',failureKind);
        await db.runTransaction(async transaction=>{
            const current = await transaction.getAll(...refs);
            if (current.some(doc=>doc.get('attemptId')!==claimed || doc.get('status')!=='sending')) return false;
            for (let index=0;index<refs.length;index++) transaction.set(refs[index], {...current[index].data(), status, failureKind, finishedAt:new Date()});
            return true;
        });
        if (abortRemaining) {
            // Stop claiming remaining mails on systemic SMTP auth/connection outage so they stay deliverable.
            skipped += delivery.mails.length - index - 1;
            break;
        }
    }
    return { sent, skipped, uncertain };
}

export function createAutomaticMailer(): { send: SendMail; close: () => void } {
    const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD;
    if (!user || !pass) {emitOperationsEvent('education-mail','attention','failed');throw new Error('메일 서버 설정이 필요합니다.');}
    const transport = nodemailer.createTransport({ service: 'gmail', auth: { user, pass },
        connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000 });
    return {
        async send(mail, attemptId) {
            const text = [mail.intro, mail.columns.join(' | '), ...mail.rows.map(row => row.join(' | ')), mail.note].join('\n');
            const cell = (tag: 'th' | 'td', value: string) => `<${tag} style="border:1px solid #cbd5e1;padding:8px;text-align:left">${asPlainTextHtml(value)}</${tag}>`;
            const html = `<p>${asPlainTextHtml(mail.intro)}</p><table style="border-collapse:collapse"><thead><tr>${mail.columns.map(value => cell('th', value)).join('')}</tr></thead><tbody>${mail.rows.map(row => '<tr>' + row.map(value => cell('td', value)).join('') + '</tr>').join('')}</tbody></table><p>${asPlainTextHtml(mail.note)}</p>`;
            const result = await transport.sendMail({ from: user, to: mail.to, subject: mail.subject, text, html,
                ...(attemptId ? {messageId:`<aio-education-${attemptId}@amcgi-bulletin.web.app>`} : {}) });
            if (!result.accepted.length || result.rejected.length) throw new Error('메일 서버 수신 확인 필요');
        },
        close: () => transport.close(),
    };
}

