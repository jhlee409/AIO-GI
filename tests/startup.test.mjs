import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const win=process.platform==='win32';
const powershell=win?path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'):'';
const ps7=win?spawnSync('pwsh.exe',['-NoProfile','-Command','$PSHOME'],{encoding:'utf8',windowsHide:true}):null;
const pwshHome=ps7?.status===0?ps7.stdout.trim():null;
const stub=String.raw`
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const action=process.argv[2],scenario=process.env.AIO_START_SCENARIO;
fs.appendFileSync(path.join(root,'events.txt'),action+'\n');
const expected=JSON.parse(fs.readFileSync(path.join(root,'config/development-toolchain.json'),'utf8'));
const hasTools=fs.existsSync(path.join(root,'.fixture-tools'));
const hasDeps=fs.existsSync(path.join(root,'.fixture-deps'));
const toolsReady=hasTools||['ready','dependencies','install-failure','helper-busy','helper-restore'].includes(scenario);
const dependenciesReady=hasDeps||['ready','mismatch'].includes(scenario);
if(action==='status'){
 console.log(JSON.stringify({schemaVersion:1,firstUse:!hasTools&&['fresh','setup-failure'].includes(scenario),toolsReady,dependenciesReady,needsSetup:!toolsReady||!dependenciesReady,
 expected,actual:{node:toolsReady?expected.node:'20.0.0',npm:toolsReady?expected.npm:'0.0.0',firebase:toolsReady?expected.firebase:'0.0.0'},issues:[],dependencyMismatches:dependenciesReady?[]:['fixture']}));
}else if(action==='setup'){
 if(scenario==='setup-failure')process.exit(7);
 fs.writeFileSync(path.join(root,'.fixture-tools'),'ready');
}else if(action==='install-dependencies'){
 if(['install-failure','helper-restore'].includes(scenario))process.exit(7);
 fs.writeFileSync(path.join(root,'.fixture-deps'),'ready');
}else if(action!=='check'){throw Error('Unexpected fixture action '+action);}
`;

async function fixture(t,scenario,{node=true,environment=true}={}) {
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'aio-startup-'));
 t.after(()=>fs.rm(temp,{recursive:true,force:true}));
 const directory=path.join(temp,'복사 & 공백 PC');
 await fs.mkdir(path.join(directory,'scripts'),{recursive:true});await fs.mkdir(path.join(directory,'config'));
 for(const name of ['scripts/Start-AioGi.ps1','config/development-toolchain.json','AIO-GI 시작.cmd'])await fs.copyFile(path.join(root,name),path.join(directory,name));
 await fs.writeFile(path.join(directory,'scripts/toolchain.mjs'),stub);
 if(environment)await fs.writeFile(path.join(directory,'.env.local'),'FIXTURE_ONLY=preserved\n');
 for(const [name,marker,code] of [['Stop-TrainingCycleHelper.ps1','stop',scenario==='helper-busy'?1:0],['Install-TrainingCycleHelper.ps1','restore',0]]){
  await fs.writeFile(path.join(directory,'scripts',name),`[IO.File]::AppendAllText((Join-Path $env:AIO_START_ROOT 'events.txt'), '${marker}'+[Environment]::NewLine)\nexit ${code}\n`);
 }
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!['PATH','PROGRAMFILES','LOCALAPPDATA'].includes(key.toUpperCase())));
 Object.assign(env,{LOCALAPPDATA:path.join(temp,'local'),PATH:[node?path.dirname(process.execPath):'',pwshHome??''].filter(Boolean).join(';'),AIO_START_ROOT:directory,AIO_START_SCENARIO:scenario,AIO_START_PROGRAMFILES:path.join(temp,'no-programs')});
 const command=String.raw`
$env:ProgramFiles=$env:AIO_START_PROGRAMFILES
function Get-ScheduledTask { if ($env:AIO_START_SCENARIO -like 'helper-*') { [PSCustomObject]@{State='Running'} } }
function Invoke-RestMethod { throw 'Fixture has no helper' }
function Start-Process { param([string]$FilePath,[object]$ArgumentList) [IO.File]::AppendAllText((Join-Path $env:AIO_START_ROOT 'events.txt'),'open:'+$FilePath+[Environment]::NewLine) }
& (Join-Path $env:AIO_START_ROOT 'scripts\Start-AioGi.ps1')
`;
 return {directory,env,command,events:async()=>await fs.readFile(path.join(directory,'events.txt'),'utf8').then(s=>s.trim().split(/\r?\n/)).catch(()=>[])};
}
function run(f,input,{check=false,prepare=false,expectedExit=0}={}){
 const args=['-NoProfile','-ExecutionPolicy','Bypass','-OutputFormat','Text','-EncodedCommand',Buffer.from(f.command.trimEnd()+(check?' -CheckOnly':prepare?' -PrepareDevelopment':''),'utf16le').toString('base64')];
 const result=spawnSync(powershell,args,{input,encoding:'utf8',env:f.env,cwd:f.directory,windowsHide:true,timeout:30000});
 assert.equal(result.status,expectedExit,result.error?.message??result.stderr+result.stdout);
 return check?JSON.parse(result.stdout):result.stdout;
}

test('Windows automatic first-run guidance', {skip:!win,timeout:120000},async t=>{
 await t.test('startup prompts a new PC without knowing a menu number',async t=>{
  const f=await fixture(t,'fresh');const out=run(f,'N\n0\n');
  assert.match(out,/준비 기록이 없습니다/);assert.match(out,/개발·배포를 담당하면 준비/);
  assert.deepEqual(await f.events(),['status']);
 });
 await t.test('ordinary site use can be selected directly without development installation',async t=>{
  const f=await fixture(t,'fresh');run(f,'S\n0\n');const events=await f.events();
  assert.deepEqual(events,['status','open:https://amcgi-bulletin.web.app']);
 });
 await t.test('menu and guidance work without any Node installation',async t=>{
  const f=await fixture(t,'fresh',{node:false});const out=run(f,'N\n0\n');
  assert.match(out,/미준비\/확인 필요/);assert.match(out,/자동 점검/);assert.deepEqual(await f.events(),[]);
 });
 await t.test('choosing preparation with no Node opens installation guidance only',async t=>{
  const f=await fixture(t,'fresh',{node:false});const out=run(f,'Y\n0\n');
  assert.match(out,/다시 실행/);const events=await f.events();assert.equal(events.length,1);assert.match(events[0],/^open:https:\/\/nodejs.org\/dist\//);
 });
 await t.test('ready PCs skip reinstallation and preserve existing environment files',async t=>{
  const f=await fixture(t,'ready');const out=run(f,'N\n0\n');
  assert.match(out,/재설치가 필요하지 않습니다/);assert.deepEqual(await f.events(),['status']);
  assert.equal(await fs.readFile(path.join(f.directory,'.env.local'),'utf8'),'FIXTURE_ONLY=preserved\n');
 });
 await t.test('invalid saved Node path does not prevent automatic guidance',async t=>{
  const f=await fixture(t,'ready');const folder=path.join(f.env.LOCALAPPDATA,'AIO-GI/toolchains');
  await fs.mkdir(folder,{recursive:true});await fs.writeFile(path.join(folder,'current.json'),JSON.stringify({nodePath:{invalid:true}}));
  const out=run(f,'N\n0\n');assert.match(out,/재설치가 필요하지 않습니다/);
  assert.deepEqual(await f.events(),['status']);
 });
 await t.test('automatic preparation performs setup and locked installation for a new PC',async t=>{
  const f=await fixture(t,'fresh');const out=run(f,'Y\nN\n0\n');
  const events=await f.events();assert.ok(events.includes('setup'));assert.ok(events.includes('install-dependencies'));assert.ok(events.includes('check'));
  assert.ok(events.indexOf('setup')<events.indexOf('install-dependencies'));assert.match(out,/준비 완료/);
 });
 await t.test('tool-only mismatch skips unnecessary dependency replacement',async t=>{
  const f=await fixture(t,'mismatch');const out=run(f,'Y\nN\n0\n');
  assert.match(out,/20.0.0/);const events=await f.events();assert.ok(events.includes('setup'));assert.ok(!events.includes('install-dependencies'));
 });
 await t.test('dependency-only mismatch skips tool reinstallation',async t=>{
  const f=await fixture(t,'dependencies');run(f,'Y\nN\n0\n');const events=await f.events();
  assert.ok(!events.includes('setup'));assert.ok(events.includes('install-dependencies'));
 });
 await t.test('failed setup stops subsequent installation and returns a retry instruction',async t=>{
  const f=await fixture(t,'setup-failure');const out=run(f,'Y\n0\n');const events=await f.events();
  assert.ok(events.includes('setup'));assert.ok(!events.includes('install-dependencies'));assert.match(out,/자동 점검부터 이어집니다/);
 });
 await t.test('missing environment is offered directly and may be skipped without creating it',async t=>{
  const f=await fixture(t,'ready',{environment:false});const out=run(f,'N\nN\n0\n');
  assert.match(out,/개발용 환경 파일이 없습니다/);await assert.rejects(fs.stat(path.join(f.directory,'.env.local')));
 });
 await t.test('CheckOnly returns full structured readiness without any installation prompts',async t=>{
  const f=await fixture(t,'mismatch');const status=run(f,'',{check:true});
  assert.equal(status.development.needsSetup,true);assert.equal(status.recordsChanged,false);assert.deepEqual(await f.events(),['status']);
 });
 await t.test('busy or foreign helper blocks dependency replacement',{skip:!pwshHome},async t=>{
  const f=await fixture(t,'helper-busy');run(f,'Y\n0\n');const events=await f.events();
  assert.ok(events.includes('stop'));assert.ok(!events.includes('install-dependencies'));assert.ok(!events.includes('restore'));
 });
 await t.test('idle helper is restored even when dependency installation fails',{skip:!pwshHome},async t=>{
  const f=await fixture(t,'helper-restore');run(f,'Y\n0\n');const events=await f.events();
  assert.ok(events.indexOf('stop')<events.indexOf('install-dependencies'));assert.ok(events.indexOf('restore')>events.indexOf('install-dependencies'));
 });
 await t.test('command-line preparation installs stale lock without prompting or opening a menu',async t=>{
  const f=await fixture(t,'dependencies');const output=run(f,'',{prepare:true});
  assert.match(output,/준비 완료/);assert.doesNotMatch(output,/준비할까요|============ AIO-GI 시작/);
  assert.deepEqual(await f.events(),['status','install-dependencies','check','status']);
 });
 await t.test('command-line preparation leaves a ready PC untouched',async t=>{
  const f=await fixture(t,'ready');run(f,'',{prepare:true});assert.deepEqual(await f.events(),['status']);
 });
 await t.test('command-line preparation fails safely for a busy helper',{skip:!pwshHome},async t=>{
  const f=await fixture(t,'helper-busy');run(f,'',{prepare:true,expectedExit:1});
  const events=await f.events();assert.ok(events.includes('stop'));assert.ok(!events.includes('install-dependencies'));assert.ok(!events.includes('restore'));
 });
 await t.test('command-line preparation restores an idle helper after an installation failure',{skip:!pwshHome},async t=>{
  const f=await fixture(t,'helper-restore');run(f,'',{prepare:true,expectedExit:1});
  const events=await f.events();assert.ok(events.indexOf('stop')<events.indexOf('install-dependencies'));assert.ok(events.indexOf('restore')>events.indexOf('install-dependencies'));
 });
});
