import { NextRequest,NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { readTrainingCycle } from '@/lib/training-cycle';
import { UPLOAD_COLLECTION } from '@/lib/private-upload-policy';
import { RESULT_MAIL_COLLECTION, mailStatus, resultWorkKey, type ResultMailRecord } from '@/lib/simulator-result-mail';

export async function GET(request:NextRequest){
    const access=await requireAdmin(request);
    if(access instanceof NextResponse)return access;
    try{
        const db=getAdminDb(),cycle=await readTrainingCycle(db);
        const [result,claims]=await Promise.all([db.collection(RESULT_MAIL_COLLECTION).where('cycleId','==',cycle.cycleId).get(),db.collection(UPLOAD_COLLECTION).where('simulatorWorkKey','==',resultWorkKey(cycle.cycleId,'cloud')).get()]);
        const records=result.docs.map(doc=>({id:doc.id,row:doc.data() as ResultMailRecord})).filter(item=>item.row.mode==='cloud');
        const summary={queued:0,sent:0,needs_review:0,submissionPending:claims.size};
        const attention=records.map(({id,row})=>({id,row,status:mailStatus(row)}));
        for(const {status} of attention){if(status.state==='queued'||status.state==='sent'||status.state==='needs_review')summary[status.state]++;}
        const items=attention.filter(item=>item.status.state==='queued'||item.status.state==='needs_review').sort((a,b)=>Number(b.status.state==='needs_review')-Number(a.status.state==='needs_review')||a.row.createdAt-b.row.createdAt).slice(0,30).map(({id,row,status})=>({id,module:row.module,name:row.name,hospital:row.hospital,createdAt:row.createdAt,status,
            recipients:row.recipients?.filter(r=>r.state!=='sent').map(r=>({email:r.email,state:r.state,reason:r.reason||''}))??[]}));
        return NextResponse.json({summary,items},{headers:{'Cache-Control':'private, no-store'}});
    }catch{return NextResponse.json({error:'수행 결과 메일 상태를 확인할 수 없습니다.'},{status:503});}
}
