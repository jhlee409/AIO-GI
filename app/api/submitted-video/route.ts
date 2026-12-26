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
        if(!id)return NextResponse.json({videos:await listSubmittedVideos(db,bucket,access,admin)},{headers});
        const video=await resolveSubmittedVideo(db,bucket,access,admin,id);
        if(!video)return NextResponse.json({error:'조회할 수 있는 제출 영상이 없습니다.'},{status:404,headers});
        return NextResponse.json(video,{headers});
    }catch(error){
        if(Number((error as {code?:number}).code)===404)return NextResponse.json({error:'보관 기간이 지나 영상이 삭제되었습니다.'},{status:404,headers});
        return NextResponse.json({error:'제출 영상을 조회하지 못했습니다.'},{status:503,headers});
    }
}
