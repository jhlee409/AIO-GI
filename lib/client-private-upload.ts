import { authenticatedFetch } from '@/lib/client-authenticated-fetch';

export interface UploadSession { uploadId:string; uploadUrl:string; path:string; fileName:string; contentType:string }
export async function requestPrivateUpload(file:File, scope:string, media?:string):Promise<UploadSession>{
    const res=await authenticatedFetch('/api/private-upload',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({scope,media,fileName:file.name,fileSize:file.size,fileType:file.type})});
    const data=await res.json();
    if(!res.ok) throw new Error(data.error || '업로드 주소를 발급받지 못했습니다.');
    if(typeof data.uploadUrl!=='string' || !data.uploadUrl.startsWith('https://storage.googleapis.com/')) throw new Error('업로드 주소가 유효하지 않습니다.');
    return data;
}
export const uploadChunkSize=8*1024*1024;
type ChunkResult={status:number;range:string|null};
function sendChunk(url:string,body:Blob,contentRange:string,onProgress?:(loaded:number)=>void):Promise<ChunkResult>{
    return new Promise((resolve,reject)=>{
        const xhr=new XMLHttpRequest();
        xhr.open('PUT',url);
        xhr.setRequestHeader('Content-Range',contentRange);
        xhr.upload.onprogress=event=>onProgress?.(event.loaded);
        xhr.onload=()=>resolve({status:xhr.status,range:xhr.getResponseHeader('Range')});
        xhr.onerror=()=>reject(new Error('동영상 전송이 중단되었습니다.'));
        xhr.ontimeout=()=>reject(new Error('동영상 전송 시간이 초과되었습니다.'));
        xhr.timeout=120000;
        xhr.send(body);
    });
}
export function acknowledgedUploadBytes(range:string|null,total:number){
    const match=/^bytes=0-(\d+)$/.exec(range || '');
    const offset=match?Number(match[1])+1:0;
    if(!Number.isSafeInteger(offset)||offset<0||offset>total) throw new Error('업로드 진행 상태가 올바르지 않습니다.');
    return offset;
}
export async function uploadPrivateFile(session:UploadSession,file:File,onProgress?:(progress:number)=>void){
    let offset=0,failures=0;
    while(offset<file.size){
        const end=Math.min(offset+uploadChunkSize,file.size);
        try{
            const result=await sendChunk(session.uploadUrl,file.slice(offset,end),`bytes ${offset}-${end-1}/${file.size}`,loaded=>onProgress?.((offset+loaded)/file.size*100));
            if(result.status===200||result.status===201){onProgress?.(100);return;}
            if(result.status!==308) throw new Error('업로드 응답 오류 ('+result.status+')');
            const next=acknowledgedUploadBytes(result.range,file.size);
            if(next<=offset || next> end) throw new Error('업로드 위치를 다시 확인합니다.');
            offset=next;failures=0;onProgress?.(offset/file.size*100);
        }catch(error){
            if(++failures>3) throw error;
            await new Promise(resolve=>setTimeout(resolve,failures*500));
            let status:ChunkResult;
            try{status=await sendChunk(session.uploadUrl,new Blob([]),`bytes */${file.size}`);}
            catch{if(failures>=3)throw error;continue;}
            if(status.status===200||status.status===201){onProgress?.(100);return;}
            if(status.status!==308)throw error;
            offset=acknowledgedUploadBytes(status.range,file.size);
        }
    }
    throw new Error('업로드 완료를 확인하지 못했습니다.');
}
export async function cancelPrivateFile(session:UploadSession){
    // Cancel the bearer upload session as well as the authenticated server record.
    try{await fetch(session.uploadUrl,{method:'DELETE',signal:AbortSignal.timeout(5000)});}catch{}
    await authenticatedFetch('/api/private-upload',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({uploadId:session.uploadId})});
}
