import {joiningDateLabel,joiningSourceLabel,type RosterJoiningInfo} from './user-roster.ts';
import {ARCHIVE_KINDS,type ArchiveKind,type ArchiveView,type ArchiveRow} from './training-cycle-archive-types.ts';
export interface ArchivePerson {institution:string;position:string;name:string;email?:string;column?:number;joining?:RosterJoiningInfo}
export function uniqueArchivePeople(people:Iterable<ArchivePerson>):ArchivePerson[] {
    const unique=new Map<string,ArchivePerson>();
    for(const person of people) {
        const id=JSON.stringify([person.institution,person.position,person.name,person.email??'',person.joining??null]);
        if(!unique.has(id))unique.set(id,person);
    }
    return [...unique.values()];
}
export interface ArchiveSelection {institution?:string;position?:string;query?:string}
export interface ArchiveCsv {fileName:string;csv:string;records:number}
const key=(v:unknown)=>String(v??'').trim().toLowerCase();
export function filterArchiveRows(rows:ArchiveRow[],selection:ArchiveSelection) {
    const query=key(selection.query);
    return rows.filter(row=>(!selection.institution||row.institution===selection.institution)&&
        (!selection.position||row.position===selection.position)&&(!query||[row.name,row.email,row.module,row.status].join(' ').toLowerCase().includes(query)));
}
export function singleArchiveValue(values:string[],all:string,missing:string) {
    const distinct=[...new Set(values.map(v=>String(v??'').trim()))];return distinct.length===1?(distinct[0]||missing):all;
}
export function archiveYear(label:unknown):string {
    return /^\s*((?:20|21)\d{2})(?=[.\s년기수~–—_-]|$)/u.exec(String(label??''))?.[1]||'';
}
export function archiveFileName(year:string,people:ArchivePerson[],kind:ArchiveKind):string {
    if(!/^(?:20|21)\d{2}$/.test(year))throw Error('CSV 파일명에 사용할 4자리 교육년도를 입력해 주세요.');
    const part=(value:string)=>Array.from(value.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-').replace(/_/g,'-').replace(/\s+/g,' ').trim().replace(/[. ]+$/g,'')).slice(0,30).join('')||'미상';
    return [year,singleArchiveValue(people.map(p=>p.institution),'전체센터','센터미상'),
        singleArchiveValue(people.map(p=>p.position),'전체지위','지위미상'),singleArchiveValue(people.map(p=>p.name),'전체이름','이름미상'),
        ARCHIVE_KINDS[kind].replace(/\s+/g,'')].map(part).join('_')+'.csv';
}
export function csvArchiveField(value:unknown):string {
    let text=String(value??'');
    if(/^[\s\uFEFF]*[=+@-]/u.test(text)||/^[\t\r\n]/u.test(text))text="'"+text;
    return '"'+text.replace(/"/g,'""')+'"';
}
export function createArchiveCsv(view:ArchiveView,year:string):ArchiveCsv {
    if(!view.total)throw Error('출력할 백업 기록이 없습니다.');
    const headers=view.table?.[0]?.[1]==='소속'?3:2;
    if(view.table?view.table.length-headers!==view.total:view.rows.length!==view.total)throw Error('CSV 전체 기록을 읽지 못했습니다. 목록을 새로고침한 뒤 다시 출력해 주세요.');
    const people=view.people??view.rows.map(row=>({institution:row.institution,position:row.position||'',name:row.name}));
    const fileName=archiveFileName(year,people,view.kind);
    const table=view.table??[['년도','센터','지위','이름','이메일','과정','일시','결과','세부 기록','지정 합류일','최초 등록일(UTC)','판정 합류일','합류일 기준'],
        ...view.rows.map(row=>[view.year||year,row.institution,row.position||'',row.name,row.email,row.module,row.at,row.status,row.details,row.joining?.manualDate??'',row.joining?.registeredAt??'',joiningDateLabel(row.joining?.effectiveAt),joiningSourceLabel(row.joining)])];
    const csv='\uFEFF'+table.map(row=>row.map(csvArchiveField).join(',')).join('\r\n')+'\r\n';
    if(new TextEncoder().encode(csv).length>100*1024*1024)throw Error('CSV가 100MB를 초과합니다. 기관·지위·이름 조건을 좁혀 주세요.');
    return {fileName,csv,records:view.total};
}
export function selectArchiveReport(table:unknown[][],people:ArchivePerson[],selection:ArchiveSelection) {
    const query=key(selection.query);
    const filtered=people.filter(p=>(!selection.institution||p.institution===selection.institution)&&(!selection.position||p.position===selection.position)&&
        (!query||[p.name,p.email].join(' ').toLowerCase().includes(query)));
    const columns=[0,1,...filtered.flatMap(p=>p.column===undefined?[]:[p.column])];
    return {people:filtered,columns,table:table.map(row=>columns.map(c=>row[c]??''))};
}