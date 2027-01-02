import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import {parseFragment} from 'parse5';
import {normalizeRosterJoinDate,rosterJoinedAt} from '../lib/user-roster.ts';
import {scheduleDeadlines,reportInapplicableCells,readReportApplicability} from '../lib/report-applicability.ts';
import {readEducationScheduleWorkbook} from '../lib/education-schedule-workbook.ts';
import {buildReportTableHTML} from '../lib/instructor-report-table.ts';
import {styleInactiveReportCells} from '../lib/report-export.ts';
const at=day=>Date.parse(day+'T00:00:00+09:00');
const header=[['','소속','AMC','AMC'],['','직위','F1','F1'],['','이름','정시','중도']];
const table=[...header,['Simulator Basic Course','EMT','yes','no'],['Simulator Advanced Course','LHT','85%','yes'],['EGD lesion Dx F1','04월','10','0'],['EGD lesion Dx F1','05월','10','0'],['EGD lesion Dx F2','04월','0','0'],['Other','Unknown','no','yes']];
function book(){const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([
 ['실무','감독','대상','모듈','3월전','3월후','4월전','4월후','5월전','5월후','13월전','14월후'],
 ['','','F1','EMT','x','x'],['','','F1','LHT','','','','x','x'],
 ['','','F2','LHT','x'],['','','F1','Unknown'],
]),'연간일정');return XLSX.write(wb,{type:'buffer',bookType:'xlsx'});}
const sheets=()=>readEducationScheduleWorkbook(book());
const context=()=>({schemaVersion:1,joins:[{column:2,at:at('2027-03-01'),year:2027,hospital:'서울아산병원',position:'f1'},{column:3,at:at('2027-05-01'),year:2027,hospital:'AMC',position:'f1'}],deadlines:scheduleDeadlines(sheets()[0],2027,'AMC'),warnings:[]});
test('explicit join dates override registration and invalid dates never silently fall back',()=>{
 assert.equal(rosterJoinedAt({합류일:'2027-05-01',_rosterAddedAt:'2027-07-01T00:00:00+09:00'}),at('2027-05-01'));
 assert.equal(rosterJoinedAt({합류일:'',_rosterAddedAt:'2027-05-01T00:00:00+09:00'}),at('2027-05-01'));
 assert.equal(rosterJoinedAt({createdAt:{seconds:at('2027-05-01')/1000}}),at('2027-05-01'));
 assert.equal(rosterJoinedAt({createdAt:new Date(at('2027-05-01'))}),at('2027-05-01'));
 assert.equal(rosterJoinedAt({합류일:'2027-02-30',_rosterAddedAt:'2027-05-01'}),undefined);
 assert.equal(rosterJoinedAt({}),undefined);assert.equal(normalizeRosterJoinDate('2028/2/29'),'2028-02-29');
 assert.equal(normalizeRosterJoinDate('2027-02-29'),null);assert.equal(normalizeRosterJoinDate('   '),'');
 const serial=(Date.UTC(2027,4,1)-Date.UTC(1899,11,30))/86400000;assert.equal(normalizeRosterJoinDate(serial),'2027-05-01');
});
test('only closed periods before joining are inactive; ongoing, future, other-level and unknown rows remain active',()=>{
 assert.deepEqual(reportInapplicableCells(table,context()),[[3,3],[5,3]]);
 const sameDay=context();sameDay.joins[1].at=at('2027-03-31');assert.deepEqual(reportInapplicableCells(table,sameDay),[]);
 const atDeadline=context();atDeadline.joins[1].at=at('2027-05-15');assert.ok(!reportInapplicableCells(table,atDeadline).some(([r])=>r===4));
 atDeadline.joins[1].at=at('2027-05-16');assert.ok(reportInapplicableCells(table,atDeadline).some(([r,c])=>r===4&&c===3));
});
test('subsequent offerings, institution, role aliases and calendar 13/14 boundaries use the correct year',()=>{
 const c=context();c.deadlines.push({...c.deadlines[0],end:at('2027-07-01')});assert.ok(!reportInapplicableCells(table,c).some(([r])=>r===3));
 c.joins[1].hospital='세브란스';assert.deepEqual(reportInapplicableCells(table,c),[[5,3]]);
 const extended=[...header,['EGD lesion Dx F2','13월','1','0'],['EGD lesion Dx F2','14월','1','0']];
 c.joins=[{...c.joins[1],hospital:'AMC',position:'f2',year:2027,at:at('2028-02-15')}];assert.deepEqual(reportInapplicableCells(extended,c),[[3,3]]);
 c.joins[0].at=at('2028-03-01');assert.deepEqual(reportInapplicableCells(extended,c),[[3,3],[4,3]]);
 const parsed=scheduleDeadlines({isAnnualSchedule:true,rows:[{cells:[{column:4,text:'13월전'},{column:5,text:'14월후'}]},{number:2,cells:[{column:2,text:'F2'},{column:3,text:'LHT'},{column:4,text:'x'},{column:5,text:'x'}]}]},2027,'AMC');assert.equal(parsed[0].end,at('2028-03-01'));
});
test('normal and legacy reports preserve inactive marker independently from completion backgrounds',()=>{
 const original=structuredClone(table),html=buildReportTableHTML(table,[[3,3],[4,3]],[],[[3,3],[4,3]]);
 assert.match(html,/aria-disabled="true"/);assert.match(html,/box-shadow:inset 3px 0 #9ca3af/);assert.doesNotMatch(html,/background:#e5e7eb/);assert.deepEqual(table,original);
 const body=parseFragment(html).childNodes[0].childNodes.find(n=>n.tagName==='tbody');
 const no=body.childNodes[0].childNodes[3],yes=body.childNodes[1].childNodes[3];
 assert.equal(no.childNodes[0].value,'no');assert.doesNotMatch(no.attrs.find(a=>a.name==='style').value,/background:/);
 assert.equal(yes.childNodes[0].value,'yes');assert.match(yes.attrs.find(a=>a.name==='style').value,/background:#fef08a/);
 assert.ok(yes.attrs.some(a=>a.name==='title'&&a.value.includes('합류 전에 마감')));
 const legacy=buildReportTableHTML([['','직위','F1'],['','이름','가상'],['모듈','항목','yes']],[],[],[[2,2]]);
 assert.match(legacy,/background:#bbf7d0/);assert.match(legacy,/box-shadow:inset 3px 0 #9ca3af/);
});
test('Excel gray styles survive reading and preserve percent number formats and original values',async()=>{
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['과정','항목','가상'],['A','B',{t:'n',v:.85,z:'0%'}],['A','C','yes']]),'Report');
 const raw=XLSX.write(wb,{type:'array',bookType:'xlsx'}),styled=await styleInactiveReportCells(raw,[[1,2],[2,2]]);
 const zip=await JSZip.loadAsync(styled),styles=await zip.file('xl/styles.xml').async('string');
 assert.match(styles,/FFE5E7EB/);assert.match(await zip.file('xl/worksheets/sheet1.xml').async('string'),/r="C2"[^>]*s="\d+"/);
 const read=XLSX.read(styled,{type:'array',cellStyles:true,cellNF:true}).Sheets.Report;
 assert.equal(read.C2.v,.85);assert.equal(read.C2.z,'0%');assert.equal(read.C3.v,'yes');assert.equal(read.C2.s.fgColor.rgb,'E5E7EB');
});
test('live applicability reads only matching current-generation institution schedules and never writes',async()=>{
 const bytes=book(),reads=[],users=[{hospital:'서울아산병원',position:'F1',년도:2027,합류일:'2027-05-01'}];
 const db={doc:name=>({get:async()=>({exists:true,data:()=>({phase:'active',rosterYear:2027,cycleId:'fixture'})})})};
 const bucket={name:'report-join-fixture',getFiles:async()=>[[{name:'education_schedule/연간일정_AMC_2027_v1.xlsx',metadata:{generation:'1',size:bytes.length}}]],file:(name,options)=>({download:async()=>{reads.push({name,options});return [bytes];}})};
 const data=table.map(row=>row.slice(0,3)),result=await readReportApplicability(db,bucket,users,data);
 assert.deepEqual(result.cells,[[3,2],[5,2]]);assert.equal(reads.length,1);assert.equal(reads[0].options.generation,'1');assert.equal(result.warnings.length,1);
 const noDates=await readReportApplicability({}, {getFiles:()=>assert.fail('no schedule lookup without dates')},[{}],data);assert.deepEqual(noDates.cells,[]);
 const fail=await readReportApplicability(db,{getFiles:async()=>{throw Error('synthetic unavailable');}},users,data);assert.deepEqual(fail.cells,[[5,2]]);assert.equal(fail.warnings.length,1);
});
test('two-header reports include the first detail row in live schedule lookup',async()=>{
 const data=[['','직위','F1'],['','이름','가상'],['Simulator Basic Course','EMT','yes']];
 const bytes=book(),db={doc:()=>({get:async()=>({exists:true,data:()=>({phase:'active',rosterYear:2027,cycleId:'fixture'})})})};
 const bucket={getFiles:async()=>[[{name:'education_schedule/연간일정_AMC_2027_v1.xlsx',metadata:{generation:'1',size:bytes.length}}]],file:()=>({download:async()=>[bytes]})};
 const result=await readReportApplicability(db,bucket,[{hospital:'AMC',position:'F1',년도:2027,합류일:'2027-05-01'}],data);
 assert.deepEqual(result.cells,[[2,2]]);
});
test('independent schedule downloads run concurrently and an unreadable institution or alias cannot contaminate gray cells',async()=>{
 const bytes=book(),db={doc:()=>({get:async()=>({exists:true,data:()=>({phase:'active',rosterYear:2027,cycleId:'fixture'})})})};
 const hospitals=['AMC','서울아산병원','세브란스','한림대성심병원'];
 let active=0,peak=0,reads=0;
 const bucket={getFiles:async()=>[hospitals.map(hospital=>({name:'education_schedule/연간일정_'+hospital+'_2027_v1.xlsx',metadata:{generation:'1',size:bytes.length}}))],
 file:name=>({download:async()=>{reads++;active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,10));active--;if(name.includes('서울아산병원'))throw Error('unavailable');return [bytes];}})};
 const users=['AMC','세브란스','한림대성심병원'].map(hospital=>({hospital,position:'F1',년도:2027,합류일:'2027-05-01'}));
 const data=[['','직위','F1','F1','F1'],['','이름','가상 A','가상 B','가상 C'],['Simulator Basic Course','EMT','yes','yes','yes'],['EGD lesion Dx F1','04월','1','1','1']];
 const result=await readReportApplicability(db,bucket,users,data);
 assert.equal(reads,4);assert.equal(peak,4);
 assert.deepEqual(result.cells,[[2,3],[2,4],[3,2],[3,3],[3,4]]);
 assert.equal(result.warnings.length,1);assert.ok(result.context.deadlines.every(d=>!['AMC','서울아산병원'].includes(d.institution)));
 assert.deepEqual(reportInapplicableCells(data,result.context),result.cells);
});
