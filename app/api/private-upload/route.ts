import { NextRequest, NextResponse } from 'next/server';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { isAdminEmail } from '@/lib/auth-server';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { issuePrivateUpload, cancelPrivateUpload, UploadAccessError } from '@/lib/private-upload';

const headers = {'Cache-Control':'private, no-store'};
const errorResponse = (error: unknown) => error instanceof UploadAccessError
    ? NextResponse.json({error:error.message},{status:error.status,headers})
    : NextResponse.json({error:'업로드 요청을 처리하지 못했습니다. 다시 시도해주세요.'},{status:503,headers});
export async function POST(request: NextRequest) {
    try {
        const access=await requireUser(request);
        if(access instanceof NextResponse) return access;
        const body=await request.json();
        if(body.scope==='content'&&!await isAdminEmail(access.email)) return NextResponse.json({error:'관리자 권한이 필요합니다.'},{status:403,headers});
        const origin=request.headers.get('origin') || request.nextUrl.origin;
        if (!/^https:\/\/(?:amcgi-bulletin\.web\.app|amcgi-bulletin\.firebaseapp\.com)$/.test(origin) &&
            !(['localhost','127.0.0.1'].includes(request.nextUrl.hostname) && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin)))
            return NextResponse.json({error:'허용되지 않은 업로드 출처입니다.'},{status:403,headers});
        return await withTrainingCycleWrite(async()=>NextResponse.json(await issuePrivateUpload(getAdminDb(),getAdminStorage().bucket(),access,body,origin),{headers}));
    }catch(error){return errorResponse(error);}
}
export async function DELETE(request: NextRequest) {
    const access=await requireUser(request);
    if(access instanceof NextResponse) return access;
    try{
        const {uploadId}=await request.json();
        return await withTrainingCycleWrite(async()=>{
            await cancelPrivateUpload(getAdminDb(),getAdminStorage().bucket(),access,uploadId);
            return NextResponse.json({success:true},{headers});
        });
    }catch(error){return errorResponse(error);}
}
