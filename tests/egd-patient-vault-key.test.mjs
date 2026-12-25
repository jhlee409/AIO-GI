import assert from 'node:assert/strict';
import test from 'node:test';
import { patientVaultKey } from '../lib/egd-patient-vault-key.ts';
const vaultId='a'.repeat(32), other='b'.repeat(32);
const master=Buffer.alloc(32,19).toString('base64');
const valid={email:'admin@example.test',auth_time:1000,firebase:{sign_in_provider:'password'}};
const deps=(extra={})=>({verifyToken:async()=>valid,isAdministrator:async()=>true,readSecret:()=>master,now:()=>1001,...extra});
const request=(body={vaultId},token='test-token')=>new Request('https://example.test/api/admin/egd-patient-vault-key',{method:'POST',headers:token?{authorization:`Bearer ${token}`}:{},body:JSON.stringify(body)});
test('vault key requires a current authenticated administrator and fresh password authentication',async()=>{
    let secretReads=0;const readSecret=()=>{secretReads++;return master;};
    assert.equal((await patientVaultKey(request({vaultId},''),deps({readSecret}))).status,401);
    assert.equal((await patientVaultKey(request(),deps({verifyToken:async()=>{throw Error('revoked')},readSecret}))).status,401);
    assert.equal((await patientVaultKey(request(),deps({isAdministrator:async()=>false,readSecret}))).status,403);
    assert.equal((await patientVaultKey(request(),deps({verifyToken:async()=>({...valid,auth_time:600}),readSecret}))).status,401);
    assert.equal((await patientVaultKey(request(),deps({verifyToken:async()=>({...valid,firebase:{sign_in_provider:'custom'}}),readSecret}))).status,401);
    assert.equal(secretReads,0);
});
test('per-vault wrapping key remains stable across authorized administrators and different vaults have different keys',async()=>{
    const a=await patientVaultKey(request(),deps()), b=await patientVaultKey(request(),deps({verifyToken:async()=>({...valid,email:'second@example.test'})}));
    assert.equal(a.status,200);assert.match(a.headers.get('cache-control'),/no-store/);const initial=await a.json();
    assert.deepEqual(initial,await b.json());assert.equal(Buffer.from(initial.wrappingKey,'base64').length,32);
    const c=await patientVaultKey(request({vaultId:other}),deps());assert.notEqual(initial.wrappingKey,(await c.json()).wrappingKey);
    assert.notEqual(initial.wrappingKey,master);
});
test('rejects extra data, invalid identifier and unavailable wrapping master',async()=>{
    assert.equal((await patientVaultKey(request({vaultId,patientId:'synthetic'}),deps())).status,400);
    assert.equal((await patientVaultKey(request({vaultId:'not-a-vault'}),deps())).status,400);
    assert.equal((await patientVaultKey(request(),deps({readSecret:()=>undefined}))).status,503);
    assert.equal((await patientVaultKey(request(),deps({readSecret:()=> 'bad'}))).status,503);
});
