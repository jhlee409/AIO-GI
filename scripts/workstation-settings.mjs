import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
export function settingsFile(env=process.env, home=os.homedir()) {
    return path.join(env.LOCALAPPDATA || path.join(home,'.config'), 'AIO-GI','training-cycle.json');
}
export function validateDestination(value, platform=process.platform) {
    const p=platform==='win32'?path.win32:path.posix;
    if (typeof value!=='string' || /[\x00-\x1f]/.test(value) || !p.isAbsolute(value) || p.parse(value).root===p.resolve(value)) throw new Error('A dedicated absolute backup folder is required');
    return p.normalize(value);
}
export async function readBackupSettings(file=settingsFile()) {
    const value=JSON.parse(await fs.readFile(file,'utf8'));
    if (value.schemaVersion!==1) throw new Error('Unsupported PC backup settings');
    return {schemaVersion:1,destination:validateDestination(value.destination)};
}
export async function writeBackupSettings(destination,file=settingsFile()) {
    const value={schemaVersion:1,destination:validateDestination(destination)};
    await fs.mkdir(path.dirname(file),{recursive:true});
    const previous=await fs.readFile(file).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
    if(previous) await fs.writeFile(file+'.previous-'+randomUUID()+'.json',previous,{flag:'wx'});
    const temporary=file+'.'+randomUUID()+'.tmp';
    const handle=await fs.open(temporary,'wx');
    try {await handle.writeFile(JSON.stringify(value,null,2));await handle.sync();} finally {await handle.close();}
    await fs.rename(temporary,file);
    return value;
}
export async function detectDefaultDestination(env=process.env,home=os.homedir()) {
    const candidates=[env.OneDriveCommercial,env.OneDrive,path.join(home,'OneDrive - UOU')].filter(Boolean);
    const found=[];
    for(const base of new Set(candidates)) {
        const group=path.join(base,'REA_products','AIO-GI관련');
        if((await fs.stat(group).catch(()=>null))?.isDirectory()) found.push(path.join(group,'년도별학습성과백업'));
    }
    if(found.length!==1) throw new Error('백업 폴더를 --destination 전체경로로 지정해 주세요. OneDrive 위치를 임의 선택하지 않습니다.');
    return found[0];
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
    const args=process.argv.slice(2);
    if(args.length===1 && args[0]==='--show-base64') console.log(Buffer.from(JSON.stringify({file:settingsFile(),...await readBackupSettings()}),'utf8').toString('base64'));
    else if(args.length===1 && args[0]==='--show') console.log(JSON.stringify({file:settingsFile(),...await readBackupSettings()},null,2));
    else if(args.length===2 && args[0]==='--destination') console.log(JSON.stringify({file:settingsFile(),...await writeBackupSettings(args[1])},null,2));
    else throw new Error('Usage: npm run backup:configure -- --destination ABSOLUTE_FOLDER | --show');
}
