import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { resultMailRef, mailStatus, resultFamily, type ResultFamily, type ResultMailRecord } from '@/lib/simulator-result-mail';
import { validUploadId } from '@/lib/private-upload-policy';
import { isValidEmtJobId } from '@/lib/emt-queue-policy';

/** Compatibility for older open browser tabs: status lookup only. No client subject,
 * body, recipient list or repeated request can create or send an email. */
export async function handleSimulatorResultMailStatus(request: NextRequest, module:ResultFamily) {
    const access=await requireUser(request);
    if(access instanceof NextResponse)return access;
    let body:{submissionId?:unknown};
    try{body=await request.json();}catch{return NextResponse.json({error:'Invalid request'},{status:400});}
    const id=body?.submissionId;
    if(typeof id!=='string'||!(module==='EMT'?isValidEmtJobId(id):validUploadId(id)))return NextResponse.json({error:'제출 번호가 필요합니다. 화면을 새로고침해 주세요.'},{status:400});
    try{
        const record=(await resultMailRef(getAdminDb(),module,id).get()).data() as ResultMailRecord|undefined;
        if(!record||resultFamily(record.module)!==module||record.submissionId!==id)return NextResponse.json({error:'발송 기록을 확인할 수 없습니다. 이전 결과를 자동 재발송하지 않습니다.'},{status:404});
        if(record.ownerEmail!==access.email.trim().toLowerCase()||(record.ownerUid&&record.ownerUid!==access.uid))return NextResponse.json({error:'Insufficient permissions'},{status:403});
        const notification=mailStatus(record);
        return NextResponse.json({success:true,notification,sentCount:notification.sentCount,message:'서버의 수행 결과 메일 상태입니다.'},{headers:{'Cache-Control':'no-store'}});
    }catch{return NextResponse.json({error:'발송 상태를 확인하지 못했습니다.'},{status:503});}
}
