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
    const result = await exports.deliverApprovedMails(db, ctx, on.revision, actor, pending, async value => sent.push(value));
    assert.equal(result.sent, 1); assert.equal(sent.length, 1);
    const repeat = await exports.prepareDelivery(db, ctx, [mail('one@example.test',['EMT','SHT'])], '2026-12-29');
    assert.equal(repeat.mails.length, 1); assert.equal(JSON.stringify(repeat.mails[0].rows), JSON.stringify([['SHT']]));
    await exports.setAutomaticEnabled(db, false, actor.uid);
    const stopped = await exports.deliverApprovedMails(db, ctx, on.revision, actor, repeat, async value => sent.push(value));
    assert.equal(stopped.sent, 0); assert.equal(stopped.skipped, 1); assert.equal(sent.length, 1);
    const again = await exports.setAutomaticEnabled(db, true, actor.uid);
    assert.notEqual(again.revision,on.revision);
    assert.notEqual((await exports.prepareDelivery(db,ctx,[mail('one@example.test',['SHT'])],'2026-12-29')).approvalDigest,repeat.approvalDigest);
});

test('disabling during a batch stops new claims, uncertain attempts cannot be automatically duplicated, cycle and admin checks apply', async () => {
    const { db, rows } = mockDb();
    const settings = await exports.setAutomaticEnabled(db, true, actor.uid);
    const mails = [mail('one@example.test',['EMT']),mail('two@example.test',['EMT']),mail('three@example.test',['EMT'])];
    const pending = await exports.prepareDelivery(db,ctx,mails,'2026-12-29');
    let calls=0;
    const result = await exports.deliverApprovedMails(db,ctx,settings.revision,actor,pending,async () => {
        calls++;
        await exports.setAutomaticEnabled(db,false,actor.uid);
        throw new Error('Mock SMTP interruption after possible acceptance');
    });
    assert.equal(calls,1);assert.equal(result.uncertain,1);assert.equal(result.skipped,2);
    const active = await exports.setAutomaticEnabled(db,true,actor.uid);
    const rest = await exports.prepareDelivery(db,ctx,mails,'2026-12-29');
    assert.equal(rest.mails.length,2);assert.equal(rest.uncertainCount,1);
    rows.set('admin_jobs/training_cycle',{cycleId:'new',phase:'active'});
    assert.equal((await exports.deliverApprovedMails(db,ctx,active.revision,actor,rest,async()=>calls++)).sent,0);
    rows.set('admin_jobs/training_cycle',{cycleId:'initial',phase:'active'});
    assert.equal((await exports.deliverApprovedMails(db,ctx,active.revision,{...actor,email:'ex-admin@example.test'},rest,async()=>calls++)).sent,0);
    assert.equal(calls,1);
});

