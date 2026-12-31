import {rosterJoiningInfo,joiningSourceLabel,type RosterJoiningInfo,getRosterEmail} from './user-roster.ts';
import {archiveYear,uniqueArchivePeople,createArchiveCsv,filterArchiveRows,selectArchiveReport,type ArchivePerson} from './archive-csv.ts';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {readVerifiedCycleSnapshot} from './training-cycle-backup.ts';
import {ARCHIVE_KINDS,type ArchiveKind,type ArchiveRow,type ArchiveSummary,type ArchiveView} from './training-cycle-archive-types.ts';
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
async function rootFolder(destination:string) {
    if(!path.isAbsolute(destination)||path.parse(destination).root===path.resolve(destination))throw Error('이 PC의 전용 백업 폴더를 설정해 주세요.');
    const root=path.resolve(destination);
    const info=await fs.lstat(root).catch(()=>null);
    if(!info?.isDirectory()||info.isSymbolicLink())throw Error('이 PC에 백업 폴더가 없습니다. PC별 경로와 OneDrive 동기화를 확인해 주세요.');
    return fs.realpath(root);
}
async function folders(destination:string) {
    const root=await rootFolder(destination),result=[];
    for(const entry of await fs.readdir(root,{withFileTypes:true})) {
        if(!entry.isDirectory()||entry.isSymbolicLink())continue;
        const folder=path.join(root,entry.name);
        if(await fs.realpath(folder)!==folder)continue;
        try {
            const raw=await fs.readFile(path.join(folder,'manifest.json'));
            const receipt=JSON.parse(await fs.readFile(path.join(folder,'백업검증완료.json'),'utf8'));
            const manifest=JSON.parse(raw.toString('utf8'));
            if(hash(raw)!==receipt.manifestSha256)throw Error('백업 목록의 검증 지문이 다릅니다.');
            result.push({folder,sha:receipt.manifestSha256,summary:{id:hash(entry.name),label:String(manifest.label),createdAt:String(manifest.createdAt),cycleId:String(manifest.cycleId),records:manifest.entries.length,year:archiveYear(manifest.label)} as ArchiveSummary});
        } catch(error) {
            if((error as NodeJS.ErrnoException).code==='ENOENT') {
                if(await fs.stat(path.join(folder,'manifest.json')).catch(()=>null))throw Error('백업 동기화가 끝나지 않았거나 검증 증명이 없는 폴더가 있습니다: '+entry.name);
                continue;
            }
            throw error;
        }
    }
    return result.sort((a,b)=>b.summary.createdAt.localeCompare(a.summary.createdAt));
}
export async function listCycleArchives(destination:string) {return (await folders(destination)).map(x=>x.summary);}
async function selected(destination:string,id:string) {
    if(!/^[a-f0-9]{64}$/.test(id))throw Error('백업 선택을 확인해 주세요.');
    const archive=(await folders(destination)).find(x=>x.summary.id===id);
    if(!archive)throw Error('이 PC에서 선택한 백업을 찾지 못했습니다. OneDrive 동기화를 확인해 주세요.');
    return {archive,snapshot:await readVerifiedCycleSnapshot(archive.folder,archive.sha)};
}
function safe(value:unknown):unknown {
    if(typeof value==='bigint')return String(value);
    if(value&&typeof value==='object') {
        if('toDate' in value&&typeof value.toDate==='function')return value.toDate().toISOString();
        if(Array.isArray(value))return value.map(safe);
        return Object.fromEntries(Object.entries(value).filter(([key])=>!/password|비밀번호|authorization|token|secret|api.?key/i.test(key)).map(([key,item])=>[key,safe(item)]));
    }
    if(typeof value==='string')return value.replace(/^.*(?:password|비밀번호|authorization|access.?token|refresh.?token|secret|api.?key)\s*[:=].*$/gim,'[인증 항목 생략]').replace(/https?:\/\/\S+/g,'[자료 주소 생략]');
    return value;
}
const field=(text:string,name:string)=>new RegExp('^'+name+':[ \\t]*([^\\r\\n]+)','im').exec(text)?.[1]?.trim()||'';
async function loadCycleArchive(destination:string,id:string,kind:ArchiveKind,page=0,institution='',query='',position='',allRecords=false):Promise<ArchiveView> {
    if(!Object.hasOwn(ARCHIVE_KINDS,kind)||!Number.isSafeInteger(page)||page<0||page>100000)throw Error('조회 조건을 확인해 주세요.');
    const {archive,snapshot}=await selected(destination,id);
    const identities=(snapshot.identities??{}) as {learners?:Array<{email:string;name:string;hospital:string;position?:string;joining?:RosterJoiningInfo}>,accounts?:Record<string,string>;rosterYear?:number;resetAccounts?:{rows?:Array<{fields:Record<string,unknown>;email?:string;joining?:RosterJoiningInfo}>}};
    const input=snapshot.report.backupContext as {applicability?:{joins?:Array<{year:number;column?:number;at?:number;hospital?:string;position?:string}>}}|undefined;
    const years=[...new Set([...(identities.resetAccounts?.rows??[]).map(row=>row.fields['년도']??row.fields.year),...(input?.applicability?.joins??[]).map(row=>row.year)].filter(value=>/^(?:20|21)\d{2}$/.test(String(value))).map(String))];
    const year=/^(?:20|21)\d{2}$/.test(String(identities.rosterYear))?String(identities.rosterYear):years.length===1?years[0]:archiveYear(archive.summary.label);
    const plans=new Map<string,Array<{fields:Record<string,unknown>;joining?:RosterJoiningInfo}>>();
    for(const row of identities.resetAccounts?.rows??[]) {
        const email=String(row.email||getRosterEmail(row.fields)).trim().toLowerCase();
        if(email){const group=plans.get(email)??[];group.push(row);plans.set(email,group);}
    }
    const learners=(identities.learners??[]).map((row,index)=>{
        const email=String(row.email??'').trim().toLowerCase(),name=String(row.name??'').trim(),hospital=String(row.hospital??'').trim(),role=String(row.position??'').trim();
        const candidates=plans.get(email)??[],plan=candidates.length===1?candidates[0]:undefined;
        const saved=row.joining??plan?.joining;
        let joining=rosterJoiningInfo(saved?{joining:saved}:plan?.fields??{});
        const historical=input?.applicability?.joins?.find(join=>join.column===index+2&&Number.isFinite(join.at));
        const sourceTable=snapshot.report.tableData,headers=sourceTable[0]?.[1]==='소속'?3:2;
        // Older backups may contain only a fixed report decision date; do not call it a registration date.
        if(joining.source==='unknown'&&!joining.invalidManualDate&&historical&&name&&String(sourceTable[headers-1]?.[index+2]??'').trim()===name&&
            (!role||String(sourceTable[headers-2]?.[index+2]??'').trim()===role)&&(!historical.hospital||historical.hospital===hospital)) {
            const date=new Date(historical.at!);
            if(Number.isFinite(date.getTime()))joining=rosterJoiningInfo({joining:{schemaVersion:1,source:'archived',effectiveAt:date.toISOString()}});
        }
        return {...row,email,name,hospital,position:role,joining};
    }),byEmail=new Map(learners.filter(x=>x.email).map(x=>[x.email,x]));
    const rows:ArchiveRow[]=[];
    const add=(name:string,data:Record<string,unknown>,details:string,attachment?:string)=>{
        const email=String(data.email??data.userEmail??data.Email??data['이메일']??'').trim().toLowerCase();
        const mapped=byEmail.get(email)||byEmail.get(String(identities.accounts?.[String(data.uid??data.userId??'')]??'').trim().toLowerCase());
        rows.push({id:hash(name),email:email||mapped?.email||'',institution:String(data.hospital??data.Hospital??data['병원']??mapped?.hospital??''),
            name:String(data.name??data.Name??data['이름']??mapped?.name??''),at:String(safe(data.completedAt??data.createdAt??data.timestamp??data.Date??'')),
            position:String(data.position??data.Position??data['직위']??mapped?.position??''),
            module:String(data.module??data.version??data.Action??name.split('/').at(-1)??''),status:String(data.status??data.resultStatus??data.Result??''),
            details,attachment,joining:kind==='roster'?rosterJoiningInfo({joining:data.joining}):mapped?.joining});
    };
    if(kind==='roster')learners.forEach((learner,index)=>add('roster/'+index+'/'+learner.email,{...learner,hospital:learner.hospital,module:'명단·합류정보',completedAt:learner.joining.effectiveAt,status:joiningSourceLabel(learner.joining)},JSON.stringify(learner.joining,null,2)));
    if(kind==='completion'||kind==='analysis')for(const [name,file] of snapshot.storage) {
        const log=name.startsWith('log/')||name.startsWith('log_EGD_Lesion_Dx/');
        if((kind==='completion'&&!log)||(kind==='analysis'&&!name.startsWith('Simulator_training/EMT/')))continue;
        const text=(log||/\.(txt|log|json|csv)$/i.test(name)||String(file.metadata.contentType||'').startsWith('text/'))?file.body.toString('utf8').replace(/^\uFEFF/,'').slice(0,60000):'백업된 평가서 또는 결과 첨부입니다. 다운로드하여 확인할 수 있습니다.';
        const data:Record<string,unknown>={};
        for(const key of ['Email','Name','Hospital','Position','Date','Action','Result'])data[key]=field(text,key);
        for(const key of Object.keys(data))if(!data[key])delete data[key];
        add(name,data,String(safe(text)),hash(name));
    }
    if(kind==='watch'||kind==='analysis')for(const [name,record] of snapshot.documents) {
        if(!name.startsWith(kind==='watch'?'video_watch_times/':'emtJobs/'))continue;
        add(name,record.data,JSON.stringify(safe(record.data),null,2));
    }
    if(kind==='report') {
        const table=snapshot.report.tableData,headers=table[0]?.[1]==='소속'?3:2;
        const people:ArchivePerson[]=Array.from({length:Math.max(0,(table[headers-1]?.length??2)-2)},(_,index)=>{
            const column=index+2,name=String(table[headers-1]?.[column]??''),role=String(table[headers-2]?.[column]??''),center=headers===3?String(table[0]?.[column]??''):'';
            const matches=learners.filter(row=>row.name===name&&(!row.position||row.position===role)&&(!center||row.hospital===center||Array.from(row.hospital)[0]===center));
            const indexed=learners[index];
            const owner=indexed&&matches.includes(indexed)?indexed:matches.length===1?matches[0]:undefined;
            return {column,name,position:role,institution:owner?.hospital||center,email:owner?.email,joining:owner?.joining};
        });
        const scoped=selectArchiveReport(table,people,{institution,position,query});
        const columns=new Map(scoped.columns.map((column,index)=>[column,index]));
        const total=scoped.people.length?Math.max(0,table.length-headers):0;
        const cells=((snapshot.report.inapplicableCells??[]) as [number,number][]).filter(([r,c])=>columns.has(c)&&(allRecords||r>=headers+page*100&&r<headers+(page+1)*100)).map(([r,c])=>[allRecords?r:r-page*100,columns.get(c)!] as [number,number]);
        return {label:archive.summary.label,year,kind,rows:[],total,page,people:scoped.people,
            institutions:[...new Set(people.map(p=>p.institution).filter(Boolean))].sort(),positions:[...new Set(people.map(p=>p.position).filter(Boolean))].sort(),
            inapplicableCells:cells,table:allRecords?scoped.table:[...scoped.table.slice(0,headers),...scoped.table.slice(headers+page*100,headers+(page+1)*100)]};
    }
    const institutions=[...new Set(rows.map(x=>x.institution).filter(Boolean))].sort(),positions=[...new Set(rows.map(x=>x.position||'').filter(Boolean))].sort();
    const filtered=filterArchiveRows(rows,{institution,position,query});
    return {label:archive.summary.label,year,kind,rows:allRecords?filtered:filtered.slice(page*100,(page+1)*100),total:filtered.length,page,institutions,positions,
        people:uniqueArchivePeople(filtered.map(row=>({institution:row.institution,position:row.position||'',name:row.name,email:row.email,joining:row.joining})))};
}
export async function readCycleArchive(destination:string,id:string,kind:ArchiveKind,page=0,institution='',query='',position='') {
    return loadCycleArchive(destination,id,kind,page,institution,query,position);
}
export async function exportCycleArchiveCsv(destination:string,id:string,kind:ArchiveKind,institution='',query='',position='',year='') {
    const view=await loadCycleArchive(destination,id,kind,0,institution,query,position,true);
    return createArchiveCsv(view,year||view.year||'');
}

export async function readArchiveAttachment(destination:string,id:string,entry:string) {
    if(!/^[a-f0-9]{64}$/.test(entry))throw Error('첨부 선택을 확인해 주세요.');
    const {snapshot}=await selected(destination,id);
    const found=[...snapshot.storage].find(([name])=>hash(name)===entry);
    if(!found)throw Error('검증된 백업 첨부가 없습니다.');
    return {name:path.basename(found[0]),body:found[1].body};
}