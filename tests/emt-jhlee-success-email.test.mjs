import * as directoryCore from '../lib/administrator-directory.ts';
import test from 'node:test';
import * as resultMail from '../lib/simulator-result-mail.ts';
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
        entries: [primary, second], records: new Map(), jobs: new Map(), outbox:new Map() };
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
            if(name===resultMail.RESULT_MAIL_COLLECTION)return {doc:id=>({get:async()=>({data:()=>fixture.outbox.get(id)})})};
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
    const role = load('lib/auth-server.ts', { '@/lib/firebase-admin': firebase, './administrator-directory.ts': directoryCore });
    const recipients = load('lib/instructor-utils.ts', { '@/lib/firebase-admin': firebase, '@/lib/auth-server': role, '@/lib/user-roster': roster });
    fixture.recipients=recipients;
    fixture.run=async(module,email,submissionId,extra={})=>{
        fixture.access={email,uid:'uid-'+email,profile};
        const guard=load('lib/simulator-email-guard.ts',{'next/server':{NextResponse},'@/lib/api-auth':{requireUser:async()=>fixture.access},'@/lib/firebase-admin':firebase,'@/lib/simulator-result-mail':resultMail,'@/lib/private-upload-policy':uploadPolicy,'@/lib/emt-queue-policy':queuePolicy});
        return guard.handleSimulatorResultMailStatus({json:async()=>({submissionId,...extra})},module);
    };
    fixture.status = async (email, jobId) => {
        fixture.access = { email, uid: 'uid-' + email, profile };
        const route = load('app/api/emt-job-status/route.ts', {
            'next/server': { NextResponse },
            '@/lib/api-auth': { requireUser: async () => fixture.access },
            '@/lib/firebase-admin': firebase,
            '@/lib/instructor-utils': recipients,
            '@/lib/simulator-result-mail':{getResultMailStatus:async()=>resultMail.mailStatus()},
            '@/lib/error-handler': errorHandler,
            '@/lib/training-cycle': { parseJobTimestampMs: () => Date.now() },
            '@/lib/emt-queue-policy': queuePolicy,
            '@/lib/emt-report-access': { EMT_REPORT_PREFIX: 'fixture/', emtReportLink: path => path, isEmtReportPath: () => true },
        }, { URL });
        return route.GET({ url: 'https://fixture.test/?jobId=' + jobId });
    };
    return fixture;
}

for(const module of ['EMT','MT','SHT','LHT']){
    test(module+' authoritative recipient policy restricts both administrators, former administrators and errors',async()=>{
        const f=fixture();
        for(const email of [primary,second])assert.deepEqual(Array.from(await f.recipients.findSimulatorResultRecipients(email,profile),r=>r.email),[email]);
        assert.equal(f.rosterReads,0);
        assert.deepEqual(Array.from(await f.recipients.findSimulatorResultRecipients(learner,profile),r=>r.email),teacher);
        assert.deepEqual(Array.from(await f.recipients.findSimulatorResultRecipients(former,profile,true),r=>r.email),[former]);
        f.rolesUnavailable=true;
        await assert.rejects(f.recipients.findSimulatorResultRecipients(learner,profile,false,true));
        assert.deepEqual(Array.from(await f.recipients.findSimulatorResultRecipients(former,profile,true,true),r=>r.email),[former]);
    });
    test(module+' former mail API reads authorized receipt only, forged input cannot send or enqueue a message',async()=>{
        const f=fixture(),id=module==='EMT'?'emt-fixture':'a'.repeat(32);
        f.outbox.set(resultMail.resultMailId(module,id),resultMail.newResultMail({submissionId:id,module,cycleId:'fixture',mode:'cloud',ownerUid:'uid-'+primary,ownerEmail:primary,position:'F1',name:'Fixture',hospital:'AMC',selfOnly:true,submittedAt:'2026-12-26T00:00:00Z',outcome:module==='EMT'?'passed':'submitted'}));
        const result=await f.run(module,primary,id,{subject:'forged',instructors:teacher,body:'forged'});
        assert.equal(result.status,200);assert.equal(result.body.notification.state,'queued');assert.equal(result.body.sentCount,0);
        assert.equal((await f.run(module,learner,id)).status,403);
        assert.equal((await f.run(module,primary,undefined)).status,400);
        assert.equal(f.outbox.size,1);assert.equal(f.mail.length,0);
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
