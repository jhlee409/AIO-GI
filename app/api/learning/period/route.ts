import {NextRequest,NextResponse} from 'next/server';
import {requireUser} from '@/lib/api-auth';
import {getAdminDb} from '@/lib/firebase-admin';
import {readTrainingCycle,cohortLearningPeriod} from '@/lib/training-cycle';
export async function GET(request:NextRequest) {
    const access=await requireUser(request);if(access instanceof NextResponse)return access;
    try{return NextResponse.json({period:cohortLearningPeriod(await readTrainingCycle(getAdminDb()))},{headers:{'Cache-Control':'private, no-store'}});}
    catch{return NextResponse.json({error:'학습 기간을 확인하지 못했습니다.'},{status:503});}
}