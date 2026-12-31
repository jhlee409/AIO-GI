import { filterSubmittedVideos } from '@/lib/submitted-video-filters';
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { isAdminEmail } from '@/lib/auth-server';
import { getAdminDb,getAdminStorage } from '@/lib/firebase-admin';
import { listSubmittedVideos,resolveSubmittedVideo } from '@/lib/submitted-video-access';

const headers={'Cache-Control':'private, no-store'};
export async function GET(request:NextRequest){
    const access=await requireUser(request);
    if(access instanceof NextResponse)return access;
    try{
        const db=getAdminDb(),bucket=getAdminStorage().bucket(),admin=await isAdminEmail(access.email);
        const id=request.nextUrl.searchParams.get('video');
        if(!id) {
            const all=await listSubmittedVideos(db,bucket,access,admin);
            const hospital=(request.nextUrl.searchParams.get('hospital')||'').slice(0,200),name=(request.nextUrl.searchParams.get('name')||'').slice(0,200);
            const scoped=filterSubmittedVideos(all,admin?hospital:'',admin?name:'');
            return NextResponse.json({videos:scoped,role:admin?'admin':access.profile?.isInstructor?'instructor':'learner',
                hospital:access.profile?.hospital||'',institutions:admin?[...new Set(all.map(x=>x.hospital).filter(Boolean))].sort():[],
                names:admin?[...new Map(filterSubmittedVideos(all,hospital,'').map(x=>[x.ownerEmail||x.name,{value:x.ownerEmail||x.name,label:x.name||x.ownerEmail||'소유자 미확인'}])).values()]:[]},{headers});
        }
        const video=await resolveSubmittedVideo(db,bucket,access,admin,id);
        if(!video)return NextResponse.json({error:'조회할 수 있는 제출 영상이 없습니다.'},{status:404,headers});
        return NextResponse.json(video,{headers});
    }catch(error){
        if(Number((error as {code?:number}).code)===404)return NextResponse.json({error:'보관 기간이 지나 영상이 삭제되었습니다.'},{status:404,headers});
        return NextResponse.json({error:'제출 영상을 조회하지 못했습니다.'},{status:503,headers});
    }
}
