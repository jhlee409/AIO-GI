import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import crypto from 'node:crypto';
import * as policy from '../lib/emt-queue-policy.ts';
import * as cycle from '../lib/training-cycle.ts';
import * as errorHandler from '../lib/error-handler.ts';
import * as imagePolicy from '../lib/emt-image-policy.ts';
import * as resultMail from '../lib/simulator-result-mail.ts';

function load(file, imports, globals = {}) {
    const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const exports = {};
    vm.runInNewContext(outputText, {
        exports, require(name) {
            assert.ok(Object.hasOwn(imports, name), 'Unexpected dependency ' + name);
            return imports[name];
        },
        Buffer, Date, URL, setTimeout, clearTimeout, AbortSignal,
        console: { log() {}, warn() {}, error() {}, time() {}, timeEnd() {} },
        ...globals,
    });
    return exports;
}

const jobId = 'emt-fixture';
const upload = { id: 'a'.repeat(32), ownerUid: 'fixture-uid', ownerEmail: 'fixture@example.test',
    claim: jobId, generation: '123', path: 'Simulator_training/EMT/EMT_result/fixture.mp4' };
const analysis = { passed: true, score: 0, message: 'Boundary pass', duration: 310,
    analysisProfileId: 'emt-roll-p95-60hz-v1', rollAbsRateP95: 18.410575358114013,
    includesStillPairs: false, trackedLinks: 0, totalLinks: 0, validTrackingFraction: 0,
    meanG: undefined };
const graded = { success: true, analysisPassed: true, analysisMessage: analysis.message, analysisScore: 0,
    videoDuration: 310, analysisProfileId: analysis.analysisProfileId, rollAbsRateP95: analysis.rollAbsRateP95,
    method:'roll_abs_rate_p95', rollAbsRateP95MinDegPerSecond:18.410575358114013, targetAnalysisHz:60, analysisHz:60,
    trackingMethod:'whole_view_similarity', quantileMethod:'linear',
    includesStillPairs: false, trackedLinks: 0, totalLinks: 0, validTrackingFraction: 0,
    meanG: undefined, reportUrl: 'https://fixture.test/report', instructors: [] };

function noUndefined(value) {
    assert.notEqual(value, undefined);
    if (value && typeof value === 'object') for (const item of Object.values(value)) noUndefined(item);
}

function fixture(options = {}) {
    const f = { rows: new Map(), mail: new Map(), cycle: { cycleId: 'cycle-1', phase: 'active' }, analysisCalls: 0,
        processorCalls: 0, cleanupCalls: 0, finishCalls: 0, enqueueCalls: 0, hasVideo: true, mutations: [], aclChecks: [] };
    f.rows.set(jobId, { ...policy.newEmtQueueFields('cycle-1','cloud'), status: 'pending',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), upload,
        videoPath: upload.path, userEmail: upload.ownerEmail, ownerUid: upload.ownerUid,
        name: 'Fixture', hospital: 'Fixture', position: 'F1', imageCount: 62, version: 'EMT' });
    const snapshot = id => ({ id, data: () => f.rows.get(id), exists: f.rows.has(id) });
    const update = (id, changes) => {
        noUndefined(changes);
        assert.ok(f.rows.has(id));
        f.rows.set(id, { ...f.rows.get(id), ...changes });
        f.mutations.push({ id, fields: changes });
    };
    const db = { collection: () => ({
        doc: id => ({ id, get: async () => snapshot(id) }),
        where: () => ({ get: async () => ({ docs: [...f.rows].filter(([,row]) => ['pending','processing'].includes(row.status)).map(([id])=>snapshot(id)) }) }),
    }) };
    // Serialize transactions so concurrent deliveries contend on the same job lease.
    let chain = Promise.resolve();
    db.runTransaction = fn => {
        const operation = chain.then(() => fn({ get: async ref => snapshot(ref.id),
            update: (ref, changes) => update(ref.id, changes),create:(ref,data)=>{assert.ok(!f.mail.has(ref.id));noUndefined(data);f.mail.set(ref.id,data);} }));
        chain = operation.catch(() => {});
        return operation;
    };
    const bucket = { file: () => ({ getMetadata: async () => {
        if (!f.hasVideo) throw { code: 404 };
        return [{ generation: upload.generation }];
    } }) };
    const worker = load('lib/emt-job-worker.ts', {
        'node:crypto': crypto,
        '@/lib/firebase-admin': { getAdminDb: () => db, getAdminStorage: () => ({ bucket: () => bucket }) },
        '@/lib/emt-queue-policy': policy,
        '@/lib/simulator-result-mail':resultMail,
        '@/lib/emt-cloud-tasks': { enqueueCloudEmtJob: async () => {
            f.enqueueCalls++; if (options.enqueueFailure && f.enqueueCalls === 1) throw Error('task unavailable');
        } },
        '@/lib/emt-processor': {
            processEmtJob: async (_id, _data, execution) => {
                f.processorCalls++;
                if (!execution.checkpoint) {
                    f.analysisCalls++;
                    if (options.transientFailures >= f.analysisCalls) return { success: false, retryable: true, error: 'temporary' };
                    if (options.permanent) return { success: false, retryable: false, error: 'invalid duration' };
                    await execution.saveAnalysis(analysis);
                }
                if (options.gate) await options.gate;
                if (options.failAfterCheckpoint && f.processorCalls === 1) return { success: false, retryable: true, error: 'report temporarily unavailable' };
                return options.result || graded;
            },
            cleanupEmtJobVideos: async (_bucket, _id, _job, result) => {
                f.cleanupCalls++;
                if (!result.success || !result.analysisPassed) f.hasVideo = false;
            },
        },
        '@/lib/runtime-identities': { usesDedicatedUploadReaders: () => Boolean(options.dedicatedReaders) },
        '@/lib/private-upload': {
            matchesUploadObject: () => true,
            ensureEmtAnalysisRead: async (_bucket, record) => { assert.equal(record.generation, upload.generation); f.aclChecks.push(record.path); },
            finishPrivateUpload: async () => {
                f.finishCalls++;
                if (options.failFinish && f.finishCalls === 1) throw new Error('commit temporarily unavailable');
            },
        },
        '@/lib/training-cycle': {
            readTrainingCycle: async () => f.cycle,
            parseJobTimestampMs: cycle.parseJobTimestampMs,
            TrainingCyclePaused: cycle.TrainingCyclePaused,
            withCycleWriteLease: async (_db, action) => {
                if (f.cycle.phase !== 'active') throw new cycle.TrainingCyclePaused();
                return action();
            },
        },
    });
    f.run = () => worker.runQueuedEmtJob(db, bucket, jobId, 'cloud');
    f.dispatch = () => worker.dispatchEmtJob(db, jobId);
    f.reconcile = () => worker.reconcileEmtJobs(db, bucket);
    f.job = () => f.rows.get(jobId);
    return f;
}

test('Cloud Tasks request is deterministic and only the dedicated verified Google OIDC identity is accepted', async () => {
    const requests = [];
    let claims = { email: policy.EMT_TASK_DISPATCHER, email_verified: true };
    class GoogleAuth { async getAccessToken() { return 'fixture-token'; } }
    class OAuth2Client { async verifyIdToken({ audience }) {
        assert.equal(audience, policy.EMT_TASK_WORKER_ORIGIN);
        return { getPayload: () => claims };
    } }
    const api = load('lib/emt-cloud-tasks.ts', { 'node:crypto': crypto,
        'google-auth-library': { GoogleAuth, OAuth2Client }, '@/lib/emt-queue-policy': policy }, {
        process: { env: {} }, fetch: async (url, options) => {
            requests.push({ url, options }); return { ok: false, status: 409 };
        },
    });
    assert.deepEqual(JSON.parse(JSON.stringify(api.buildEmtTask(jobId))), JSON.parse(JSON.stringify(api.buildEmtTask(jobId))));
    assert.notEqual(api.buildEmtTask(jobId).task.name,api.buildEmtTask(jobId,1).task.name);
    assert.equal(api.buildEmtTask(jobId,1).task.name,api.buildEmtTask(jobId,1).task.name);
    await api.enqueueCloudEmtJob(jobId);
    const task = JSON.parse(requests[0].options.body).task;
    assert.equal(task.httpRequest.url, policy.EMT_TASK_WORKER_ORIGIN + policy.EMT_TASK_WORKER_PATH);
    assert.deepEqual(JSON.parse(Buffer.from(task.httpRequest.body, 'base64').toString()), { jobId });
    assert.equal(task.httpRequest.oidcToken.serviceAccountEmail, policy.EMT_TASK_DISPATCHER);
    assert.equal(task.dispatchDeadline, '480s');
    assert.equal(await api.verifyEmtTaskCaller(null), false);
    assert.equal(await api.verifyEmtTaskCaller('Bearer fixture'), true);
    claims = { email:'wrong@example.test', email_verified:true };
    assert.equal(await api.verifyEmtTaskCaller('Bearer fixture'), false);
    claims = { email:policy.EMT_TASK_DISPATCHER, email_verified:false };
    assert.equal(await api.verifyEmtTaskCaller('Bearer fixture'), false);
});

test('private analysis health probe sends only an authenticated GET to /health and validates the response',async()=>{
    let healthy=true;const calls=[];
    const api=load('lib/emt-analysis.ts',{sharp:{},'fs/promises':{},'@/lib/error-handler':errorHandler},{
        process:{env:{EMT_ANALYSIS_AUTH_TOKEN:'fixture-only',EMT_ANALYSIS_SERVICE_URL:'https://analysis.example.test'}},
        fetch:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({status:healthy?'healthy':'unavailable'})};},
    });
    await api.checkEmtAnalysisServiceHealth();assert.equal(calls[0].url,'https://analysis.example.test/health');assert.equal(calls[0].options.headers.Authorization,'Bearer fixture-only');assert.equal(calls[0].options.body,undefined);
    healthy=false;await assert.rejects(api.checkEmtAnalysisServiceHealth(),/unavailable/);
});

test('outbox survives a failed enqueue and reconciles without creating multiple task requests after confirmation', async () => {
    const f = fixture({ enqueueFailure: true });
    await f.dispatch();
    assert.equal(f.job().queueDispatchPending, true);
    await f.dispatch();
    assert.equal(f.enqueueCalls, 1, 'dispatch failures are throttled');
    f.rows.set(jobId, { ...f.job(), queueDispatchAttemptAt: Date.now() - policy.EMT_DISPATCH_RETRY_MS });
    await f.reconcile();
    assert.equal(f.job().queueDispatchPending, false);
    await f.dispatch();
    assert.equal(f.enqueueCalls, 2);
    assert.equal(f.processorCalls, 0);
});

test('transient analysis failure retains input and retries; result metrics and terminal idempotency are preserved', async () => {
    const f = fixture({ transientFailures: 1 });
    assert.equal(await f.run(), 'retry');
    assert.equal(f.job().status, 'pending');
    assert.equal(f.hasVideo, true);
    assert.equal(f.cleanupCalls, 0);
    assert.equal(f.finishCalls, 0);
    assert.equal(await f.run(), 'done');
    assert.equal(f.job().status, 'completed');
    assert.equal(f.job().result.analysisScore, 0);
    assert.equal(f.job().result.includesStillPairs, false);
    assert.equal(f.job().result.rollAbsRateP95, analysis.rollAbsRateP95);
    assert.equal(Object.hasOwn(f.job().result,'meanG'),false);
    for(const key of ['method','rollAbsRateP95MinDegPerSecond','targetAnalysisHz','analysisHz','trackingMethod','quantileMethod','trackedLinks','totalLinks','validTrackingFraction']) assert.equal(f.job().result[key],graded[key]);
    assert.equal(await f.run(), 'done');
    assert.equal(f.processorCalls, 2);
    assert.equal(f.finishCalls, 1);
});

test('a failure after storing analysis resumes from checkpoint without a second analysis', async () => {
    const f = fixture({ failAfterCheckpoint: true });
    assert.equal(await f.run(), 'retry');
    assert.equal(f.job().queueAnalysisResult.passed, true);
    assert.equal(f.cleanupCalls, 0);
    assert.equal(await f.run(), 'done');
    assert.equal(f.analysisCalls, 1);
    assert.equal(f.processorCalls, 2);
    assert.equal(f.job().status, 'completed');
});

test('a commit interruption after cleanup retains the final result and does not analyze or create a second result', async () => {
    const f = fixture({ failFinish: true, result: { ...graded, analysisPassed: false } });
    assert.equal(await f.run(), 'retry');
    assert.equal(f.hasVideo, false);
    assert.equal(f.job().queueFinalResult.analysisPassed, false);
    assert.equal(await f.run(), 'done');
    assert.equal(f.processorCalls, 1);
    assert.equal(f.job().result.analysisPassed, false);
    assert.equal(f.job().status, 'completed');
    assert.equal(f.finishCalls, 2);
});

test('concurrent deliveries are fenced by a job lease and subsequent delivery is idempotent', async () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const f = fixture({ gate });
    const first = f.run();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.job().status, 'processing');
    assert.equal(await f.run(), 'retry');
    assert.equal(f.processorCalls, 1);
    release();
    assert.equal(await first, 'done');
    assert.equal(await f.run(), 'done');
    assert.equal(f.processorCalls, 1);
});

test('permanent failure and exhausted retries are terminal, and preserve prior jobs', async () => {
    const permanent = fixture({ permanent: true });
    assert.equal(await permanent.run(), 'done');
    assert.equal(permanent.job().status, 'failed');
    assert.equal(permanent.cleanupCalls, 1);
    const transient = fixture({ transientFailures: 99 });
    for (let i = 1; i < policy.EMT_JOB_MAX_ATTEMPTS; i++) {
        assert.equal(await transient.run(), 'retry');
        assert.equal(transient.hasVideo, true);
    }
    assert.equal(await transient.run(), 'done');
    assert.equal(transient.job().status, 'failed');
    assert.equal(transient.hasVideo, false);
    assert.equal(transient.analysisCalls, policy.EMT_JOB_MAX_ATTEMPTS);
    const stale = fixture();
    stale.rows.set(jobId,{...stale.job(),queueDeadlineAt:Date.now()-1});
    await stale.reconcile();
    assert.equal(stale.job().status,'failed');
    assert.equal(stale.processorCalls,0);
});

test('a paused or replaced training cycle and legacy jobs never create fresh completion records', async () => {
    const f = fixture();
    f.cycle.phase = 'pausing';
    assert.equal(await f.run(), 'retry');
    assert.equal(f.processorCalls, 0);
    f.cycle = { cycleId: 'different-cycle', phase: 'active' };
    assert.equal(await f.run(), 'done');
    assert.equal(f.processorCalls, 0);
    f.cycle = { cycleId: 'cycle-1', phase: 'active' };
    f.rows.set(jobId, {status:'pending',userEmail:'legacy@example.test'});
    assert.equal(await f.run(), 'done');
    assert.equal(f.processorCalls, 0);
    assert.equal(cycle.isActiveEmtJob({ ...policy.newEmtQueueFields('cycle-1','cloud'),status:'pending' }), false);
    assert.equal(cycle.isActiveEmtJob({ ...policy.newEmtQueueFields('cycle-1','cloud'),status:'processing',
        queueLeaseUntil:Date.now()+1000 }), true);
});

test('terminal EMT/EMT-L results atomically create one durable mail only for learner pass or administrator test',async()=>{
    for(const version of ['EMT','EMT-L']){
        const f=fixture();f.job().version=version;
        assert.equal(await f.run(),'done');assert.equal(await f.run(),'done');
        assert.equal(f.mail.size,1);const row=[...f.mail.values()][0];
        assert.equal(row.module,version);assert.equal(row.status,'pending');assert.equal(row.ownerEmail,upload.ownerEmail);assert.equal(row.selfOnly,false);
        const fail=fixture({result:{success:true,analysisPassed:false,analysisMessage:'Repeat'}});
        assert.equal(await fail.run(),'done');assert.equal(fail.mail.size,0);assert.equal(fail.job().result.analysisPassed,false);
        const admin=fixture({result:{success:true,analysisPassed:false,analysisMessage:'Test failed'}});
        admin.job().isAdmin=true;admin.job().version=version;
        assert.equal(await admin.run(),'done');assert.equal(admin.mail.size,1);assert.equal([...admin.mail.values()][0].selfOnly,true);
        assert.equal([...admin.mail.values()][0].outcome,'failed');
    }
});

test('worker HTTP endpoint authenticates before processing and returns retry or acknowledgement correctly', async () => {
    class Response { static json(body,options={}){ return {body,status:options.status||200}; } }
    let calls=0; let reconcile=0; let mailReconcile=0; let retry=false;
    const route=load('app/api/internal/emt-worker/route.ts',{
        'next/server':{NextResponse:Response}, '@/lib/firebase-admin':{getAdminDb:()=>({}),getAdminStorage:()=>({bucket:()=>({})})},
        '@/lib/emt-cloud-tasks':{getEmtQueueMode:()=> 'cloud',verifyEmtTaskCaller:async token=>token==='Bearer valid'},
        '@/lib/simulator-result-delivery':{reconcileSimulatorResultMail:async()=>{mailReconcile++;}},
        '@/lib/emt-analysis':{checkEmtAnalysisServiceHealth:async()=>{}},
        '@/lib/operations-health':{boundedTelemetry:promise=>promise,monitorOperationsWork:async(_db,_component,work)=>work(),monitorAnalysisProbe:async(_db,probe)=>probe(),emitOperationsEvent:()=>{}},
        '@/lib/operations-mail-health':{scanEducationMailAttention:async()=>({outcome:'success'})},
        '@/lib/emt-queue-policy':policy,
        '@/lib/emt-job-worker':{reconcileEmtJobs:async()=>{reconcile++},runQueuedEmtJob:async()=>{calls++;return retry?'retry':'done'}},
    });
    const request=(token,body)=>({headers:{get:()=>token},json:async()=>body});
    assert.equal((await route.POST(request('invalid',{jobId}))).status,403);
    assert.equal(calls,0);
    assert.equal((await route.POST(request('Bearer valid',{jobId:'invalid'}))).status,400);
    retry=true;
    assert.equal((await route.POST(request('Bearer valid',{jobId}))).status,503);
    retry=false;
    assert.equal((await route.POST(request('Bearer valid',{jobId}))).status,200);
    assert.equal((await route.POST(request('Bearer valid',{action:'reconcile'}))).status,200);
    assert.equal(reconcile,1);assert.equal(mailReconcile,1);
});

test('the existing EMT processor checkpoints analysis before report/log side effects and never rewrites its report on retry', async () => {
    const reports = new Map();
    let analyses = 0, writes = 0, logAttempts = 0, completedLogs = 0, deleted = 0, savedAnalysis;
    const bucket = { file: filePath => ({
        getMetadata: async () => {
            const report = reports.get(filePath);
            if (!report) throw { code: 404 };
            return [report];
        },
        save: async (_bytes, options) => {
            assert.equal(options.preconditionOpts.ifGenerationMatch, 0);
            writes++;
            reports.set(filePath, { generation: '1', metadata: options.metadata.metadata });
        },
    }) };
    const processor = load('lib/emt-processor.ts', {
        './training-cycle.ts': { withCycleWriteLease: async () => { throw Error('worker already holds lease'); } },
        '@/lib/firebase-admin': { getAdminDb: () => ({}), getAdminStorage: () => ({ bucket: () => bucket }) },
        '@/lib/emt-analysis': {
            analyzeVideoWithPython: async () => { analyses++; return analysis; },
            analyzeVideoWithPythonEMTL: async () => { throw Error('wrong analysis endpoint'); },
            createEvaluationReport: () => 'Fixture report',
        },
        '@/lib/instructor-utils': { findSimulatorResultRecipients: async () => [] },
        '@/lib/auth-server': { isAdminEmail: async () => false },
        '@/lib/emt-image-policy': imagePolicy,
        '@/lib/error-handler': errorHandler,
        '@/lib/owned-learning-log': {
            writeOwnedLearningLog: async () => {
                logAttempts++;
                if (logAttempts === 1) throw new Error('temporary log write failure');
                completedLogs++; return 'log/fixture';
            },
        },
        '@/lib/emt-report-access': { emtReportLink: path => 'report:' + path },
        '@/lib/private-upload': { submittedVideoLink: id => 'video:' + id, deleteUploadObject: async () => { deleted++; } },
    });
    const data = { videoPath: upload.path, upload, userEmail: upload.ownerEmail, position: 'F1',
        name: 'Fixture', hospital: 'Fixture', version: 'EMT', imageCount: 62,
        imageValidation: { count: 62, policyId: imagePolicy.EMT_IMAGE_POLICY_ID }, createdAt: new Date().toISOString() };
    const hooks = { saveAnalysis: async result => { savedAnalysis = result; },
        assertCurrent: async () => {}, progress: async () => {} };
    const first = await processor.processEmtJob(jobId, data, hooks);
    assert.equal(first.success, false);
    assert.equal(first.retryable, true);
    assert.equal(savedAnalysis.passed, true);
    assert.equal(writes, 1);
    assert.equal(deleted, 0);
    const second = await processor.processEmtJob(jobId, data, { ...hooks, checkpoint: savedAnalysis });
    assert.equal(second.success, true);
    assert.equal(second.analysisPassed, true);
    assert.equal(analyses, 1);
    assert.equal(writes, 1);
    assert.equal(completedLogs, 1);
    assert.equal(deleted, 0);
});

test('local direct dispatcher runs the same durable job without calling Cloud Tasks', async () => {
    const f = fixture();
    f.rows.set(jobId, { ...f.job(), queueMode:'local' });
    await f.dispatch();
    for (let i=0;i<20 && f.job().status !== 'completed';i++) await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.job().status,'completed');
    assert.equal(f.enqueueCalls,0);
    assert.equal(f.processorCalls,1);
});

test('latest job lookup cannot reveal another account and ignores pre-queue legacy jobs', async () => {
    class NextResponse { static json(body,options={}){return {body,status:options.status||200};} }
    const own = { ...policy.newEmtQueueFields('cycle','cloud'), userEmail:'own@example.test', status:'completed', createdAt:'2026-12-26T01:00:00Z' };
    const rows = [
        {id:'emt-other',data:()=>({...own,userEmail:'other@example.test',createdAt:'2026-12-26T02:00:00Z'})},
        {id:'emt-legacy',data:()=>({userEmail:'own@example.test',createdAt:'2026-12-26T03:00:00Z'})},
        {id:'emt-own',data:()=>own},
    ];
    const route=load('app/api/emt-job-status/route.ts',{
        'next/server':{NextResponse},
        '@/lib/api-auth':{requireUser:async()=>({email:'own@example.test',uid:'own'})},
        '@/lib/firebase-admin':{getAdminDb:()=>({collection:()=>({
            where:()=>({get:async()=>({docs:rows})}),
            doc:id=>({get:async()=>({exists:true,data:()=>rows.find(row=>row.id===id)?.data()})}),
        })})},
        '@/lib/emt-queue-policy':policy,
        '@/lib/instructor-utils':{findSimulatorResultRecipients:async()=>[]},
        '@/lib/simulator-result-mail':{getResultMailStatus:async()=>resultMail.mailStatus()},
        '@/lib/error-handler':errorHandler,
        '@/lib/training-cycle':cycle,
        '@/lib/emt-report-access':{EMT_REPORT_PREFIX:'report/',emtReportLink:path=>path,isEmtReportPath:()=>true},
    });
    const latest=await route.GET({url:'https://fixture.test/api/emt-job-status?latest=1'});
    assert.equal(latest.status,200);
    assert.equal(latest.body.jobId,'emt-own');
    const foreign=await route.GET({url:'https://fixture.test/api/emt-job-status?jobId=emt-other'});
    assert.equal(foreign.status,403);
});

test('actual Python adapter marks transport and temporary HTTP failures retryable, but invalid input and grading profiles permanent', async () => {
    for (const status of [400,403,408,429,500,503]) {
        const api = load('lib/emt-analysis.ts', { sharp:{}, 'fs/promises':{}, '@/lib/error-handler': errorHandler }, {
            process:{env:{EMT_ANALYSIS_SERVICE_URL:'https://fixture.test'}}, AbortController,
            fetch:async()=>({ok:false,status,statusText:'fixture',text:async()=>JSON.stringify({error:'fixture'})}),
        });
        const expected = status===408 || status===429 || status>=500;
        await assert.rejects(api.analyzeVideoWithPython('','',upload.path),error=>error.retryable===expected);
        await assert.rejects(api.analyzeVideoWithPythonEMTL(upload.path),error=>error.retryable===expected);
    }
});

test('pending jobs receive new generation-verified analysis ACLs, checkpoint retries do not reanalyze',async()=>{
    const f=fixture({dedicatedReaders:true,failAfterCheckpoint:true});
    assert.equal(await f.run(),'retry');
    assert.deepEqual(f.aclChecks,[upload.path]);
    assert.equal(await f.run(),'done');
    assert.deepEqual(f.aclChecks,[upload.path]);
    assert.equal(f.analysisCalls,1);
    assert.equal(f.job().result.analysisPassed,true);
});