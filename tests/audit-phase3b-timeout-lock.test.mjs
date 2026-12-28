import test from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { NextRequest, NextResponse } from 'next/server.js';
import * as errorHandler from '../lib/error-handler.ts';
import * as automaticCleanup from '../lib/automatic-cleanup.ts';
import { createTrainingCycleHelper } from '../lib/training-cycle-helper.ts';

function readRepo(relPath) {
    return fs.readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');
}

function loadCleanupRoute(overrides = {}) {
    const source = readRepo('app/api/cleanup-emt-visualization/route.ts');
    const transpiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    vm.runInNewContext(transpiled, {
        exports,
        Date,
        console: { log() {}, info() {}, error() {}, warn() {} },
        process: { env: { CLEANUP_SECRET_TOKEN: 'cleanup-secret-fixture' } },
        require(id) {
            if (id === 'node:crypto') return crypto;
            if (id === 'next/server') return { NextResponse };
            if (id === '@/lib/error-handler') return errorHandler;
            if (Object.hasOwn(overrides, id)) return overrides[id];
            if (id === '@/lib/automatic-cleanup') return automaticCleanup;
            if (id === '@/lib/cleanup-scheduler-auth') return { verifyCleanupSchedulerCaller: async () => false };
            if (id === '@/lib/operations-health') return { recordOperationsHealth:async()=>{} };
            throw new Error(`Unexpected import: ${id}`);
        },
    });
    return exports;
}

test('Phase 3-B: cleanup-emt-visualization runs under withTrainingCycleWrite and blocks Storage access when cycle is paused', async () => {
    let storageCalls = 0;
    let leaseCalls = 0;
    const route = loadCleanupRoute({
        '@/lib/api-auth': {
            withTrainingCycleWrite: async () => {
                leaseCalls++;
                return NextResponse.json({ error: '교육주기 초기화가 진행 중입니다.', code: 'TRAINING_CYCLE_PAUSED' }, { status: 503 });
            },
        },
        '@/lib/firebase-admin': {
            getAdminStorage: () => {
                storageCalls++;
                throw new Error('Storage should not be touched while training cycle is paused');
            },
        },
    });

    const unauthorized = await route.GET(new NextRequest('http://localhost/api/cleanup-emt-visualization', {
        headers: { authorization: 'Bearer invalid' },
    }));
    assert.equal(unauthorized.status, 401);
    assert.equal(leaseCalls, 0);
    assert.equal(storageCalls, 0);

    const paused = await route.GET(new NextRequest('http://localhost/api/cleanup-emt-visualization', {
        headers: { authorization: 'Bearer cleanup-secret-fixture' },
    }));
    assert.equal(paused.status, 503);
    assert.equal(leaseCalls, 1);
    assert.equal(storageCalls, 0);
});

test('Phase 3-B: createTrainingCycleHelper supports direct Cloud Run SSR apiOrigin while enforcing appOrigin CORS and rejecting unapproved origins', async () => {
    assert.throws(
        () => createTrainingCycleHelper({
            appOrigin: 'https://amcgi-bulletin.web.app',
            apiOrigin: 'https://evil.example.com',
            db: {},
            bucket: {},
        }),
        /Unapproved API origin/
    );

    const requestedUrls = [];
    const server = createTrainingCycleHelper({
        destination: path.resolve('.local','test-cycle-backups'),
        appOrigin: 'https://amcgi-bulletin.web.app',
        apiOrigin: 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app',
        db: {},
        bucket: {},
        fetch: async (url) => {
            requestedUrls.push(String(url));
            return new Response(JSON.stringify({ viewerUid: 'admin-1', state: { phase: 'active', cycleId: '2026', resetId: '', label: '2026' } }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            });
        },
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    try {
        const healthRes = await fetch(`http://127.0.0.1:${port}/health`, {
            headers: { Origin: 'https://amcgi-bulletin.web.app' },
        });
        assert.equal(healthRes.status, 200);
        const health = await healthRes.json();
        assert.equal(health.appOrigin, 'https://amcgi-bulletin.web.app');
        assert.equal(health.apiOrigin, 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app');

        const statusRes = await fetch(`http://127.0.0.1:${port}/status`, {
            headers: {
                Origin: 'https://amcgi-bulletin.web.app',
                Authorization: 'Bearer admin-token',
            },
        });
        assert.equal(statusRes.status, 200);
        assert.deepEqual(requestedUrls, ['https://ssramcgibulletin-zgt3jh5alq-du.a.run.app/api/admin/training-cycle']);

        const badOrigin = await fetch(`http://127.0.0.1:${port}/health`, {
            headers: { Origin: 'https://ssramcgibulletin-zgt3jh5alq-du.a.run.app' },
        });
        assert.equal(badOrigin.status, 403);
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});

test('Phase 3-B: training cycle helper CLI and Cloud Scheduler scripts support direct Cloud Run SSR URL to bypass Hosting 60s timeout', () => {
    const helperCli = readRepo('scripts/training-cycle-helper.mjs');
    assert.match(helperCli, /--api-origin/);
    assert.match(helperCli, /TRAINING_CYCLE_API_ORIGIN/);

    for (const relPath of ['scripts/setup-cloud-scheduler.ps1', 'scripts/setup-cloud-scheduler.sh']) {
        const script = readRepo(relPath);
        assert.match(script, /gcloud run services describe/, `${relPath} should resolve direct Cloud Run SSR URL`);
        assert.match(script, /ssramcgibulletin/, `${relPath} should target ssramcgibulletin`);
        assert.match(script, /--attempt-deadline=300s/);
        assert.match(script, /--oidc-service-account-email/);
        assert.match(script, /education-cleanup-scheduler/);
    }
});
