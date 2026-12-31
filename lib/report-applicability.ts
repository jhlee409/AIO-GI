import type {Firestore} from 'firebase-admin/firestore';
import type {Bucket} from '@google-cloud/storage';
import type {EducationScheduleSheet} from './education-schedule.ts';
import {listEducationScheduleCatalog,readEducationScheduleSheets} from './education-schedule-storage.ts';
import {readTrainingCycle,rosterAcademicYear} from './training-cycle.ts';
import {rosterJoinedAt} from './user-roster.ts';
import {isInstitutionHospital} from './institution-match.ts';
export interface ReportDeadline {institution:string;year:number;target:string;module:string;end:number}
export interface ReportApplicabilityContext {schemaVersion:1;joins:Array<{column:number;at:number;year:number;hospital:string;position:string}>;deadlines:ReportDeadline[];warnings:string[]}
const key=(v:unknown)=>String(v??'').trim().toLowerCase().replace(/\s+/g,' ');
const position=(v:unknown)=>['f2d','f2c','fcd'].includes(key(v))?'f2':key(v);
const kst=9*3600000;
/** Exclusive deadline: a learner joining on the final calendar day remains eligible. */
export function scheduleDeadlines(sheet:EducationScheduleSheet,year:number,institution:string):ReportDeadline[] {
    if(!sheet.isAnnualSchedule)return [];
    const columns=new Map<number,number>();
    for(const cell of sheet.rows[0]?.cells??[]) {
        const match=/^(\d{1,2})\s*월\s*(전|후)(?:반)?$/.exec(cell.text.trim());
        const month=Number(match?.[1]);if(!match||cell.column<4||month<2||month>14)continue;
        const end=match[2]==='전'?Date.UTC(year,month-1,16)-kst:Date.UTC(year,month,1)-kst;
        columns.set(cell.column,end);
    }
    const result:ReportDeadline[]=[];let previous:ReportDeadline|undefined,previousRow=0;
    const spans=new Map<number,{until:number;text:string}>();
    for(const row of sheet.rows.slice(1)) {
        for(const cell of row.cells)if((cell.column===2||cell.column===3)&&(cell.rowSpan??1)>1)
            spans.set(cell.column,{until:row.number+(cell.rowSpan??1),text:cell.text.trim()});
        const field=(n:number)=>row.cells.find(c=>c.column===n)?.text.trim()||(spans.get(n)&&row.number<spans.get(n)!.until?spans.get(n)!.text:'');
        const moduleName=field(3);let target=field(2);
        const ends=row.cells.filter(c=>key(c.text)==='x'&&columns.has(c.column)).map(c=>columns.get(c.column)!);
        if(!moduleName||!ends.length){previous=undefined;continue;}
        const end=Math.max(...ends);
        // Explicit, adjacent continuation rows in the same F1 hemostasis block only.
        if(!target&&previous?.target==='F1'&&previousRow+1===row.number&&previous.end===end&&
            /^egd hemostasis 강의 및 실습:/i.test(moduleName)&&/^egd hemostasis 강의 및 실습:/i.test(previous.module))target='F1';
        previous={institution,year,target:target.toUpperCase(),module:moduleName,end};previousRow=row.number;
        if(['F1','F2','R3','공통'].includes(previous.target))result.push(previous);
    }
    return result;
}
const basic='simulator basic course',advanced='simulator advanced course';
const mappings:Record<string,[string,string[]|null]>={
    'memory test':[basic,['MT']],mt:[basic,['MT']],'basic orientation':[basic,['Sim']],
    '신임 전임의 orientation 및 emt시뮬레이터 교육':[basic,['Sim','EMT']],sht:[basic,['SHT']],emt:[basic,['EMT']],'emt-l':[basic,['EMT']],
    'pbl f2':['pbl f2',null],'f2 pbl':['pbl f2',null],pbl:['pbl f2',null],
    'dx egd 실전 강의 동영상':['dx egd 실전 강의',null],
    'bx_or_no_bx 동영상':['other lecture',['Bx_or_no_Bx']],
    'egd variation 강의 동영상':['egd variation',null],lht:[advanced,['LHT']],
    'peg 강의 및 실습':[advanced,['PEG']],
    'ai patient hx taking 훈련 (10 cases)':['ai hx. taking training',null],
};
for(const title of ['Hemoclip','Injection','EVL','APC','NexPowder'])mappings['egd hemostasis 강의 및 실습: '+title.toLowerCase()]=[advanced,[title]];
mappings['egd hemostasis 강의 및 실습: injecction']=[advanced,['Injection']];
function matches(deadline:ReportDeadline,category:unknown,title:unknown) {
    const mapped=mappings[key(deadline.module)];
    if(mapped)return key(category)===mapped[0]&&(mapped[1]===null||mapped[1].some(x=>key(x)===key(title)));
    return key(category)===key(deadline.module); // Unknown module names never use fuzzy matching.
}
const reportHeaderRows=(table:unknown[][])=>table[0]?.[1]==='소속'?3:2;
function evaluateReportApplicability(table:unknown[][],context?:ReportApplicabilityContext) {
    if(!context||context.schemaVersion!==1)return {cells:[] as [number,number][],unmapped:false};
    const cells:[number,number][]=[];
    const headers=reportHeaderRows(table);
    // Deadline lookups depend on year/institution/role, never on the individual join date.
    const groups=new Map<string,Array<number|undefined>>();
    const lookups=context.joins.map(joined=>{
        if(!['f1','f2','r3'].includes(joined.position))return undefined;
        const group=JSON.stringify([joined.year,key(joined.hospital),joined.position]);
        if(!groups.has(group)) {
            const eligible=context.deadlines.filter(d=>d.year===joined.year&&isInstitutionHospital(d.institution,joined.hospital)&&
                (position(d.target)===joined.position||d.target==='공통'));
            const ends=table.slice(headers).map(([category,title])=>{
                const egd=/^egd\s+lesion\s+dx\s+(f[12])\b/i.exec(String(category));
                if(egd) {
                    const month=/^(?:(F[12])[ _-]+)?(\d{1,2})\s*월$/i.exec(String(title).trim());
                    if(!month||Number(month[2])<4||Number(month[2])>14||key(egd[1])!==joined.position||month[1]&&key(month[1])!==joined.position)return undefined;
                    return Date.UTC(joined.year,Number(month[2]),1)-kst;
                }
                let end:number|undefined;
                for(const deadline of eligible)if(matches(deadline,category,title))end=end===undefined?deadline.end:Math.max(end,deadline.end);
                return end;
            });
            groups.set(group,ends);
        }
        return groups.get(group);
    });
    for(let r=headers;r<table.length;r++)context.joins.forEach((joined,index)=>{
        const end=lookups[index]?.[r-headers];if(end!==undefined&&end<=joined.at)cells.push([r,joined.column]);
    });
    const regular=table.slice(headers).map(row=>!/^egd\s+lesion\s+dx/i.test(String(row[0])));
    const unmapped=[...groups.values()].some(ends=>ends.some((end,index)=>regular[index]&&end===undefined));
    return {cells,unmapped};
}
export function reportInapplicableCells(table:unknown[][],context?:ReportApplicabilityContext):[number,number][] {
    return evaluateReportApplicability(table,context).cells;
}

export async function readReportApplicability(db:Firestore,bucket:Bucket,users:Record<string,unknown>[],table:unknown[][]) {
    const context:ReportApplicabilityContext={schemaVersion:1,joins:[],deadlines:[],warnings:[]};
    const dates=users.map(rosterJoinedAt);
    if(!dates.some(x=>x!==undefined))return {cells:[] as [number,number][],context,warnings:context.warnings};
    let year:number;
    try {year=rosterAcademicYear(await readTrainingCycle(db));}
    catch {context.warnings.push('교육연도를 확인하지 못해 합류 전 마감 셀의 비활성 표시를 적용하지 못했습니다.');return {cells:[],context,warnings:context.warnings};}
    users.forEach((user,index)=>{
        if(dates[index]===undefined)return;
        const rawYear=Number(user['년도']??user['연도']??user.year);
        context.joins.push({column:index+2,at:dates[index]!,year:Number.isInteger(rawYear)&&rawYear>=2000&&rawYear<=2199?rawYear:year,
            hospital:String(user['병원']||user['병원명']||user.hospital||'').trim(),position:position(user['직위']||user['직책']||user.position)});
    });
    if(table.slice(reportHeaderRows(table)).some(row=>!/^egd\s+lesion\s+dx/i.test(String(row[0])))) {
        try {
            const catalog=await listEducationScheduleCatalog(bucket);
            const entries=catalog.filter(e=>context.joins.some(j=>String(j.year)===e.schedule.year&&isInstitutionHospital(e.schedule.institution,j.hospital)));
            // Bound concurrent workbook downloads/parsing. Keep successful institutions independent.
            const failed:typeof entries=[];
            for(let offset=0;offset<entries.length;offset+=4) {
                const batch=entries.slice(offset,offset+4);
                const results=await Promise.allSettled(batch.map(async entry=>
                    (await readEducationScheduleSheets(bucket,entry)).flatMap(sheet=>
                        scheduleDeadlines(sheet,Number(entry.schedule.year),entry.schedule.institution))));
                results.forEach((result,index)=>{
                    if(result.status==='fulfilled')context.deadlines.push(...result.value);
                    else failed.push(batch[index]);
                });
            }
            if(failed.length) {
                // A failed alias of the same institution/year may contain a later offering.
                context.deadlines=context.deadlines.filter(deadline=>!failed.some(entry=>
                    Number(entry.schedule.year)===deadline.year&&isInstitutionHospital(entry.schedule.institution,deadline.institution)));
                context.warnings.push('일부 기관·교육연도의 일정표를 읽지 못해 해당 일반 모듈의 기존 표시를 유지했습니다.');
            }
            if(context.joins.some(j=>!entries.some(e=>Number(e.schedule.year)===j.year&&isInstitutionHospital(e.schedule.institution,j.hospital))))
                context.warnings.push('일부 기관·교육연도의 일정표가 없어 해당 일반 모듈에는 합류 전 마감 표시를 적용하지 않았습니다.');
        } catch {context.warnings.push('교육 일정표를 읽지 못해 일반 모듈의 합류 전 마감 여부를 표시하지 못했습니다. 원래 성적을 유지합니다.');}
    }
    const evaluation=evaluateReportApplicability(table,context);
    if(!context.warnings.length&&evaluation.unmapped)context.warnings.push('일정표에서 마감일을 확인할 수 없는 일반 모듈은 기존 표시를 유지했습니다.');
    return {cells:evaluation.cells,context,warnings:context.warnings};
}