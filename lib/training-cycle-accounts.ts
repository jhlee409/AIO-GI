import type { Auth } from 'firebase-admin/auth';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { readAdministratorDirectory } from './administrator-directory.ts';
import { withRosterSyncLease } from './roster-sync-lease.ts';
import { cleanRosterFields } from './roster-history.ts';
import { rosterJoiningInfo, type RosterJoiningInfo, getRosterEmail } from './user-roster.ts';

type Revision = { seconds: number; nanoseconds: number };
export interface ResetAccountPlan {
    schemaVersion: 1; protectedEmails: string[]; protectedUids: string[];
    accounts: Array<{ uid: string; email: string; createdAt: string }>;
    rows: Array<{ path: string; revision: Revision; email: string; fields: Record<string, unknown>; joining?:RosterJoiningInfo }>;
}
const key=(value:unknown)=>String(value??'').trim().toLowerCase();
async function accounts(auth:Auth) {
    const all=[]; let token:string|undefined;
    do { const page=await auth.listUsers(1000,token); all.push(...page.users);token=page.pageToken; } while(token);
    return all;
}
export async function captureResetAccountPlan(db:Firestore,auth:Auth):Promise<ResetAccountPlan> {
    const [admins,users,patients,all]=await Promise.all([readAdministratorDirectory(db),db.collection('users').get(),db.collection('patients').get(),accounts(auth)]);
    const protectedEmails=admins.map(x=>key(x.email)).sort();
    const protectedUids=all.filter(x=>protectedEmails.includes(key(x.email))).map(x=>x.uid).sort();
    if(!protectedEmails.length||protectedUids.length!==protectedEmails.length)throw Error('보호할 관리자 계정을 모두 확인하지 못했습니다.');
    return {schemaVersion:1,protectedEmails,protectedUids,
        accounts:all.map(x=>({uid:x.uid,email:key(x.email),createdAt:x.metadata.creationTime})),
        rows:[...users.docs,...patients.docs].map(doc=>{
            if(!doc.updateTime)throw Error('명단 버전을 확인하지 못했습니다.');
            const data=doc.data()??{};
            return {path:doc.ref.path,revision:{seconds:doc.updateTime.seconds,nanoseconds:doc.updateTime.nanoseconds},
                email:key(getRosterEmail(data)),fields:cleanRosterFields(data),joining:rosterJoiningInfo(data)};
        })};
}
export async function purgeResetAccounts(db:Firestore,auth:Auth,plan:ResetAccountPlan,assertOwned:()=>Promise<unknown>,validateOnly=false) {
    if(plan?.schemaVersion!==1||!Array.isArray(plan.accounts)||!Array.isArray(plan.rows)||!plan.protectedEmails?.length)throw Error('검증된 명단·계정 백업이 필요합니다.');
    if(plan.rows.some(row=>!/^(users|patients)\/[^/]+$/.test(row.path)||!Number.isInteger(row.revision?.seconds)||!Number.isInteger(row.revision?.nanoseconds)))throw Error('계정 정리 범위가 올바르지 않습니다.');
    return withRosterSyncLease(db,async(assertLease)=>{
        const assertCurrent=async()=>{await assertLease();await assertOwned();};
        await assertCurrent();
        const protectedEmails=(await readAdministratorDirectory(db)).map(x=>key(x.email)).sort();
        if(JSON.stringify(protectedEmails)!==JSON.stringify([...plan.protectedEmails].sort()))throw Error('관리자 목록이 백업 후 변경되었습니다.');
        const protectedUid=new Set(plan.protectedUids);
        const keep=(uid:string,email:string)=>protectedUid.has(uid)||protectedEmails.includes(key(email));
        const [liveUsers,livePatients,liveAuth]=await Promise.all([db.collection('users').get(),db.collection('patients').get(),accounts(auth)]);
        const rows=new Map(plan.rows.map(row=>[row.path,row]));
        const originalAuth=new Map(plan.accounts.map(row=>[row.uid,row]));
        const liveRows=[...liveUsers.docs,...livePatients.docs];
        for(const email of protectedEmails) {
            const original=plan.accounts.find(row=>row.email===email&&protectedUid.has(row.uid));
            const current=liveAuth.find(row=>row.uid===original?.uid&&key(row.email)===email);
            if(!original||!current||current.metadata.creationTime!==original.createdAt)throw Error('보호할 관리자 인증 계정이 백업 후 변경되었습니다.');
        }
        for(const doc of liveRows) {
            if(protectedEmails.includes(key(getRosterEmail(doc.data()))))continue;
            const original=rows.get(doc.ref.path);
            if(!original||doc.updateTime?.seconds!==original.revision.seconds||doc.updateTime?.nanoseconds!==original.revision.nanoseconds)throw Error('백업 후 명단이 변경되어 삭제를 중단했습니다.');
        }
        for(const user of liveAuth) {
            if(keep(user.uid,key(user.email)))continue;
            const original=originalAuth.get(user.uid);
            if(!original||key(user.email)!==original.email||user.metadata.creationTime!==original.createdAt)throw Error('백업 후 인증 계정이 변경되었습니다.');
        }
        if(validateOnly)return {deletedAccounts:0,deletedRows:0,protectedAdministrators:protectedEmails.length,institutions:[] as string[]};
        let deletedAccounts=0,deletedRows=0;
        for(const user of liveAuth) {
            if(keep(user.uid,key(user.email)))continue;
            await assertCurrent();
            const current=await auth.getUser(user.uid).catch(error=>{if(error.code==='auth/user-not-found')return null;throw error;});
            if(!current)continue;
            if(keep(current.uid,key(current.email))||key(current.email)!==originalAuth.get(user.uid)?.email)throw Error('인증 계정의 보호 상태가 변경되었습니다.');
            try {await auth.revokeRefreshTokens(user.uid);await auth.deleteUser(user.uid);}
            catch(error) {if((error as {code?:string}).code!=='auth/user-not-found')throw error;continue;}
            deletedAccounts++;
        }
        for(const doc of liveRows) {
            if(protectedEmails.includes(key(getRosterEmail(doc.data()))))continue;
            await assertCurrent();const version=rows.get(doc.ref.path)!.revision;
            await doc.ref.delete({lastUpdateTime:new Timestamp(version.seconds,version.nanoseconds)});deletedRows++;
        }
        const [remainingUsers,remainingPatients,remainingAuth]=await Promise.all([db.collection('users').get(),db.collection('patients').get(),accounts(auth)]);
        if([...remainingUsers.docs,...remainingPatients.docs].some(doc=>!protectedEmails.includes(key(getRosterEmail(doc.data()))))||
            remainingAuth.some(user=>!keep(user.uid,key(user.email))))throw Error('관리자 외 명단·인증 계정이 남아 있습니다.');
        return {deletedAccounts,deletedRows,protectedAdministrators:protectedEmails.length,institutions:[...new Set(plan.rows.filter(row=>!protectedEmails.includes(row.email)).map(row=>String(row.fields['병원']||row.fields.hospital||row.fields['병원명']||'')).filter(Boolean))]};
    });
}
export async function validateResetAccountPlan(db:Firestore,auth:Auth,plan:ResetAccountPlan,assertOwned:()=>Promise<unknown>) {
    await purgeResetAccounts(db,auth,plan,assertOwned,true);
}
