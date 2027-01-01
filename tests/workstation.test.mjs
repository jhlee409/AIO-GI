import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {settingsFile,validateDestination,readBackupSettings,writeBackupSettings,detectDefaultDestination} from '../scripts/workstation-settings.mjs';
import {assertNode,deploymentArgs,dependencyMismatches,versions,validateProjectEnvironment,inspectWorkstation,installedDependencyMismatches,ensureDevelopmentReady,ensureFirebaseCli} from '../scripts/toolchain.mjs';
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

// Automatic startup readiness uses fixtures and never connects to Firebase.
async function readyFixture(t) {
 const directory=await fixture(t),cliRoot=path.join(directory,'pc-tools'),file=path.join(directory,'pc-state.json');
 const pkg={dependencies:{demo:'1.0.0'},devDependencies:{'firebase-tools':versions.firebase}};
 const packages={'node_modules/demo':{version:'1.0.0'},'node_modules/firebase-tools':{version:versions.firebase},
  'node_modules/transitive':{version:'1.0.0',integrity:'fixture-v1'},'node_modules/other-os':{version:'1.0.0',optional:true}};
 await fs.writeFile(path.join(directory,'package.json'),JSON.stringify(pkg));
 await fs.writeFile(path.join(directory,'package-lock.json'),JSON.stringify({packages}));
 for(const [name,value] of Object.entries(packages)) {
  if(value.optional)continue;
  await fs.mkdir(path.join(directory,name),{recursive:true});
  await fs.writeFile(path.join(directory,name,'package.json'),JSON.stringify(value));
 }
 const installed={...packages};delete installed['node_modules/other-os'];
 await fs.writeFile(path.join(directory,'node_modules/.package-lock.json'),JSON.stringify({packages:installed}));
 await fs.mkdir(path.join(cliRoot,'node_modules/firebase-tools/lib/bin'),{recursive:true});
 await fs.writeFile(path.join(cliRoot,'node_modules/firebase-tools/package.json'),JSON.stringify({version:versions.firebase}));
 const state={node:versions.node,npm:versions.npm,firebase:versions.firebase,nodePath:path.join(cliRoot,'node.exe'),cliRoot,cli:path.join(cliRoot,'node_modules/firebase-tools/lib/bin/firebase.js')};
 await fs.writeFile(state.cli,'// fixture CLI');
 await fs.writeFile(file,JSON.stringify(state));
 const calls=[];
 const execute=(program,args)=>{calls.push([program,...args]);return args.length===1?'v'+versions.node+'\n':args[0]===state.cli?versions.firebase+'\n':versions.npm+'\n';};
 return {directory,file,state,calls,execute,packages};
}
test('automatic inspection accepts a ready PC and optional packages absent on this OS',async t=>{
 const f=await readyFixture(t),before=await fs.readFile(f.file,'utf8');
 const status=await inspectWorkstation(f);
 assert.equal(status.needsSetup,false);assert.equal(status.firstUse,false);
 assert.deepEqual(status.actual,status.expected);assert.equal(f.calls.length,3);
 assert.equal(await fs.readFile(f.file,'utf8'),before);
});
test('first-use state is detected without creating configuration or running executables',async t=>{
 const f=await readyFixture(t);await fs.unlink(f.file);
 const status=await inspectWorkstation(f);
 assert.equal(status.firstUse,true);assert.equal(status.needsSetup,true);assert.equal(f.calls.length,0);
 await assert.rejects(fs.stat(f.file));
});
test('malformed PC settings require repair and are preserved',async t=>{
 const f=await readyFixture(t);await fs.writeFile(f.file,'invalid-json');
 const status=await inspectWorkstation(f);
 assert.equal(status.firstUse,false);assert.ok(status.issues.includes('tools.invalid-settings'));
 assert.equal(await fs.readFile(f.file,'utf8'),'invalid-json');
});
test('changed committed tool contract is detected even when executables match',async t=>{
 const f=await readyFixture(t);await fs.writeFile(f.file,JSON.stringify({...f.state,npm:'0.0.0'}));
 const status=await inspectWorkstation(f);
 assert.equal(status.toolsReady,false);assert.equal(status.dependenciesReady,true);
 assert.ok(status.issues.includes('tools.version-contract'));
});
test('actual Node mismatch blocks use of npm and CLI from that runtime',async t=>{
 const f=await readyFixture(t);let calls=0;
 const status=await inspectWorkstation({...f,execute:()=>{calls++;return 'v20.0.0\n';}});
 assert.equal(status.actual.node,'20.0.0');assert.equal(calls,1);assert.equal(status.needsSetup,true);
});
test('actual npm and CLI mismatch each trigger preparation',async t=>{
 for(const component of ['npm','firebase']) {
  const f=await readyFixture(t);
  const status=await inspectWorkstation({...f,execute:(program,args)=>
   (component==='firebase'&&args[0]===f.state.cli)||(component==='npm'&&args.length===2&&args[0]!==f.state.cli)?'0.0.0\n':f.execute(program,args)});
  assert.equal(status.toolsReady,false);assert.ok(status.issues.includes('tools.'+component+'-version'));
 }
});
test('missing CLI installation is reported without network installation',async t=>{
 const f=await readyFixture(t);await fs.unlink(f.state.cli);
 const status=await inspectWorkstation(f);
 assert.ok(status.issues.includes('tools.firebase-unavailable'));assert.equal(status.needsSetup,true);
});
test('a changed transitive lock entry requires installation even if direct dependencies match',async t=>{
 const f=await readyFixture(t);
 f.packages['node_modules/transitive']={version:'2.0.0',integrity:'fixture-v2'};
 await fs.writeFile(path.join(f.directory,'package-lock.json'),JSON.stringify({packages:f.packages}));
 const status=await inspectWorkstation(f);
 assert.equal(status.toolsReady,true);assert.equal(status.dependenciesReady,false);
 assert.ok(status.dependencyMismatches.includes('node_modules/transitive'));
});
test('missing installed lock metadata is reported as incomplete preparation',async t=>{
 const f=await readyFixture(t);await fs.unlink(path.join(f.directory,'node_modules/.package-lock.json'));
 assert.ok((await installedDependencyMismatches(f.directory)).includes('installation-lock-metadata'));
});

test('development launch skips setup on an already ready workstation',async()=>{
 let repairs=0;
 await ensureDevelopmentReady({inspect:async()=>({needsSetup:false}),repair:async()=>{repairs++;}});
 assert.equal(repairs,0);
});
test('development launch repairs a stale transitive lock and rechecks before running',async t=>{
 const f=await readyFixture(t);
 f.packages['node_modules/transitive']={version:'2.0.0',integrity:'fixture-v2'};
 await fs.writeFile(path.join(f.directory,'package-lock.json'),JSON.stringify({packages:f.packages}));
 let repairs=0;
 await ensureDevelopmentReady({inspect:()=>inspectWorkstation(f),repair:async before=>{
  repairs++;assert.equal(before.toolsReady,true);assert.equal(before.dependenciesReady,false);
  const installed={...f.packages};delete installed['node_modules/other-os'];
  await fs.writeFile(path.join(f.directory,'node_modules/.package-lock.json'),JSON.stringify({packages:installed}));
 }});
 assert.equal(repairs,1);assert.equal((await inspectWorkstation(f)).needsSetup,false);
});
test('development launch blocks failed or incomplete preparation',async()=>{
 const inspect=async()=>({needsSetup:true});
 await assert.rejects(ensureDevelopmentReady({inspect,repair:async()=>{throw Error('setup failed');}}),/setup failed/);
 await assert.rejects(ensureDevelopmentReady({inspect,repair:async()=>{}}),/preparation incomplete/);
});


test('real npm dev and build entry points prepare a stale lock exactly when needed',{skip:process.platform!=='win32',timeout:60000},async t=>{
 const dir=await fixture(t),local=path.join(dir,'isolated-pc');
 const cliRoot=path.join(dir,'fake-cli'),cli=path.join(cliRoot,'node_modules/firebase-tools/lib/bin/firebase.js');
 const node=process.execPath,npm=path.join(path.dirname(node),'node_modules/npm/bin/npm-cli.js');
 if(process.versions.node!==versions.node || !await fs.stat(npm).catch(()=>null)){t.skip('Pinned Windows Node/npm required');return;}
 await fs.mkdir(path.join(dir,'scripts'),{recursive:true});await fs.mkdir(path.join(dir,'config'));
 for(const name of ['node.cmd','scripts/toolchain.mjs','scripts/workstation-settings.mjs','config/development-toolchain.json'])await fs.copyFile(new URL('../'+name,import.meta.url),path.join(dir,name));
 // Only synthetic packages and commands are used; no npm registry or operating service is contacted.
 const pkg={name:'aio-fixture',version:'1.0.0',scripts:{dev:'node scripts/toolchain.mjs task dev',build:'node scripts/toolchain.mjs task build'},dependencies:{demo:'1.0.0',next:'1.0.0'},devDependencies:{'firebase-tools':versions.firebase}};
 const packages={'node_modules/demo':{version:'1.0.0'},'node_modules/next':{version:'1.0.0'},'node_modules/firebase-tools':{version:versions.firebase},'node_modules/transitive':{version:'1.0.0',integrity:'fixture-old'}};
 await fs.writeFile(path.join(dir,'package.json'),JSON.stringify(pkg));
 for(const [name,value] of Object.entries(packages)){
  await fs.mkdir(path.join(dir,name),{recursive:true});await fs.writeFile(path.join(dir,name,'package.json'),JSON.stringify(value));
 }
 await fs.mkdir(path.dirname(cli),{recursive:true});
 await fs.writeFile(path.join(cliRoot,'node_modules/firebase-tools/package.json'),JSON.stringify({version:versions.firebase}));
 await fs.writeFile(cli,'console.log('+JSON.stringify(versions.firebase)+');');
 const state=path.join(local,'AIO-GI/toolchains');await fs.mkdir(state,{recursive:true});
 await fs.writeFile(path.join(state,'current.json'),JSON.stringify({node:versions.node,npm:versions.npm,firebase:versions.firebase,nodePath:node,cliRoot,cli}));
 await fs.writeFile(path.join(dir,'node_modules/.package-lock.json'),JSON.stringify({packages}));
 await fs.writeFile(path.join(dir,'scripts/next-dev.mjs'),"import fs from 'node:fs';fs.appendFileSync('events.txt','dev'+String.fromCharCode(10));");
 await fs.mkdir(path.join(dir,'node_modules/next/dist/bin'),{recursive:true});
 await fs.writeFile(path.join(dir,'node_modules/next/dist/bin/next'),"require('node:fs').appendFileSync('events.txt','build'+String.fromCharCode(10));");
 // The real preparation launcher is separately tested against menu, busy-helper and restoration behavior.
 await fs.writeFile(path.join(dir,'scripts/Start-AioGi.ps1'),"param([switch]$PrepareDevelopment)\nif (!$PrepareDevelopment) { exit 3 }\nif (Test-Path 'fail-preparation') { exit 7 }\n[IO.File]::AppendAllText((Join-Path (Get-Location) 'events.txt'), 'prepare'+[Environment]::NewLine)\nCopy-Item -LiteralPath 'package-lock.json' -Destination 'node_modules/.package-lock.json' -Force\nexit 0\n");
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!['PATH','LOCALAPPDATA'].includes(key.toUpperCase())));
 Object.assign(env,{LOCALAPPDATA:local,NO_UPDATE_NOTIFIER:'1',npm_config_update_notifier:'false',PATH:[path.dirname(node),path.join(process.env.SystemRoot,'System32'),path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0')].join(';')});
 const events=async()=>(await fs.readFile(path.join(dir,'events.txt'),'utf8')).trim().split(/\r?\n/);
 const writeLock=async version=>{packages['node_modules/transitive']={version,integrity:'fixture-'+version};await fs.writeFile(path.join(dir,'package-lock.json'),JSON.stringify({packages}));};
 const run=task=>spawnSync(node,[npm,'run',task],{cwd:dir,env,encoding:'utf8',windowsHide:true,timeout:25000});
 await writeLock('2.0.0');
 let result=run('dev');assert.equal(result.status,0,result.stderr+result.stdout);assert.deepEqual(await events(),['prepare','dev']);
 result=run('build');assert.equal(result.status,0,result.stderr+result.stdout);assert.deepEqual(await events(),['prepare','dev','build']);
 await writeLock('3.0.0');
 result=run('build');assert.equal(result.status,0,result.stderr+result.stdout);assert.deepEqual(await events(),['prepare','dev','build','prepare','build']);
 await writeLock('4.0.0');await fs.writeFile(path.join(dir,'fail-preparation'),'yes');
 result=run('dev');assert.notEqual(result.status,0);assert.deepEqual(await events(),['prepare','dev','build','prepare','build']);
});


async function fakePrivateCli(directory,usable=true) {
 const cli=path.join(directory,'node_modules/firebase-tools/lib/bin/firebase.js');
 await fs.mkdir(path.dirname(cli),{recursive:true});
 await fs.writeFile(path.join(directory,'node_modules/firebase-tools/package.json'),JSON.stringify({version:versions.firebase}));
 if(usable)await fs.writeFile(cli,'console.log('+JSON.stringify(versions.firebase)+');');
 return cli;
}
test('matching but incomplete private Firebase CLI is repaired before replacing the previous installation',async t=>{
 const dir=await fixture(t),cliRoot=path.join(dir,'firebase-'+versions.firebase);
 const expected=await fakePrivateCli(cliRoot,false);await fs.writeFile(path.join(cliRoot,'prior-marker'),'preserve');
 let installs=0;
 const cli=await ensureFirebaseCli(process.execPath,cliRoot,async staged=>{installs++;await fakePrivateCli(staged);});
 assert.equal(cli,expected);assert.equal(installs,1);assert.ok(await fs.stat(cli));
 const previous=(await fs.readdir(dir)).filter(name=>name.startsWith('firebase-'+versions.firebase+'-previous-'));
 assert.equal(previous.length,1);assert.equal(await fs.readFile(path.join(dir,previous[0],'prior-marker'),'utf8'),'preserve');
 assert.equal(await ensureFirebaseCli(process.execPath,cliRoot,async()=>{throw Error('already ready');}),cli);
});
test('failed private CLI preparation preserves the existing directory and remains retryable',async t=>{
 const dir=await fixture(t),cliRoot=path.join(dir,'firebase-'+versions.firebase);
 await fakePrivateCli(cliRoot,false);await fs.writeFile(path.join(cliRoot,'prior-marker'),'preserve');
 await assert.rejects(ensureFirebaseCli(process.execPath,cliRoot,async staged=>{await fakePrivateCli(staged,false);}),/Firebase CLI verification failed/);
 assert.equal(await fs.readFile(path.join(cliRoot,'prior-marker'),'utf8'),'preserve');
 const recovered=await ensureFirebaseCli(process.execPath,cliRoot,async staged=>{await fakePrivateCli(staged);});
 assert.ok(await fs.stat(recovered));
});
