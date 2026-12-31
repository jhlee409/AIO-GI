import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {readTrainingCycle,rosterAcademicYear} from './training-cycle.ts';
import {readAdministratorDirectory} from './auth-server.ts';
import {getRosterEmail,isRosterInactive} from './user-roster.ts';
import {isInstitutionHospital} from './institution-match.ts';
export interface EnrollmentSettings {enabled:boolean;institutions:string[];noLearners:string[]}
const settingsRef=(db:Firestore,id:string)=>db.doc('admin_jobs/training_enrollment/cycles/'+id);
export function validateEnrollmentSettings(value:unknown):EnrollmentSettings {
    const v=value as EnrollmentSettings;
    if(typeof v?.enabled!=='boolean'||!Array.isArray(v.institutions)||!Array.isArray(v.noLearners)||v.institutions.length>100||
        v.institutions.some(x=>typeof x!=='string'||!x.trim()||x.length>100)||v.noLearners.some(x=>!v.institutions.includes(x)))throw Error('참여 기관과 교육생 없음 설정을 확인해 주세요.');
    return {enabled:v.enabled,institutions:[...new Set(v.institutions.map(x=>x.trim()))],noLearners:[...new Set(v.noLearners)]};
}
export async function enrollmentPreview(db:Firestore,auth:Auth,now=new Date()) {
    const cycle=await readTrainingCycle(db),year=rosterAcademicYear(cycle,now);
    const ref=settingsRef(db,cycle.cycleId),saved=await ref.get();
    const settings:EnrollmentSettings=saved.exists?validateEnrollmentSettings(saved.data()):
        {enabled:false,institutions:(cycle.expectedInstitutions?.length?cycle.expectedInstitutions:undefined)??['AMC','세브란스병원','한림대성심병원'],noLearners:[]};
    const admins=await readAdministratorDirectory(db),administratorEmails=admins.map(x=>x.email.toLowerCase());
    const [users,patients]=await Promise.all([db.collection('users').get(),db.collection('patients').get()]);
    const authEmails=new Set<string>();let token:string|undefined;
    do {const result=await auth.listUsers(1000,token);for(const user of result.users)if(!user.disabled&&user.email)authEmails.add(user.email.toLowerCase());token=result.pageToken;}while(token);
    const ready=[...users.docs,...patients.docs].map(x=>x.data()).filter(row=>{
        const email=getRosterEmail(row).toLowerCase();
        return !administratorEmails.includes(email)&&!isRosterInactive(row)&&row.authPasswordPending!==true&&
            row._rosterAddedCycle===cycle.cycleId&&authEmails.has(email);
    });
    const institutions=settings.institutions.map(name=>({name,noLearners:settings.noLearners.includes(name),
        registered:ready.filter(row=>isInstitutionHospital(name,String(row['병원']||row.hospital||row['병원명']||''))).length}));
    const missing=institutions.filter(x=>!x.noLearners&&!x.registered).map(x=>x.name);
    const dueAt=Date.parse(String(year)+'-02-21T09:00:00+09:00');
    const eligible=cycle.enrollmentMode==='per-institution'&&['active','awaiting_roster'].includes(cycle.phase);
    return {cycleId:cycle.cycleId,year,settings,institutions,missing,recipients:admins.map(x=>x.email),eligible,
        dueAt:new Date(dueAt).toISOString(),due:eligible&&now.getTime()>=dueAt,
        subject:'[AIO-GI] '+year+' 기수 신규 명단 미등록 기관 안내',
        text:year+' 기수 명단 등록 마감(2월 20일 23:59, 한국 시간)이 지났습니다.\n미등록 기관: '+missing.join(', ')+'\n사용자 관리에서 신규 명단과 Firebase Auth 등록 결과를 확인해 주세요.\n올해 교육생이 없는 기관은 교육생 없음으로 지정해 주세요.'};
}
export async function saveEnrollmentSettings(db:Firestore,value:unknown) {
    const settings=validateEnrollmentSettings(value),cycle=await readTrainingCycle(db);
    await settingsRef(db,cycle.cycleId).set(settings);return settings;
}
export async function deliverEnrollmentReminder(db:Firestore,auth:Auth,send:(to:string,subject:string,text:string)=>Promise<void>,now=new Date()) {
    const preview=await enrollmentPreview(db,auth,now);
    if(!preview.settings.enabled||!preview.due||!preview.missing.length)return {sent:0,skipped:true};
    let sent=0;
    for(const recipient of preview.recipients) {
        const latest=await enrollmentPreview(db,auth,now);
        if(latest.cycleId!==preview.cycleId||!latest.settings.enabled||!latest.due||!latest.missing.length||!latest.recipients.includes(recipient))break;
        const id=createHash('sha256').update(latest.cycleId+':'+recipient).digest('hex');
        const ref=db.doc('admin_jobs/training_enrollment/deliveries/'+id);
        const claimed=await db.runTransaction(async tx=>{
            const existing=await tx.get(ref);if(existing.exists)return false;
            tx.create(ref,{cycleId:latest.cycleId,year:latest.year,state:'sending',at:now.toISOString()});return true;
        });
        if(!claimed)continue;
        try {
            const current=await enrollmentPreview(db,auth,now);
            if(current.cycleId!==latest.cycleId||!current.settings.enabled||!current.due||!current.recipients.includes(recipient)||!current.missing.length) {
                await ref.delete();continue;
            }
            await send(recipient,current.subject,current.text);await ref.update({state:'sent'});sent++;
        }
        catch {await ref.update({state:'uncertain'});/* SMTP ambiguity is never retried automatically. */}
    }
    return {sent,skipped:false};
}