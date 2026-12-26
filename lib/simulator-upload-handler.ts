import { NextRequest, NextResponse } from 'next/server';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { claimPrivateUpload, finishPrivateUpload, submittedVideoLink, UploadAccessError } from '@/lib/private-upload';
import { findSimulatorResultRecipients } from '@/lib/instructor-utils';
import { createLogFile } from '@/lib/log-utils';

export async function handleSimulatorUpload(request: NextRequest, type: 'MT'|'SHT'|'LHT') {
    const access=await requireUser(request);
    if(access instanceof NextResponse) return access;
    return withTrainingCycleWrite(async()=>{
        try {
            const {uploadId,userEmail}=await request.json();
            if(typeof userEmail!=='string'||userEmail.toLowerCase()!==access.email.toLowerCase()||!access.profile?.name||!access.profile.position||!access.profile.hospital)
                return NextResponse.json({error:'Upload identity does not match the signed-in user'},{status:403});
            const db=getAdminDb(),bucket=getAdminStorage().bucket();
            const record=await claimPrivateUpload(db,bucket,uploadId,access,type,'complete:'+uploadId);
            const {position,name,hospital}=access.profile;
            const fileName=record.path.split('/').at(-1)!;
            const videoUrl=submittedVideoLink(record.id);
            let instructors: Array<{email:string;name:string}>=[];
            try { instructors=await findSimulatorResultRecipients(access.email, access.profile); } catch { console.warn('Could not find instructors for video submission'); }
            let logPath:string;
            try {
                logPath=await createLogFile(position+'-'+name+'-'+type,{
                    position,name,hospital,email:access.email,
                    category:type==='LHT'?'Advanced course for F1':'Basic course',
                    ...(type==='LHT'?{section:'치료 내시경 기초'}:{}),
                    action:type+' Video Upload','Video URL':videoUrl,'File Name':fileName,
                    'File Size':(record.size/1024/1024).toFixed(2)+' MB','File Type':record.contentType,
                });
            }catch{
                return NextResponse.json({error:'완료 로그 저장에 실패했습니다. 잠시 후 다시 시도해주세요.'},{status:500});
            }
            const selfOnly = instructors.length === 1 && instructors[0].email === access.email.trim().toLowerCase();
            await finishPrivateUpload(db, record, true, selfOnly);
            return NextResponse.json({success:true,logPath,videoUrl,instructors,uploadId:record.id});
        }catch(error){
            const status=error instanceof UploadAccessError?error.status:500;
            return NextResponse.json({error:error instanceof UploadAccessError?error.message:'동영상 제출을 확인하지 못했습니다.'},{status});
        }
    });
}
