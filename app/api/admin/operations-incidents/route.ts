import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { listOperationsIncidents, resolveOperationsIncident, validDecision } from '@/lib/operations-incidents';
import { readTrainingCycle, TrainingCyclePaused } from '@/lib/training-cycle';
import { readOperationsHealth } from '@/lib/operations-health';

export async function GET(request: NextRequest) {
    const actor=await requireAdmin(request);if(actor instanceof NextResponse)return actor;
    try{
        const db=getAdminDb();
        if(request.nextUrl.searchParams.get('healthOnly')==='1'){
            const [cycle,health]=await Promise.all([readTrainingCycle(db),readOperationsHealth(db)]);
            return NextResponse.json({cycleId:cycle.cycleId,phase:cycle.phase,health},{headers:{'Cache-Control':'private, no-store'}});
        }
        return NextResponse.json(await listOperationsIncidents(db),{headers:{'Cache-Control':'private, no-store'}});
    }
    catch{return NextResponse.json({error:'운영장애를 조회하지 못했습니다.'},{status:503});}
}

export async function POST(request:NextRequest) {
    const actor=await requireAdmin(request);if(actor instanceof NextResponse)return actor;
    const body:unknown=await request.json().catch(()=>null);
    if(!validDecision(body))return NextResponse.json({error:'처리 사유와 정확한 장애 정보를 확인하세요.'},{status:400});
    try{
        const changed=await resolveOperationsIncident(getAdminDb(),body,actor);
        return changed?NextResponse.json({success:true}):NextResponse.json({error:'상태가 변경되었거나 처리할 수 없는 건입니다. 새로고침 후 확인하세요.'},{status:409});
    }catch(error){return NextResponse.json({error:error instanceof TrainingCyclePaused?error.message:'처리 상태를 확인하지 못했습니다. 다시 조회하세요.'},{status:503});}
}
