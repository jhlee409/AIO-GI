import type { Bucket, File } from '@google-cloud/storage';
import type { Firestore } from 'firebase-admin/firestore';
import type { ApiUser } from './api-auth';
import { canViewSubmittedVideo, legacyVideoId, privateVideoReadUrl, type UploadRecord } from './private-upload.ts';
import { isSubmissionVideoPath, UPLOAD_COLLECTION, validUploadId } from './private-upload-policy.ts';
import { VIDEO_UPLOAD_PATHS } from './video-upload-utils.ts';

type Owner = Pick<UploadRecord,'ownerUid'|'ownerEmail'|'hospital'> & {name?:string};
type LegacyEntry = { id:string; file:File; owners:Owner[] };
const emailKey=(s:unknown)=>String(s??'').trim().toLowerCase();
const field=(body:string,name:string)=>new RegExp('^'+name+':[ \t]*([^\r\n]+)','im').exec(body)?.[1]?.trim()||'';
function legacyLogPath(fileName:string,text:string,bucketName:string){
    const simulatorModule=/(?:^|-)(MT|SHT|LHT)(?:\.txt|\.log)?$/i.exec(fileName)?.[1]?.toUpperCase() as 'MT'|'SHT'|'LHT'|undefined;
    if(!simulatorModule||!field(text,'Action').toUpperCase().includes(simulatorModule+' VIDEO UPLOAD'))return '';
    const name=field(text,'File Name');
    if(!name||name.includes('/')||name.includes('\\')) return '';
    const path=VIDEO_UPLOAD_PATHS[simulatorModule]+'/'+name;
    if(!isSubmissionVideoPath(path))return '';
    try {
        const url=new URL(field(text,'Video URL'));
        const prefix='/v0/b/'+bucketName+'/o/';
        if(url.protocol!=='https:'||url.hostname!=='firebasestorage.googleapis.com'||!url.pathname.startsWith(prefix)||
            decodeURIComponent(url.pathname.slice(prefix.length))!==path)return '';
    }catch{return '';}
    return path;
}
/** Legacy objects must have evidence in server-written submission logs or EMT jobs.
 * A matching filename or editable Storage metadata alone is not ownership proof. */
async function readLegacyVideos(db:Firestore,bucket:Bucket){
    const groups=await Promise.all(Object.values(VIDEO_UPLOAD_PATHS).map(prefix=>bucket.getFiles({prefix:prefix+'/'})));
    const entries=new Map<string,LegacyEntry>();
    for(const file of groups.flatMap(([files])=>files)){
        if(!isSubmissionVideoPath(file.name)||file.metadata?.metadata?.aioUploadId)continue;
        entries.set(file.name,{id:legacyVideoId(file.name),file,owners:[]});
    }
    if(!entries.size)return [];
    const add=(path:string,owner:Owner)=>{
        if(owner.ownerEmail&&owner.hospital&&entries.has(path))entries.get(path)!.owners.push(owner);
    };
    const [logs,jobs]=await Promise.all([bucket.getFiles({prefix:'log/'}),db.collection('emtJobs').get()]);
    for(const file of logs[0]){
        if(!/(?:^|-)(MT|SHT|LHT)(?:\.txt|\.log)?$/i.test(file.name))continue;
        if(Number(file.metadata?.size)>64*1024)continue;
        try{
            const [raw]=await file.download();
            const text=raw.toString('utf8').replace(/^\uFEFF/,'');
            add(legacyLogPath(file.name,text,bucket.name),{ownerUid:'',ownerEmail:emailKey(field(text,'Email')),hospital:field(text,'Hospital'),name:field(text,'Name')});
        }catch{}
    }
    for(const doc of jobs.docs){
        const job=doc.data();
        if(job.status==='completed'&&job.result?.analysisPassed===true&&!job.upload){
            add(String(job.videoPath||''),{ownerUid:'',ownerEmail:emailKey(job.userEmail),hospital:String(job.hospital||'').trim(),name:String(job.name||job.userName||'')});
        }
    }
    return [...entries.values()];
}
function canReadLegacy(access:ApiUser,isAdmin:boolean,entry:LegacyEntry){
    // Conflicting historical records must never authorize one learner to access another's object.
    const emails=new Set(entry.owners.map(owner=>owner.ownerEmail));
    return isAdmin || (emails.size===1 && entry.owners.some(owner=>canViewSubmittedVideo(access,false,owner)));
}
export async function listSubmittedVideos(db:Firestore,bucket:Bucket,access:ApiUser,isAdmin:boolean){
    const [records,legacy]=await Promise.all([db.collection(UPLOAD_COLLECTION).where('state','==','submitted').get(),readLegacyVideos(db,bucket)]);
    const videos=[];
    for(const doc of records.docs){
        const record=doc.data() as UploadRecord;
        if(record.scope==='content'||!canViewSubmittedVideo(access,isAdmin,record))continue;
        const [exists]=await bucket.file(record.path).exists();
        if(exists)videos.push({id:record.id,fileName:record.path.split('/').at(-1),hospital:record.hospital,name:record.name||'',ownerEmail:record.ownerEmail,createdAt:new Date(record.createdAt).toISOString(),size:record.size});
    }
    for(const entry of legacy){
        if(!canReadLegacy(access,isAdmin,entry))continue;
        videos.push({id:entry.id,fileName:entry.file.name.split('/').at(-1),hospital:entry.owners[0]?.hospital||'',name:entry.owners[0]?.name||'',ownerEmail:entry.owners[0]?.ownerEmail||'',
            createdAt:entry.file.metadata?.timeCreated||'',size:Number(entry.file.metadata?.size)||0});
    }
    return videos.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
}
export async function resolveSubmittedVideo(db:Firestore,bucket:Bucket,access:ApiUser,isAdmin:boolean,id:string){
    if(validUploadId(id)){
        const record=(await db.collection(UPLOAD_COLLECTION).doc(id).get()).data() as UploadRecord|undefined;
        if(!record||!canViewSubmittedVideo(access,isAdmin,record)||record.state!=='submitted'||record.scope==='content')return null;
        return {url:await privateVideoReadUrl(bucket,record),fileName:record.path.split('/').at(-1)};
    }
    if(!/^[a-f0-9]{64}$/.test(id))return null;
    const legacy=(await readLegacyVideos(db,bucket)).find(entry=>entry.id===id);
    if(!legacy||!canReadLegacy(access,isAdmin,legacy))return null;
    const [meta]=await legacy.file.getMetadata();
    if(meta.metadata?.aioUploadId||!meta.generation)return null;
    const [url]=await legacy.file.getSignedUrl({version:'v4',action:'read',expires:Date.now()+30*60000,queryParams:{generation:String(meta.generation)}});
    return {url,fileName:legacy.file.name.split('/').at(-1)};
}
