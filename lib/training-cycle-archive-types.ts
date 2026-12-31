import {filterArchiveRows,selectArchiveReport} from './archive-csv.ts';
import type {ArchivePerson} from './archive-csv.ts';
export const ARCHIVE_KINDS = {report:'전체 수료 리포트',completion:'이수·완료 로그',watch:'시청 기록',analysis:'EMT·EMT-L 분석 결과·평가서'} as const;
export type ArchiveKind=keyof typeof ARCHIVE_KINDS;
export interface ArchiveSummary {id:string;label:string;createdAt:string;cycleId:string;records:number;year?:string}
export interface ArchiveRow {id:string;institution:string;name:string;email:string;at:string;module:string;status:string;details:string;attachment?:string;position?:string}
export interface ArchiveView {label:string;kind:ArchiveKind;rows:ArchiveRow[];total:number;page:number;institutions:string[];table?:unknown[][];inapplicableCells?:[number,number][];year?:string;positions?:string[];people?:ArchivePerson[]}
export const SAMPLE_ARCHIVE:ArchiveSummary={id:'sample',label:'2026 기수 — 가상 백업',createdAt:'2027-02-15T09:00:00+09:00',cycleId:'sample-2026',records:12,year:'2026'};
export function sampleArchive(kind:ArchiveKind,page=0,institution='',query='',position='',allRecords=false):ArchiveView {
    if(kind==='report') {
        const table=[['','소속','가상 A센터','가상 B센터'],['과정','직위','F1','F2'],['과정','이름','가상 교육생 1','가상 교육생 2'],
            ['Basic course','기초 내시경 강의','yes','yes'],['EGD lesion Dx F1','04월','12','참고 열람'],
            ['EGD lesion Dx F2','14월','','20'],['EMT / EMT-L','수행 평가','PASS','PASS']];
        const people=[{column:2,institution:'가상 A센터',position:'F1',name:'가상 교육생 1',email:'sample1@example.test'},
            {column:3,institution:'가상 B센터',position:'F2',name:'가상 교육생 2',email:'sample2@example.test'}];
        const scoped=selectArchiveReport(table,people,{institution,position,query});
        return {label:SAMPLE_ARCHIVE.label,year:'2026',kind,rows:[],total:scoped.people.length?4:0,page,people:scoped.people,
            institutions:['가상 A센터','가상 B센터'],positions:['F1','F2'],table:scoped.table};
    }
    const rows:ArchiveRow[]=Array.from({length:6},(_,i)=>({id:'sample-'+kind+'-'+i,institution:i%2?'가상 B센터':'가상 A센터',name:'가상 교육생 '+(i+1),
        position:i%2?'F2':'F1',email:'sample'+(i+1)+'@example.test',at:'2027-02-'+String(10+i).padStart(2,'0')+'T09:00:00+09:00',
        module:kind==='analysis'?(i%2?'EMT-L':'EMT'):kind==='watch'?'기초 내시경 강의':'EGD lesion Dx 14월',
        status:kind==='watch'?'시청률 85% · yes':kind==='analysis'?(i===3?'FAIL':'PASS'):'완료',
        details:kind==='analysis'?'가상의 평가서입니다. 실제 분석·기록과 관계없는 표본 수치입니다.': '가상 자료입니다. 운영 사용자·학습 기록은 포함하지 않습니다.'}));
    const filtered=filterArchiveRows(rows,{institution,position,query});
    return {label:SAMPLE_ARCHIVE.label,year:'2026',kind,rows:allRecords?filtered:filtered.slice(page*100,(page+1)*100),total:filtered.length,page,
        institutions:['가상 A센터','가상 B센터'],positions:['F1','F2'],people:filtered.map(row=>({institution:row.institution,position:row.position||'',name:row.name,email:row.email}))};
}
