import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { renderRuntimeProfile } from '../scripts/select-runtime-profile.mjs';

const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const config=JSON.parse(read('config/runtime-identities.json'));
const firebase=JSON.parse(read('firebase.json'));
const cloudbuild=read('python-server/cloudbuild.yaml');
const require=createRequire(import.meta.url);
const deploy=read('python-server/deploy.ps1');

test('all runtime profiles preserve hosting settings, secret bindings and analysis limits',()=>{
    const legacy=renderRuntimeProfile(config,firebase,cloudbuild,'legacy');
    const backend=legacy.firebase.hosting.find(item=>item.site===config.project).frameworksBackend;
    for(const profile of ['transition','separated']){
        const next=renderRuntimeProfile(config,firebase,cloudbuild,profile);
        assert.equal(next.config.profile,profile);
        assert.equal(next.webAccount,config.web);
        assert.equal(next.analysisAccount,config.analysis);
        const selected=next.firebase.hosting.find(item=>item.site===config.project).frameworksBackend;
        assert.equal(selected.serviceAccount,config.web);
        // Firebase SDK emits the runtime service account into the actual deploy manifest.
        assert.equal(require('firebase-functions/v2/https').onRequest(selected,()=>{}).__endpoint.serviceAccountEmail,config.web);
        const restored=renderRuntimeProfile(next.config,next.firebase,next.cloudbuild,'legacy');
        assert.deepEqual(restored.firebase,legacy.firebase);
        assert.equal(restored.cloudbuild,legacy.cloudbuild);
        assert.ok(next.cloudbuild.includes('_RUNTIME_SERVICE_ACCOUNT: '+config.analysis));
        assert.ok(!next.cloudbuild.includes("'--service-account'"));
        assert.ok(deploy.includes('--service-account $RUNTIME_SERVICE_ACCOUNT'));
        assert.ok(deploy.includes('gcloud.cmd builds submit'));
        assert.deepEqual(selected.secrets,backend.secrets);
    }
    assert.notEqual(config.web,config.analysis);
    assert.throws(()=>renderRuntimeProfile(config,firebase,cloudbuild,'unknown'));
});

test('default provisioning is an offline plan; analysis receives no ambient data permissions',t=>{
    const script=new URL('../scripts/setup-runtime-identities.ps1',import.meta.url);
    const command=spawnSync('pwsh',['-NoProfile','-NonInteractive','-Command','$PSVersionTable.PSVersion.Major'],{encoding:'utf8'}).status===0?'pwsh':process.platform==='win32'?'powershell.exe':'pwsh';
    const output=spawnSync(command,['-NoProfile','-NonInteractive','-File',decodeURIComponent(script.pathname).replace(/^\/(?=[A-Za-z]:)/,'' )],{encoding:'utf8'});
    if(output.error?.code==='ENOENT')return t.skip('PowerShell unavailable');
    assert.equal(output.status,0,output.stderr);
    const plan=JSON.parse(output.stdout);
    assert.equal(plan.dryRun,true);
    assert.equal(plan.deploy,false);
    assert.deepEqual(plan.createAccounts,[config.web,config.analysis]);
    assert.ok(plan.bindings.every(binding=>binding.member==='serviceAccount:'+config.web));
    const expected={
        project:3,bucket:1,queue:1,'service-account':2,'run-service':1,secret:2,
    };
    const counts={};
    for(const b of plan.bindings)counts[b.type]=(counts[b.type]??0)+1;
    assert.deepEqual(counts,expected);
    assert.deepEqual(plan.bindings.filter(b=>b.type==='secret').map(b=>b.resource),config.webSecrets);
    assert.equal(plan.bindings.find(b=>b.type==='run-service').resource,config.analysisService);
    assert.equal(plan.bindings.find(b=>b.type==='bucket').resource,'gs://'+config.bucket);
    assert.ok(!plan.bindings.some(b=>/roles\/(editor|owner|storage.admin|iam.serviceAccountTokenCreator)$/.test(b.role)));
    assert.equal(plan.customRoles.find(r=>r.id==='aioGiUrlSigner').permissions.join(','),'iam.serviceAccounts.signBlob');
    assert.equal(plan.customRoles.find(r=>r.id==='aioGiTaskCreate').permissions.join(','),'cloudtasks.tasks.create');
});
