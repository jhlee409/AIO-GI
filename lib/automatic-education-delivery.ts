import { createHash, randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import nodemailer from 'nodemailer';
import { asPlainTextHtml } from './email-content';
import { CYCLE_STATE_PATH } from './training-cycle';
import { administratorRole, readAdministratorDirectory } from './auth-server';
import { AUTOMATIC_SCOPES, type AutomaticScope, type DeliveryPreview, type PreviewMail, type PreviewMode } from './automatic-education';

const SETTINGS_PATH = 'admin_jobs/automatic_education';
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
        const rows = mail.audience === 'administrator' ? (recorded.has(mailKeys[0]) ? [] : mail.rows)
            : mail.rows.filter((_, index) => !recorded.has(mailKeys[index]));
        if (!rows.length) return [];
        const late = mail.plannedDate < date;
        const intro = late ? mail.intro.replace('오늘 시작하는', '시작 예정이었던').replace('오늘 종료되는', '마감 예정일이 지난') : mail.intro;
        const note = mail.note.replace(' · 현재 조회한 학습 기록 기준 미리보기', late ? ` · 발송일 ${date} (예정일 이후 현재 기록 기준)` : '');
        return [{ ...mail, rows, intro, note }];
    });
}

export async function prepareDelivery(db: Firestore, context: DeliveryContext, mails: PreviewMail[], date = koreanDate()): Promise<DeliveryPreview> {
    const settings = await readAutomaticSettings(db, context.scope ?? (context.mode === 'summary' ? 'all-centers' : 'AMC'));
    const keys = [...new Set(mails.filter(mail => mail.plannedDate <= date).flatMap(mail => deliveryKeys(context, mail)))];
    const existing = keys.length ? await db.getAll(...keys.map(key => deliveryRef(db, key))) : [];
    const recorded = new Map(existing.filter(doc => doc.exists).map(doc => [doc.id, doc.get('status')]));
    const uncertainCount = [...recorded.values()].filter(status => status !== 'sent' && status !== 'declined').length;
    const pending = pendingDeliveryMails(context, mails, recorded, date);
    return { enabled: settings.enabled, settingsRevision: settings.revision, date, mails: pending, recordedCount: recorded.size, uncertainCount,
        approvalDigest: settings.enabled && pending.length ? hash([context, settings.revision, date, pending]) : '' };
}

type SendMail = (mail: PreviewMail) => Promise<void>;

// An explicit decline uses the same transactional claim keys as delivery.
async function claimDelivery(db: Firestore, context: DeliveryContext, settingsRevision: string, actor: { uid: string; email: string },
    refs: FirebaseFirestore.DocumentReference[], mail: PreviewMail, status: 'sending' | 'declined') {
    return db.runTransaction(async transaction => {
        const settings = settingsByScope((await transaction.get(db.doc(SETTINGS_PATH))).data())[context.scope ?? (context.mode === 'summary' ? 'all-centers' : 'AMC')];
        const cycle = (await transaction.get(db.doc(CYCLE_STATE_PATH))).data();
        const admins = await readAdministratorDirectory(db, transaction);
        if (!settings.enabled || settings.revision !== settingsRevision || (cycle?.phase ?? 'active') !== 'active' ||
            (cycle?.cycleId ?? 'initial') !== context.cycleId || !administratorRole(admins, actor.email)) return false;
        const snapshots = await transaction.getAll(...refs);
        if (snapshots.some(doc => doc.exists)) return false;
        for (const ref of refs) transaction.create(ref, { status, cycleId: context.cycleId, year: context.year,
            mode: context.mode, scope: context.scope ?? 'AMC', plannedDate: mail.plannedDate, approvedBy: actor.uid, attemptedAt: new Date() });
        return true;
    });
}

export async function declineApprovedMails(db: Firestore, context: DeliveryContext, settingsRevision: string, actor: { uid: string; email: string },
    delivery: DeliveryPreview) {
    let declined = 0, skipped = 0;
    for (const mail of delivery.mails) {
        const refs = [...new Set(deliveryKeys(context, mail))].map(key => deliveryRef(db, key));
        if (await claimDelivery(db, context, settingsRevision, actor, refs, mail, 'declined')) declined++;
        else skipped++;
    }
    return { declined, skipped };
}

/** SMTP acceptance may happen before a network failure is reported. Retain an uncertain claim to prevent duplicate mail. */
export async function deliverApprovedMails(db: Firestore, context: DeliveryContext, settingsRevision: string, actor: { uid: string; email: string },
    delivery: DeliveryPreview, send: SendMail) {
    let sent = 0, skipped = 0, uncertain = 0;
    for (const mail of delivery.mails) {
        const refs = [...new Set(deliveryKeys(context, mail))].map(key => deliveryRef(db, key));
        const claimed = await claimDelivery(db, context, settingsRevision, actor, refs, mail, 'sending');
        if (!claimed) { skipped++; continue; }
        let status = 'sent';
        try { await send(mail); sent++; }
        catch { status = 'uncertain'; uncertain++; }
        const batch = db.batch();
        for (const ref of refs) batch.update(ref, { status, finishedAt: new Date() });
        // Even if the write fails, the claim persists and prevents duplicate delivery.
        await batch.commit();
    }
    return { sent, skipped, uncertain };
}

export function createAutomaticMailer(): { send: SendMail; close: () => void } {
    const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD;
    if (!user || !pass) throw new Error('메일 서버 설정이 필요합니다.');
    const transport = nodemailer.createTransport({ service: 'gmail', auth: { user, pass }, pool: true, maxConnections: 1,
        connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000 });
    return {
        async send(mail) {
            const text = [mail.intro, mail.columns.join(' | '), ...mail.rows.map(row => row.join(' | ')), mail.note].join('\n');
            const cell = (tag: 'th' | 'td', value: string) => `<${tag} style="border:1px solid #cbd5e1;padding:8px;text-align:left">${asPlainTextHtml(value)}</${tag}>`;
            const html = `<p>${asPlainTextHtml(mail.intro)}</p><table style="border-collapse:collapse"><thead><tr>${mail.columns.map(value => cell('th', value)).join('')}</tr></thead><tbody>${mail.rows.map(row => '<tr>' + row.map(value => cell('td', value)).join('') + '</tr>').join('')}</tbody></table><p>${asPlainTextHtml(mail.note)}</p>`;
            const result = await transport.sendMail({ from: user, to: mail.to, subject: mail.subject, text, html });
            if (!result.accepted.length || result.rejected.length) throw new Error('메일 서버 수신 확인 필요');
        },
        close: () => transport.close(),
    };
}

