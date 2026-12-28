import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {settingsFile,validateDestination,readBackupSettings,writeBackupSettings,detectDefaultDestination} from '../scripts/workstation-settings.mjs';
import {assertNode,deploymentArgs,dependencyMismatches,versions,validateProjectEnvironment} from '../scripts/toolchain.mjs';
async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'aio-workstation-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;}
test('two PCs retain independent settings and shared code contains no destination',async t=>{
 const dir=await fixture(t);const a=settingsFile({LOCALAPPDATA:path.join(dir,'pc-a')}),b=settingsFile({LOCALAPPDATA:path.join(dir,'pc-b')});
 const first=path.join(dir,'OneDrive-A','成果'),second=path.join(dir,'OneDrive-B','results');
 await writeBackupSettings(first,a);await writeBackupSettings(second,b);
 assert.equal((await readBackupSettings(a)).destination,first);assert.equal((await readBackupSettings(b)).destination,second);
 await writeBackupSettings(path.join(dir,'third'),a);
 assert.equal((await readBackupSettings(b)).destination,second);
 const old=(await fs.readdir(path.dirname(a))).find(n=>n.includes('.previous-'));
 assert.equal(JSON.parse(await fs.readFile(path.join(path.dirname(a),old),'utf8')).destination,first);
 const shared=await fs.readFile(new URL('../lib/training-cycle-config.ts',import.meta.url),'utf8');
 assert.doesNotMatch(shared,/CYCLE_BACKUP_DESTINATION|C:\\\\Users/);
 await assert.rejects(fs.stat(first));await assert.rejects(fs.stat(second));
});
test('absolute per-PC folders are required and drive roots cannot be configured',()=>{
 for(const folder of ['relative', 'C:\\', '', 'C:\\backup\n'])assert.throws(()=>validateDestination(folder,'win32'));
 assert.equal(validateDestination(String.raw`D:\OneDrive\backup`,'win32'),String.raw`D:\OneDrive\backup`);
});
test('ambiguous OneDrive roots never silently select a destination',async t=>{
 const dir=await fixture(t),a=path.join(dir,'one'),b=path.join(dir,'two');
 for(const d of [a,b])await fs.mkdir(path.join(d,'REA_products','AIO-GI관련'),{recursive:true});
 await assert.rejects(detectDefaultDestination({OneDriveCommercial:a,OneDrive:b},dir),/임의 선택/);
 assert.equal(await detectDefaultDestination({OneDriveCommercial:a},dir),path.join(a,'REA_products','AIO-GI관련','년도별학습성과백업'));
});
test('version mismatch and foreign deployment scopes are blocked before network access',()=>{
 assertNode(versions.node);assert.throws(()=>assertNode('24.0.0'));
 assert.deepEqual(deploymentArgs('hosting',['--project','amcgi-bulletin','--debug']),['deploy','--only','hosting','--project','amcgi-bulletin','--debug']);
 for(const args of [['--project','other'],['--only','storage'],['--force']])assert.throws(()=>deploymentArgs('hosting',args));
});
test('a clean clone and stale dependencies are detected using the committed lock',async t=>{
 const dir=await fixture(t);
 await fs.writeFile(path.join(dir,'package.json'),JSON.stringify({dependencies:{demo:'1.0.0'}}));
 await fs.writeFile(path.join(dir,'package-lock.json'),JSON.stringify({packages:{'node_modules/demo':{version:'1.0.0'}}}));
 assert.deepEqual(await dependencyMismatches(dir),['demo']);
 await fs.mkdir(path.join(dir,'node_modules/demo'),{recursive:true});
 await fs.writeFile(path.join(dir,'node_modules/demo/package.json'),JSON.stringify({version:'2.0.0'}));
 assert.deepEqual(await dependencyMismatches(dir),['demo']);
 await fs.writeFile(path.join(dir,'node_modules/demo/package.json'),JSON.stringify({version:'1.0.0'}));
 assert.deepEqual(await dependencyMismatches(dir),[]);
});

test('missing or foreign Firebase environment is blocked without exposing credentials',()=>{
 assert.doesNotThrow(()=>validateProjectEnvironment({privateProject:'amcgi-bulletin',publicProject:'amcgi-bulletin'}));
 assert.throws(()=>validateProjectEnvironment({}));assert.throws(()=>validateProjectEnvironment({privateProject:'another',publicProject:'amcgi-bulletin'}));
});
