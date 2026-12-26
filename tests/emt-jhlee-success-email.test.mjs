import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as uploadPolicy from '../lib/private-upload-policy.ts';
import * as queuePolicy from '../lib/emt-queue-policy.ts';
import * as ownedLogs from '../lib/owned-learning-log.ts';
import * as errorHandler from '../lib/error-handler.ts';
import * as roster from '../lib/user-roster.ts';

function load(path, imports, globals = {}) {
    const source = fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const exports = {};
    vm.runInNewContext(outputText, {
        exports, require(name) {
            assert.ok(Object.hasOwn(imports, name), 'Unexpected import ' + name);
            return imports[name];
        },
        Buffer, console: { log() {}, error() {}, warn() {} }, ...globals,
    });
    return exports;
}

class NextResponse {
    constructor(body, status = 200) { this.body = body; this.status = status; }
    static json(body, options = {}) { return new NextResponse(body, options.status); }
}

const primary = 'jhlee409@gmail.com';
const second = 'second-admin@example.test';
const learner = 'learner@example.test';
const former = 'former-admin@example.test';
const teacher = ['teacher1@example.test', 'teacher2@example.test'];
const profile = { name: 'Fixture', position: 'F1', hospital: 'AMC' };

function fixture() {
    const fixture = { mail: [], rosterReads: 0, rolesUnavailable: false, logExists: true, access: null,
        entries: [primary, second], records: new Map(), jobs: new Map() };
    const docs = teacher.map((email, i) => ({
        id: String(i), data: () => ({ '이메일': email, '이름': 'Teacher ' + i, ...(i===0 ? { '메일수신여부':'yes' } : { '메일수신':'yes' }) }),
    }));
    docs.push({id:'excluded',data:()=>({'이메일':'excluded@example.test','메일수신여부':'no','메일수신':'yes'})});
    const db = {
        doc() { return { get: async () => {
            if (fixture.rolesUnavailable) throw new Error('directory unavailable');
            return { exists: true, data: () => ({ schemaVersion: 2, entries: fixture.entries.map(email => ({ email })) }) };
        } }; },
        collection(name) {
            if (name === 'emtJobs') return { doc: id => ({ get: async () => ({ exists: fixture.jobs.has(id), data: () => fixture.jobs.get(id) }) }) };
            if (name === uploadPolicy.UPLOAD_COLLECTION) return { doc: id => ({ get: async () => ({ data: () => fixture.records.get(id) }) }) };
            return { where() { fixture.rosterReads++; return { get: async () => ({ docs }) }; } };
        },
    };
    const firebase = { getAdminDb: () => db, getAdminStorage: () => ({
        bucket: () => ({ file: () => ({
            exists: async () => [fixture.logExists],
            download: async () => [Buffer.from('Email: ' + fixture.access.email)],
        }) }),
    }) };
    const role = load('lib/auth-server.ts', { '@/lib/firebase-admin': firebase });
    const recipients = load('lib/instructor-utils.ts', { '@/lib/firebase-admin': firebase, '@/lib/auth-server': role, '@/lib/user-roster': roster });
    const guard = load('lib/simulator-email-guard.ts', {
        '@/lib/firebase-admin': firebase, '@/lib/owned-learning-log': ownedLogs, '@/lib/private-upload-policy': uploadPolicy,
    });
    fixture.recipients = recipients; fixture.guard = guard;
    fixture.run = async (module, email, body = {}) => {
        fixture.access = { email, uid: 'uid-' + email, profile };
        const route = load('app/api/' + module + '-send-email/route.ts', {
            'next/server': { NextResponse },
            '@/lib/api-auth': { requireUser: async () => fixture.access },
            '@/lib/email-content': { asPlainTextHtml: text => text },
            '@/lib/verified-user-profile': { getVerifiedUserProfile: async () => profile },
            '@/lib/instructor-utils': recipients,
            '@/lib/simulator-email-guard': guard,
            'nodemailer': { default: { createTransport: () => ({ sendMail: async options => fixture.mail.push(options) }) } },
            '@/lib/error-handler': errorHandler,
        }, { process: { env: { GMAIL_USER: 'fixture@example.test', GMAIL_APP_PASSWORD: 'synthetic' } } });
        return route.POST({ json: async () => ({
            subject: 'Fixture submission', body: 'Synthetic result',
            instructors: teacher.map(email => ({ email })), ...body,
        }) });
    };
    fixture.status = async (email, jobId) => {
        fixture.access = { email, uid: 'uid-' + email, profile };
        const route = load('app/api/emt-job-status/route.ts', {
            'next/server': { NextResponse },
            '@/lib/api-auth': { requireUser: async () => fixture.access },
            '@/lib/firebase-admin': firebase,
            '@/lib/instructor-utils': recipients,
            '@/lib/error-handler': errorHandler,
            '@/lib/training-cycle': { parseJobTimestampMs: () => Date.now() },
            '@/lib/emt-queue-policy': queuePolicy,
            '@/lib/emt-report-access': { EMT_REPORT_PREFIX: 'fixture/', emtReportLink: path => path, isEmtReportPath: () => true },
        }, { URL });
        return route.GET({ url: 'https://fixture.test/?jobId=' + jobId });
    };
    return fixture;
}

for (const module of ['emt', 'mt', 'sht', 'lht']) {
    test(module.toUpperCase() + ' sends each current administrator only their own result even with a forged teacher list', async () => {
        const f = fixture();
        for (const email of [primary, second]) {
            const result = await f.run(module, email);
            assert.equal(result.status, 200);
            assert.equal(result.body.sentCount, 1);
            assert.deepEqual(Array.from(result.body.recipientEmails), [email]);
            assert.equal(f.mail.at(-1).to, email);
            assert.equal(f.mail.at(-1).bcc, undefined);
        }
        assert.equal(f.rosterReads, 0, 'administrator results must not query institution mail recipients');
        const normal = await f.run(module, learner);
        assert.equal(normal.status, 200);
        assert.equal(f.mail.at(-1).to, teacher[0]);
        assert.deepEqual(Array.from(f.mail.at(-1).bcc), [teacher[1]]);
        assert.ok(f.rosterReads > 0);
    });

    test(module.toUpperCase() + ' restricts a verified self-only submission after administrator removal', async () => {
        const f = fixture();
        const submissionId = module === 'emt' ? 'emt-fixture' : 'a'.repeat(32);
        if (module === 'emt') f.jobs.set(submissionId, {
            userEmail: former, isAdmin: true, status: 'completed', result: { analysisPassed: true },
        });
        else f.records.set(submissionId, {
            ownerEmail: former, ownerUid: 'uid-' + former, scope: module.toUpperCase(),
            state: 'submitted', resultRecipientSelfOnly: true,
        });
        const result = await f.run(module, former, { submissionId });
        assert.equal(result.status, 200);
        assert.equal(f.mail.at(-1).to, former);
        assert.equal(f.mail.at(-1).bcc, undefined);
        const denied = await f.run(module, learner, { submissionId });
        assert.equal(denied.status, 403);
        assert.equal(f.mail.length, 1);
        f.logExists = false;
        assert.equal((await f.run(module, second)).status, 403);
        assert.equal(f.mail.length, 1);
    });

    test(module.toUpperCase() + ' does not send to the institution when administrator directory lookup fails', async () => {
        const f = fixture();
        f.rolesUnavailable = true;
        assert.equal((await f.run(module, primary)).status, 500);
        assert.equal(f.mail.length, 0);
        assert.equal(f.rosterReads, 0);
    });
}

test('EMT and EMT-L completed historic jobs with old instructor arrays refresh to the authenticated administrator only', async () => {
    const f = fixture();
    for (const version of ['EMT', 'EMT-L']) {
        const id = 'job-' + version;
        f.jobs.set(id, { userEmail: second, hospital: 'AMC', name: 'Fixture', version,
            status: 'completed', isAdmin: true, result: { analysisPassed: true, instructors: teacher.map(email => ({ email })) } });
        const response = await f.status(second, id);
        assert.equal(response.status, 200);
        assert.deepEqual(Array.from(response.body.result.instructors, item => item.email), [second]);
        f.entries = [primary];
        const after = await f.status(second, id);
        assert.deepEqual(Array.from(after.body.result.instructors, item => item.email), [second]);
    }
});
