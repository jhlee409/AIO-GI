import {NextRequest,NextResponse} from 'next/server';
import {requireUser} from '@/lib/api-auth';
import {getAdminDb} from '@/lib/firebase-admin';
import {normalizeClientIncident} from '@/lib/client-incident-policy';
import {saveClientIncident} from '@/lib/operations-client-incidents';
const MAX_BYTES=4096;
async function body(request:NextRequest):Promise<unknown> {
    if(Number(request.headers.get('content-length'))>MAX_BYTES)throw Error('size');
    const reader=request.body?.getReader();if(!reader)return null;
    const chunks:Uint8Array[]=[];let size=0;
    try {while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>MAX_BYTES){await reader.cancel();throw Error('size');}chunks.push(part.value);}}
    finally{reader.releaseLock();}
    const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.byteLength;}
    try{return JSON.parse(new TextDecoder().decode(bytes));}catch{return null;}
}
export async function POST(request:NextRequest) {
    const headers={'Cache-Control':'private, no-store'};
    if(request.nextUrl.searchParams.get('readOnly')==='1')return NextResponse.json({error:'Read-only inspection'},{status:403,headers});
    const actor=await requireUser(request);if(actor instanceof NextResponse)return actor;
    if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return NextResponse.json({error:'JSON required'},{status:415,headers});
    let value:unknown;
    try{value=await body(request);}catch{return NextResponse.json({error:'Diagnostic request too large'},{status:413,headers});}
    const report=normalizeClientIncident(value);if(!report)return NextResponse.json({error:'Invalid diagnostic fields'},{status:400,headers});
    try{
        const result=await saveClientIncident(getAdminDb(),report,{uid:actor.uid,email:actor.email,name:actor.profile?.name??'',hospital:actor.profile?.hospital??'',position:actor.profile?.position??''});
        return result==='limited'?NextResponse.json({error:'Diagnostic rate limit'},{status:429,headers:{...headers,'Retry-After':'60'}}):NextResponse.json({accepted:true},{status:202,headers});
    }catch{return NextResponse.json({error:'Diagnostics temporarily unavailable'},{status:503,headers});}
}
