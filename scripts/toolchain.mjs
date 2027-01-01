import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readBackupSettings, writeBackupSettings, detectDefaultDestination } from './workstation-settings.mjs';
export const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const versions=JSON.parse(syncFs.readFileSync(path.join(root,'config/development-toolchain.json'),'utf8'));
const home=path.join(process.env.LOCALAPPDATA || path.join(os.homedir(),'.local','share'),'AIO-GI','toolchains');
const stateFile=path.join(home,'current.json');
const hash=value=>createHash('sha256').update(value).digest('hex');
// The first Firebase CLI launch on Windows can be delayed by disk I/O and antivirus scanning.
const FIREBASE_VERSION_TIMEOUT_MS=45000;
export function assertNode(actual=process.versions.node) {
    if(actual!==versions.node) throw new Error(`Node.js ${versions.node} required (current ${actual}). Run npm run setup:pc.`);
}
export function deploymentArgs(mode,args=[]) {
    if(!['hosting','all'].includes(mode)) throw new Error('Unsupported deployment scope');
    const flags=[];
    for(let i=0;i<args.length;i++) {
        const arg=args[i];
        if(arg==='--project') { if(args[++i]!==versions.project) throw new Error('Incorrect Firebase project'); }
        else if(arg.startsWith('--project=')) { if(arg.slice(10)!==versions.project) throw new Error('Incorrect Firebase project'); }
        else if(['--debug','--non-interactive'].includes(arg)) flags.push(arg);
        else throw new Error('Unsupported deployment argument: '+arg);
    }
    return ['deploy',...(mode==='hosting'?['--only','hosting']:[]),'--project',versions.project,...flags];
}
export function validateProjectEnvironment(value) {
    const ids=[value.privateProject,value.publicProject].filter(Boolean);
    if(!ids.length || ids.some(id=>id!==versions.project)) throw Error('Firebase project environment is missing or differs from '+versions.project+'. Configure .env.local on this PC.');
}
async function checkProjectEnvironment(node) {
    const code="require('@next/env').loadEnvConfig(process.cwd(),false,{info(){},error(){}});console.log(JSON.stringify({privateProject:process.env.FIREBASE_PROJECT_ID,publicProject:process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID}));";
    validateProjectEnvironment(JSON.parse(execFileSync(node,['-e',code],{cwd:root,encoding:'utf8',windowsHide:true})));
}
export async function dependencyMismatches(directory=root) {
    const pkg=JSON.parse(await fs.readFile(path.join(directory,'package.json'),'utf8'));
    const lock=JSON.parse(await fs.readFile(path.join(directory,'package-lock.json'),'utf8'));
    const issues=[];
    for(const name of Object.keys({...pkg.dependencies,...pkg.devDependencies})) {
        const expected=lock.packages['node_modules/'+name]?.version;
        const actual=await fs.readFile(path.join(directory,'node_modules',name,'package.json'),'utf8').then(JSON.parse).catch(()=>null);
        if(!expected || expected!==actual?.version) issues.push(name);
    }
    return issues;
}

export async function installedDependencyMismatches(directory=root) {
    const issues=await dependencyMismatches(directory);
    try {
        const locked=JSON.parse(await fs.readFile(path.join(directory,'package-lock.json'),'utf8')).packages;
        const installed=JSON.parse(await fs.readFile(path.join(directory,'node_modules/.package-lock.json'),'utf8')).packages;
        if(!locked || !installed) throw Error('Missing lock metadata');
        for(const [name,value] of Object.entries(locked)) {
            if(name && !value.optional && !installed[name]) issues.push(name);
        }
        for(const [name,value] of Object.entries(installed)) {
            const expected=locked[name];
            if(!expected || expected.version!==value.version ||
                (expected.integrity && expected.integrity!==value.integrity)) issues.push(name);
        }
    } catch { issues.push('installation-lock-metadata'); }
    return [...new Set(issues)];
}
export async function inspectWorkstation({directory=root,file=stateFile,execute=execFileSync}={}) {
    const result={schemaVersion:1,firstUse:false,toolsReady:false,dependenciesReady:false,needsSetup:true,
        expected:{node:versions.node,npm:versions.npm,firebase:versions.firebase},
        actual:{node:null,npm:null,firebase:null},issues:[],dependencyMismatches:[]};
    let state;
    try { state=JSON.parse(await fs.readFile(file,'utf8')); }
    catch(error) {
        result.firstUse=error.code==='ENOENT';
        result.issues.push(result.firstUse?'tools.not-configured':'tools.invalid-settings');
    }
    if(state) {
        if(state.node!==versions.node || state.npm!==versions.npm || state.firebase!==versions.firebase) result.issues.push('tools.version-contract');
        const options={encoding:'utf8',windowsHide:true,timeout:15000,stdio:['ignore','pipe','pipe'],
            env:{...process.env,CI:'true',NO_UPDATE_NOTIFIER:'1'}};
        try { result.actual.node=execute(state.nodePath,['--version'],options).trim().replace(/^v/,''); }
        catch { result.issues.push('tools.node-unavailable'); }
        if(result.actual.node!==versions.node) result.issues.push('tools.node-version');
        if(result.actual.node===versions.node) {
            try { result.actual.npm=execute(state.nodePath,[npmPath(state.nodePath),'--version'],options).trim(); }
            catch { result.issues.push('tools.npm-unavailable'); }
            try {
                const pkg=JSON.parse(await fs.readFile(path.join(state.cliRoot,'node_modules/firebase-tools/package.json'),'utf8'));
                if(pkg.version!==versions.firebase || !syncFs.existsSync(state.cli)) throw Error('Invalid CLI installation');
                result.actual.firebase=execute(state.nodePath,[state.cli,'--version'],{...options,timeout:FIREBASE_VERSION_TIMEOUT_MS}).trim();
            } catch { result.issues.push('tools.firebase-unavailable'); }
        }
        if(result.actual.npm!==versions.npm) result.issues.push('tools.npm-version');
        if(result.actual.firebase!==versions.firebase) result.issues.push('tools.firebase-version');
        try {
            const pkg=JSON.parse(await fs.readFile(path.join(directory,'package.json'),'utf8'));
            if(pkg.devDependencies?.['firebase-tools']!==versions.firebase) result.issues.push('tools.project-contract');
        } catch { result.issues.push('tools.project-metadata'); }
    }
    try { result.dependencyMismatches=await installedDependencyMismatches(directory); }
    catch { result.dependencyMismatches=['project-lock-metadata']; }
    result.toolsReady=!!state && !result.issues.length;
    result.dependenciesReady=result.dependencyMismatches.length===0;
    if(!result.dependenciesReady) result.issues.push('dependencies.mismatch');
    result.needsSetup=!result.toolsReady || !result.dependenciesReady;
    return result;
}

const npmPath=node=>path.join(path.dirname(node),process.platform==='win32'?'node_modules/npm/bin/npm-cli.js':'../lib/node_modules/npm/bin/npm-cli.js');

// Leave room for the additional PATH entries npm inserts before invoking cmd.exe.
const WINDOWS_CHILD_PATH_BUDGET = 6000;
export function projectChildEnvironment(node, environment=process.env, cwd=root) {
    const env={...environment};
    const nodeDirectory=path.dirname(node);
    if(process.platform!=='win32') {
        env.PATH=[nodeDirectory,env.PATH].filter(Boolean).join(path.delimiter);
        return env;
    }

    const pathKeys=Object.keys(env).filter(key=>key.toUpperCase()==='PATH');
    const inherited=pathKeys.map(key=>env[key]).filter(Boolean).join(';');
    for(const key of pathKeys) delete env[key];
    const seen=new Set();
    const entries=[];
    for(const entry of [nodeDirectory,...inherited.split(';')]) {
        const directory=entry.trim().replace(/^"|"$/g,'');
        const key=directory.toLowerCase();
        if(directory && !seen.has(key)) { seen.add(key);entries.push(directory); }
    }
    if(entries.join(';').length<=WINDOWS_CHILD_PATH_BUDGET) {
        env.PATH=entries.join(';');
        return env;
    }

    // cmd.exe ignores an inherited variable longer than 8191 characters.
    // Compact only this project's child process; do not edit the user's PATH.
    const systemRoot=env.SystemRoot || env.SYSTEMROOT || env.WINDIR || 'C:\\Windows';
    const required=[nodeDirectory,path.join(cwd,'node_modules','.bin'),path.join(systemRoot,'System32'),systemRoot];
    const retained=[];
    const retainedKeys=new Set();
    for(const directory of [...required,...entries.filter(entry=>syncFs.existsSync(entry))]) {
        const key=directory.toLowerCase();
        if(!retainedKeys.has(key) && [...retained,directory].join(';').length<=WINDOWS_CHILD_PATH_BUDGET) {
            retainedKeys.add(key);retained.push(directory);
        }
    }
    env.PATH=retained.join(';');
    return env;
}

function run(node,args,options={}) {
    return new Promise((resolve,reject)=>{
        const env=projectChildEnvironment(node,{...process.env,CI:'true',NO_UPDATE_NOTIFIER:'1',npm_execpath:npmPath(node),npm_node_execpath:node,npm_config_user_agent:`npm/${versions.npm} node/v${versions.node} ${process.platform} ${process.arch}`,...options.env},options.cwd || root);
        const child=spawn(node,args,{cwd:root,stdio:'inherit',windowsHide:true,...options,env});
        child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error('Command exited with '+code)));
    });
}
export async function ensureNode() {
    const matchesNode = candidate => {
        try {
            return execFileSync(candidate,['--version'],{encoding:'utf8',windowsHide:true}).trim()==='v'+versions.node &&
                execFileSync(candidate,[npmPath(candidate),'--version'],{encoding:'utf8',windowsHide:true}).trim()===versions.npm;
        } catch { return false; }
    };
    if(process.versions.node===versions.node && matchesNode(process.execPath)) return process.execPath;
    const platform=process.platform,arch=process.arch;
    if(!['win32','linux','darwin'].includes(platform)||!['x64','arm64'].includes(arch)) throw new Error('Unsupported Node installation platform');
    const id=`node-v${versions.node}-${platform==='win32'?'win':platform}-${arch}`;
    const node=path.join(home,id,platform==='win32'?'node.exe':'bin/node');
    if(syncFs.existsSync(node) && matchesNode(node)) return node;
    const ext=platform==='win32'?'zip':platform==='darwin'?'tar.gz':'tar.xz',name=id+'.'+ext;
    const base=`https://nodejs.org/dist/v${versions.node}/`;
    const sums=await fetch(base+'SHASUMS256.txt').then(r=>{if(!r.ok)throw Error('Node checksum download failed');return r.text();});
    const expected=sums.split(/\r?\n/).find(line=>line.trim().endsWith('  '+name))?.split(/\s+/)[0];
    if(!expected || !/^[a-f0-9]{64}$/.test(expected)) throw new Error('Official Node checksum not found');
    const response=await fetch(base+name);if(!response.ok)throw Error('Node download failed');
    const body=Buffer.from(await response.arrayBuffer());if(hash(body)!==expected)throw Error('Node archive integrity failure');
    await fs.mkdir(home,{recursive:true});
    const staging=await fs.mkdtemp(path.join(home,'node-install-'));
    const archive=path.join(staging,name);
    await fs.writeFile(archive,body,{flag:'wx'});
    // Use the native ZIP API instead of the shell's potentially incompatible Archive module.
    if(platform==='win32') execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('${archive.replace(/'/g,"''")}','${staging.replace(/'/g,"''")}')`],{stdio:'inherit',windowsHide:true});
    else execFileSync('tar',['-xf',archive,'-C',staging],{stdio:'inherit'});
    const extracted=path.join(staging,id);
    const extractedNode=path.join(extracted,platform==='win32'?'node.exe':'bin/node');
    if(!matchesNode(extractedNode))throw Error('Node/npm version verification failed');
    const destination=path.join(home,id);
    const recovery=path.join(home,id+'-previous-'+randomUUID());
    const hadPrevious=syncFs.existsSync(destination);
    if(hadPrevious)await fs.rename(destination,recovery);
    try {await fs.rename(extracted,destination);} catch(error){if(hadPrevious)await fs.rename(recovery,destination);throw error;}
    // The verified runtime is ready; retain any older installation for recovery.
    await fs.unlink(archive);
    await fs.rmdir(staging);
    return node;
}
export async function loadToolchain() {
    const state=JSON.parse(await fs.readFile(stateFile,'utf8').catch(()=>{throw Error('Run npm run setup:pc first.');}));
    if(state.node!==versions.node || state.npm!==versions.npm || state.firebase!==versions.firebase)throw Error('Toolchain changed: run npm run setup:pc.');
    if(execFileSync(state.nodePath,['--version'],{encoding:'utf8',windowsHide:true}).trim()!=='v'+versions.node)throw Error('Pinned Node version mismatch');
    if(execFileSync(state.nodePath,[npmPath(state.nodePath),'--version'],{encoding:'utf8',windowsHide:true}).trim()!==versions.npm)throw Error('Pinned npm mismatch: run npm run setup:pc');
    if(JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8')).devDependencies['firebase-tools']!==versions.firebase)throw Error('Firebase CLI version contract differs from package.json');
    const pkg=JSON.parse(await fs.readFile(path.join(state.cliRoot,'node_modules/firebase-tools/package.json'),'utf8'));
    if(pkg.version!==versions.firebase)throw Error('Pinned Firebase CLI mismatch');
    return state;
}
const cliPath=directory=>path.join(directory,'node_modules/firebase-tools/lib/bin/firebase.js');
async function usableFirebaseCli(node,directory) {
    try {
        const pkg=JSON.parse(await fs.readFile(path.join(directory,'node_modules/firebase-tools/package.json'),'utf8'));
        if(pkg.version!==versions.firebase || !syncFs.existsSync(cliPath(directory)))return false;
        return execFileSync(node,[cliPath(directory),'--version'],{encoding:'utf8',windowsHide:true,timeout:FIREBASE_VERSION_TIMEOUT_MS,stdio:['ignore','pipe','pipe'],env:{...process.env,CI:'true',NO_UPDATE_NOTIFIER:'1'}}).trim()===versions.firebase;
    } catch { return false; }
}
export async function ensureFirebaseCli(node,cliRoot,install=directory=>run(node,[npmPath(node),'install','--prefix',directory,'--save-exact','--no-audit','--no-fund','firebase-tools@'+versions.firebase])) {
    if(await usableFirebaseCli(node,cliRoot))return cliPath(cliRoot);
    // A previous failed install can leave matching package metadata with missing files.
    // Verify a complete replacement before moving the existing private CLI directory.
    const parent=path.dirname(cliRoot);
    await fs.mkdir(parent,{recursive:true});
    const staged=await fs.mkdtemp(path.join(parent,'firebase-install-'));
    await install(staged);
    if(!await usableFirebaseCli(node,staged))throw Error('Firebase CLI verification failed');
    const recovery=cliRoot+'-previous-'+randomUUID();
    const hadPrevious=syncFs.existsSync(cliRoot);
    if(hadPrevious)await fs.rename(cliRoot,recovery);
    try {await fs.rename(staged,cliRoot);} catch(error){if(hadPrevious)await fs.rename(recovery,cliRoot);throw error;}
    return cliPath(cliRoot);
}
async function setup() {
    const node=await ensureNode(),cliRoot=path.join(home,'firebase-'+versions.firebase);
    const cli=await ensureFirebaseCli(node,cliRoot);
    if(execFileSync(node,[npmPath(node),'--version'],{encoding:'utf8',windowsHide:true}).trim()!==versions.npm)throw Error('Pinned npm mismatch');
    await fs.writeFile(stateFile,JSON.stringify({node:versions.node,npm:versions.npm,firebase:versions.firebase,nodePath:node,cliRoot,cli},null,2));
    try {await readBackupSettings();} catch(error) {
        if(error.code!=='ENOENT')throw error;
        try { await writeBackupSettings(await detectDefaultDestination()); } catch { console.log('PC backup folder is not configured; use npm run backup:configure before installing the helper. Development/deployment tools are ready.'); }
    }
    console.log('PC toolchain and backup settings are ready. No backup or reset was run.');
}
function assertNoActiveProjectProcesses() {
    if(process.platform==='win32') {
        const script=`Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ProcessId -ne ${process.pid} -and ($_.CommandLine -like '*${root.replace(/'/g,"''")}*' -and $_.CommandLine -notlike '*toolchain.mjs*' -or $_.CommandLine -match 'next(-dev| dev| start)') } | Select-Object -ExpandProperty ProcessId`;
        const active=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true}).trim();
        if(active)throw Error('Close the project server/helper normally before dependency replacement. Active PIDs: '+active);
    }
}
async function installDependencies() {
    const tools=await loadToolchain();
    assertNoActiveProjectProcesses();
    const privateRoot=path.join(root,'.local');await fs.mkdir(privateRoot,{recursive:true});
    if((await fs.lstat(privateRoot)).isSymbolicLink())throw Error('Private staging must not be a junction or symlink');
    const staging=path.join(privateRoot,'dependency-staging-'+randomUUID());await fs.mkdir(staging);
    const inputs=['package.json','package-lock.json','.npmrc'];
    for(const name of inputs) if(syncFs.existsSync(path.join(root,name)))await fs.copyFile(path.join(root,name),path.join(staging,name));
    await run(tools.nodePath,[npmPath(tools.nodePath),'ci','--prefix',staging,'--include=dev','--no-audit','--no-fund'],{cwd:staging});
    if((await installedDependencyMismatches(staging)).length)throw Error('Staged dependencies do not match the lock');
    for(const name of inputs) {
        const currentFile=path.join(root,name),stagedFile=path.join(staging,name);
        if(syncFs.existsSync(currentFile)!==syncFs.existsSync(stagedFile) ||
            (syncFs.existsSync(currentFile) && !(await fs.readFile(currentFile)).equals(await fs.readFile(stagedFile)))) {
            throw Error('Project dependency files changed during preparation. Run the command again.');
        }
    }
    assertNoActiveProjectProcesses();
    const current=path.join(root,'node_modules'),recovery=path.join(root,'.local','dependency-recovery-'+randomUUID());
    if((await fs.lstat(current).catch(()=>null))?.isSymbolicLink())throw Error('Refusing to replace a linked dependency tree');
    if(!recovery.startsWith(root+path.sep))throw Error('Unsafe recovery path');
    const hadOld=syncFs.existsSync(current);
    if(hadOld)await fs.rename(current,recovery);
    try {await fs.rename(path.join(staging,'node_modules'),current);} catch(error){if(hadOld)await fs.rename(recovery,current);throw error;}
    console.log('Installed locked dependencies; previous tree preserved at '+(hadOld?recovery:'none'));
}
async function repairDevelopment(before) {
    if(process.platform==='win32') {
        const powershell=path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
        // Share the startup menu's guarded maintenance and helper restoration path.
        execFileSync(powershell,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(root,'scripts/Start-AioGi.ps1'),'-PrepareDevelopment'],{cwd:root,stdio:'inherit',windowsHide:true});
    } else {
        if(!before.toolsReady)await setup();
        if(!before.dependenciesReady)await installDependencies();
    }
}
export async function ensureDevelopmentReady({inspect=inspectWorkstation,repair=repairDevelopment}={}) {
    const before=await inspect();
    if(!before.needsSetup)return;
    console.log('AIO-GI: preparing the required development toolchain and locked dependencies.');
    await repair(before);
    if((await inspect()).needsSetup)throw Error('Development preparation incomplete; retry after resolving the reported error.');
}
export async function main(action,args) {
    if(action==='status') {console.log(JSON.stringify(await inspectWorkstation()));return;}
    if(action==='setup') {await setup();return;}
    if(action==='install-dependencies') {await installDependencies();return;}
    if(action==='check-node') {assertNode();return;}
    if(action==='task' && ['dev','build'].includes(args[0]))await ensureDevelopmentReady();
    const tools=await loadToolchain();
    if(action==='node-path-base64') {console.log(Buffer.from(tools.nodePath,'utf8').toString('base64'));return;}
    if(action==='node-path') {console.log(tools.nodePath);return;}
    if(action==='check') {const issues=await installedDependencyMismatches();console.log(JSON.stringify({node:tools.node,npm:tools.npm,firebase:tools.firebase,dependencyMismatches:issues,backup:await readBackupSettings().catch(error=>{if(error.code!=='ENOENT')throw error;return {configured:false};})},null,2));if(issues.length)throw Error('Run npm run setup:dependencies with the server/helper stopped.');return;}
    if(action==='task') {
        const task=args.shift();
        const tasks={dev:['scripts/next-dev.mjs'],build:['node_modules/next/dist/bin/next','build'],start:['node_modules/next/dist/bin/next','start'],test:['--experimental-strip-types','--test'],typecheck:['node_modules/typescript/bin/tsc','--noEmit','--incremental','false','--pretty','false'],lint:['node_modules/eslint/bin/eslint.js','app','components','lib','types']};
        if(!tasks[task]) throw Error('Unknown project task');
        const issues=await installedDependencyMismatches();if(issues.length)throw Error('Dependencies differ from lock: '+issues.join(', ')+'. Run npm run setup:dependencies.');
        await run(tools.nodePath,[...tasks[task],...args],{env:{NODE_OPTIONS:'--max-old-space-size='+(task==='build'?'8192':'4096')}});return;
    }
    if(action==='firebase') {if(!['login','login:list','projects:list','--version'].includes(args[0]))throw Error('Use npm run deploy for deployments.');await run(tools.nodePath,[tools.cli,...args]);return;}
    if(action==='hosting'||action==='all') {
        const issues=await installedDependencyMismatches();if(issues.length)throw Error('Dependencies differ from lock: '+issues.join(', ')+'. Run npm run setup:dependencies with server/helper stopped.');
        await checkProjectEnvironment(tools.nodePath);
        await run(tools.nodePath,[path.join(root,'node_modules/firebase-tools/lib/bin/firebase.js'),...deploymentArgs(action,args)],{env:{FUNCTIONS_DISCOVERY_TIMEOUT:'120',FIREBASE_FUNCTIONS_DISCOVERY_OUTPUT_PATH:'true'}});return;
    }
    throw Error('Unknown toolchain action');
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv[2],process.argv.slice(3)).catch(error=>{console.error(error.message);process.exitCode=1;});
