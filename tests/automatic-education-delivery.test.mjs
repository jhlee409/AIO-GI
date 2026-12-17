import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as crypto from 'node:crypto';

const source = fs.readFileSync(new URL('../lib/automatic-education-delivery.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports = {};
vm.runInNewContext(code, { exports, Date, Intl, require: name => {
    if (name === 'node:crypto') return crypto;
    if (name === 'nodemailer') return { createTransport: () => { throw new Error('Real SMTP must never be used in this test'); } };
    if (name === './automatic-education') return { AUTOMATIC_SCOPES: ['AMC','세브란스','한림대성심병원','all-centers'] };
    if (name === './email-content') return { asPlainTextHtml: value => value };
    if (name === './training-cycle') return { CYCLE_STATE_PATH: 'admin_jobs/training_cycle' };
    if (name === './auth-server') return { readAdministratorDirectory: async () => [{ email: 'admin@example.test' }],
        administratorRole: (entries, value) => entries.some(entry => entry.email === value) ? 'admin' : null };
    throw new Error('Unexpected import ' + name);
} });

function mockDb() {
    const rows = new Map();
    const snapshot = path => ({ id: path.split('/').at(-1), exists: rows.has(path), data: () => rows.get(path), get: key => rows.get(path)?.[key] });
    const db = {
        doc: path => ({ path, get: async () => snapshot(path) }),
        collection: path => ({ where: (field, operator, value) => {
            assert.equal(operator, '==');
            return { get: async () => ({ docs: [...rows.keys()].filter(key => key.startsWith(path + '/') && rows.get(key)[field] === value).map(snapshot) }) };
        }}),
        getAll: async (...refs) => refs.map(ref => snapshot(ref.path)),
        runTransaction: async fn => fn({
            get: async ref => snapshot(ref.path),
            getAll: async (...refs) => refs.map(ref => snapshot(ref.path)),
            set: (ref, data) => rows.set(ref.path, data),
            create: (ref, data) => { assert.ok(!rows.has(ref.path)); rows.set(ref.path, data); },
        }),
        batch: () => ({
            update: (ref, data) => rows.set(ref.path, { ...rows.get(ref.path), ...data }),
            commit: async () => {},
        }),
    };
    return { db, rows };
}
const ctx = { cycleId: 'initial', year: '2026', scheduleRevision: '1.04', periodId: '12-second', mode: 'reminder' };
const actor = { uid: 'admin-test', email: 'admin@example.test' };
const mail = (to, modules, plannedDate = '2026-12-29') => ({
    audience: 'learner', to, plannedDate, subject: 'Test', intro: '안내', columns: ['모듈'],
    rows: modules.map(name => [name]), note: '발송 예정일 · 현재 조회한 학습 기록 기준 미리보기\n공통 안내',
});

test('default is disabled; approval is tied to exact state and contents; future mail held and previously sent modules removed', async () => {
    const { db, rows } = mockDb();
    assert.equal((await exports.readAutomaticSettings(db)).enabled, false);
    const mails = [mail('one@example.test', ['EMT']), mail('two@example.test', ['SHT'], '2026-12-30')];
    const disabled = await exports.prepareDelivery(db, ctx, mails, '2026-12-29');
    assert.equal(disabled.approvalDigest, ''); assert.equal(rows.size, 0);
    const on = await exports.setAutomaticEnabled(db, true, actor.uid);
    assert.equal((await exports.readAutomaticSettings(db)).enabled, true);
    const pending = await exports.prepareDelivery(db, ctx, mails, '2026-12-29');
    assert.equal(pending.mails.length, 1); assert.ok(pending.approvalDigest);
    assert.doesNotMatch(pending.mails[0].note, /미리보기/);
    assert.notEqual((await exports.prepareDelivery(db, ctx, [mail('one@example.test',['SHT'])], '2026-12-29')).approvalDigest, pending.approvalDigest);
    const sent = [];
    const result = await exports.deliverApprovedMails(db, ctx, on.AMC.revision, actor, pending, async value => sent.push(value));
    assert.equal(result.sent, 1); assert.equal(sent.length, 1);
    const repeat = await exports.prepareDelivery(db, ctx, [mail('one@example.test',['EMT','SHT'])], '2026-12-29');
    assert.equal(repeat.mails.length, 1); assert.equal(JSON.stringify(repeat.mails[0].rows), JSON.stringify([['SHT']]));
    await exports.setAutomaticEnabled(db, false, actor.uid);
    const stopped = await exports.deliverApprovedMails(db, ctx, on.AMC.revision, actor, repeat, async value => sent.push(value));
    assert.equal(stopped.sent, 0); assert.equal(stopped.skipped, 1); assert.equal(sent.length, 1);
    const again = await exports.setAutomaticEnabled(db, true, actor.uid);
    assert.notEqual(again.AMC.revision,on.AMC.revision);
    assert.notEqual((await exports.prepareDelivery(db,ctx,[mail('one@example.test',['SHT'])],'2026-12-29')).approvalDigest,repeat.approvalDigest);
});

test('disabling during a batch stops new claims, uncertain attempts cannot be automatically duplicated, cycle and admin checks apply', async () => {
    const { db, rows } = mockDb();
    const settings = await exports.setAutomaticEnabled(db, true, actor.uid);
    const mails = [mail('one@example.test',['EMT']),mail('two@example.test',['EMT']),mail('three@example.test',['EMT'])];
    const pending = await exports.prepareDelivery(db,ctx,mails,'2026-12-29');
    let calls=0;
    const result = await exports.deliverApprovedMails(db,ctx,settings.AMC.revision,actor,pending,async () => {
        calls++;
        await exports.setAutomaticEnabled(db,false,actor.uid);
        throw new Error('Mock SMTP interruption after possible acceptance');
    });
    assert.equal(calls,1);assert.equal(result.uncertain,1);assert.equal(result.skipped,2);
    const active = await exports.setAutomaticEnabled(db,true,actor.uid);
    const rest = await exports.prepareDelivery(db,ctx,mails,'2026-12-29');
    assert.equal(rest.mails.length,2);assert.equal(rest.uncertainCount,1);
    rows.set('admin_jobs/training_cycle',{cycleId:'new',phase:'active'});
    assert.equal((await exports.deliverApprovedMails(db,ctx,active.AMC.revision,actor,rest,async()=>calls++)).sent,0);
    rows.set('admin_jobs/training_cycle',{cycleId:'initial',phase:'active'});
    assert.equal((await exports.deliverApprovedMails(db,ctx,active.AMC.revision,{...actor,email:'ex-admin@example.test'},rest,async()=>calls++)).sent,0);
    assert.equal(calls,1);
});


test('three center controls and summary are independent; all-stop invalidates every approval; same module recipient can be scoped independently',async()=>{
    const {db,rows}=mockDb();
    rows.set('admin_jobs/automatic_education',{enabled:true,revision:'legacy'});
    const initial=await exports.readAutomaticSettingsByScope(db);
    assert.equal(initial.AMC.enabled,true);assert.equal(initial['all-centers'].enabled,true);
    assert.equal(initial['세브란스'].enabled,false);assert.equal(initial['한림대성심병원'].enabled,false);
    const sev=await exports.setAutomaticEnabled(db,true,actor.uid,'세브란스');
    const hallym=await exports.setAutomaticEnabled(db,true,actor.uid,'한림대성심병원');
    const messages=[mail('same@example.test',['EMT'])];
    const a={...ctx,scope:'세브란스'},b={...ctx,scope:'한림대성심병원'};
    const pa=await exports.prepareDelivery(db,a,messages,'2026-12-29'),pb=await exports.prepareDelivery(db,b,messages,'2026-12-29');
    assert.notEqual(pa.approvalDigest,pb.approvalDigest);
    await exports.setAutomaticEnabled(db,false,actor.uid,'세브란스');
    assert.equal((await exports.deliverApprovedMails(db,a,sev['세브란스'].revision,actor,pa,async()=>{throw Error('blocked');})).sent,0);
    assert.equal((await exports.deliverApprovedMails(db,b,hallym['한림대성심병원'].revision,actor,pb,async()=>{})).sent,1);
    assert.equal((await exports.prepareDelivery(db,a,messages,'2026-12-29')).mails.length,1);
    const stop=await exports.setAutomaticEnabled(db,false,actor.uid,'all');
    assert.ok(Object.values(stop).every(item=>!item.enabled));
    assert.equal((await exports.prepareDelivery(db,b,messages,'2026-12-29')).mails.length,0);
});

test('Hanlim educator reports for the same module and date but different positions remain independently deliverable',async()=>{
    const {db}=mockDb();
    const scope='한림대성심병원';
    const active=await exports.setAutomaticEnabled(db,true,actor.uid,scope);
    const context={...ctx,scope,mode:'final'};
    const report=(position)=>({...mail('teacher@example.test',['MT']),audience:'educator',rows:[['learner',position,'Memory test']]});
    const r3=await exports.prepareDelivery(db,context,[report('R3')],'2026-12-29');
    assert.equal((await exports.deliverApprovedMails(db,context,active[scope].revision,actor,r3,async()=>{})).sent,1);
    const f1=await exports.prepareDelivery(db,context,[report('F1')],'2026-12-29');
    assert.equal(f1.mails.length,1);
    assert.equal((await exports.deliverApprovedMails(db,context,active[scope].revision,actor,f1,async()=>{})).sent,1);
    assert.equal((await exports.prepareDelivery(db,context,[report('R3'),report('F1')],'2026-12-29')).mails.length,0);
});


test('elapsed pending groups exclude sent, uncertain and explicitly declined rows; decline never invokes SMTP', async () => {
    const { db } = mockDb();
    const active = await exports.setAutomaticEnabled(db, true, actor.uid);
    const messages = [
        mail('one@example.test', ['EMT'], '2026-12-20'),
        mail('two@example.test', ['EMT'], '2026-12-21'),
        mail('three@example.test', ['EMT'], '2026-12-22'),
        mail('four@example.test', ['EMT'], '2026-12-29'),
        mail('future@example.test', ['EMT'], '2026-12-30'),
    ];
    const today = '2026-12-29';
    let smtp = 0;
    const initial = await exports.prepareDelivery(db, ctx, messages, today);
    assert.equal(initial.mails.length, 4);
    assert.match(initial.mails[0].note, /발송일 2026-12-29/);
    const approved = { ...initial, mails: initial.mails.slice(0, 2) };
    await exports.deliverApprovedMails(db, ctx, active.AMC.revision, actor, approved, async message => {
        smtp++; if (message.to.startsWith('two')) throw Error('uncertain');
    });
    const declined = { ...initial, mails: initial.mails.slice(2, 3) };
    assert.equal((await exports.declineApprovedMails(db, ctx, active.AMC.revision, actor, declined)).declined, 1);
    assert.equal((await exports.declineApprovedMails(db, ctx, active.AMC.revision, actor, declined)).declined, 0);
    assert.equal((await exports.deliverApprovedMails(db, ctx, active.AMC.revision, actor, declined, async () => smtp++)).sent, 0);
    const pending = await exports.prepareDelivery(db, ctx, messages, today);
    assert.equal(pending.uncertainCount, 1);
    assert.equal(pending.recordedCount, 3);
    assert.equal(pending.mails.length, 1);
    assert.equal(pending.mails[0].to, 'four@example.test');
    const recorded = await exports.readCycleDeliveryRecords(db, ctx.cycleId);
    assert.equal(recorded.size, 3);
    assert.equal(exports.pendingDeliveryMails(ctx, messages, recorded, today).length, 1);
    assert.equal((await exports.readCycleDeliveryRecords(db, 'another-cycle')).size, 0);
    await exports.setAutomaticEnabled(db, false, actor.uid);
    assert.equal((await exports.declineApprovedMails(db, ctx, active.AMC.revision, actor, pending)).declined, 0);
    assert.equal(smtp, 2);
});
