import {NextRequest,NextResponse} from 'next/server';
import {verifyCleanupSchedulerCaller} from '@/lib/cleanup-scheduler-auth';
import {getAdminDb,getAdminAuth} from '@/lib/firebase-admin';
import {deliverEnrollmentReminder} from '@/lib/training-enrollment';
import nodemailer from 'nodemailer';
export async function POST(request:NextRequest) {
    if(!await verifyCleanupSchedulerCaller(request.headers.get('authorization')))return NextResponse.json({error:'Unauthorized'},{status:401});
    if(!process.env.K_SERVICE)return NextResponse.json({error:'Cloud scheduler runtime required'},{status:503});
    try {
        const send=async(to:string,subject:string,text:string)=>{
            const user=process.env.GMAIL_USER,pass=process.env.GMAIL_APP_PASSWORD;
            if(!user||!pass)throw Error('메일 설정이 필요합니다.');
            const transport=nodemailer.createTransport({service:'gmail',auth:{user,pass},connectionTimeout:15000,greetingTimeout:15000,socketTimeout:30000});
            try {const result=await transport.sendMail({from:user,to,subject,text});
                if(!result.accepted?.length||result.rejected?.length)throw Error('SMTP acceptance uncertain');
            }finally{transport.close();}
        };
        return NextResponse.json(await deliverEnrollmentReminder(getAdminDb(),getAdminAuth(),send));
    }catch{return NextResponse.json({error:'명단 마감 알림을 확인하지 못했습니다.'},{status:503});}
}