import { NextRequest, NextResponse } from 'next/server';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { claimPrivateUpload, submittedVideoLink, UploadAccessError } from '@/lib/private-upload';
import { administratorRole, readAdministratorDirectory } from '@/lib/auth-server';
import { getEmtQueueMode } from '@/lib/emt-cloud-tasks';
import { finalizeSimulatorSubmission, noteSimulatorCompletionFailure, SimulatorSourceUnavailable } from '@/lib/simulator-submission';

export async function handleSimulatorUpload(request: NextRequest, type: 'MT'|'SHT'|'LHT') {
    const access=await requireUser(request);
    if(access instanceof NextResponse) return access;
    return withTrainingCycleWrite(async()=>{
        try {
            const {uploadId,userEmail}=await request.json();
            if(typeof userEmail!=='string'||userEmail.toLowerCase()!==access.email.toLowerCase()||!access.profile?.name||!access.profile.position||!access.profile.hospital)
                return NextResponse.json({error:'Upload identity does not match the signed-in user'},{status:403});
            const db=getAdminDb(),bucket=getAdminStorage().bucket();
            const selfOnly=administratorRole(await readAdministratorDirectory(db),access.email)==='admin';
            const {position,name,hospital}=access.profile;
            const record=await claimPrivateUpload(db,bucket,uploadId,access,type,'complete:'+uploadId,undefined,undefined,{mode:getEmtQueueMode(),requestedAt:new Date().toISOString(),position,name,hospital,selfOnly});
            try {
                const {logPath,notification}=await finalizeSimulatorSubmission(db,bucket,record.id);
                return NextResponse.json({success:true,logPath,videoUrl:submittedVideoLink(record.id),uploadId:record.id,notification});
            } catch (error) {
                await noteSimulatorCompletionFailure(db,record.id,error).catch(()=>undefined);
                if(error instanceof SimulatorSourceUnavailable)return NextResponse.json({error:'검증된 제출 영상을 찾을 수 없거나 변경되었습니다. 다시 제출해 주세요.'},{status:409});
                if (record.simulatorCompletion?.mode==='cloud' && record.simulatorWorkKey) {
                    return NextResponse.json({success:false,pending:true,videoUrl:submittedVideoLink(record.id),uploadId:record.id,message:'완료 로그를 서버에서 다시 저장합니다. 제출은 접수되었으며 수료는 기록 저장 후 인정됩니다.'},{status:202});
                }
                return NextResponse.json({error:'완료 로그 저장에 실패했습니다. 잠시 후 다시 시도해주세요.'},{status:500});
            }
        }catch(error){
            const status=error instanceof UploadAccessError?error.status:500;
            return NextResponse.json({error:error instanceof UploadAccessError?error.message:'동영상 제출을 확인하지 못했습니다.'},{status});
        }
    });
}
