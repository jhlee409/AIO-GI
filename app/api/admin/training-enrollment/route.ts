import {NextRequest,NextResponse} from 'next/server';
import {requireAdmin} from '@/lib/api-auth';
import {getAdminDb,getAdminAuth} from '@/lib/firebase-admin';
import {enrollmentPreview,saveEnrollmentSettings} from '@/lib/training-enrollment';
export async function GET(request:NextRequest) {
    const access=await requireAdmin(request);if(access instanceof NextResponse)return access;
    try{return NextResponse.json(await enrollmentPreview(getAdminDb(),getAdminAuth()),{headers:{'Cache-Control':'private, no-store'}});}
    catch{return NextResponse.json({error:'등록 현황을 확인하지 못했습니다.'},{status:503});}
}
export async function POST(request:NextRequest) {
    const access=await requireAdmin(request);if(access instanceof NextResponse)return access;
    try{return NextResponse.json({settings:await saveEnrollmentSettings(getAdminDb(),await request.json())});}
    catch(error){return NextResponse.json({error:error instanceof Error?error.message:'설정 저장 실패'},{status:400});}
}