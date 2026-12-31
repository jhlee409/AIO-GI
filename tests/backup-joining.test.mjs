import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {rosterJoiningInfo,rosterJoinedAt,joiningSourceLabel,joiningDateLabel} from '../lib/user-roster.ts';
import {uniqueArchivePeople} from '../lib/archive-csv.ts';
import {sampleArchive} from '../lib/training-cycle-archive-types.ts';
import {createArchiveCsv} from '../lib/archive-csv.ts';
import {reportInapplicableCells} from '../lib/report-applicability.ts';

test('joining snapshots retain specified date, original registration and actual decision after JSON serialization',()=>{
 const info=rosterJoiningInfo({합류일:'2027-05-01',_rosterAddedAt:'2027-05-03T12:34:56+09:00',createdAt:'2027-06-01T00:00:00Z',비밀번호:'not captured'});
 assert.deepEqual(info,{schemaVersion:1,manualDate:'2027-05-01',registeredAt:'2027-05-03T03:34:56.000Z',effectiveAt:'2027-04-30T15:00:00.000Z',source:'declared'});
 assert.deepEqual(rosterJoiningInfo({joining:JSON.parse(JSON.stringify(info))}),info);assert.doesNotMatch(JSON.stringify(info),/not captured|비밀번호/);
 assert.equal(rosterJoinedAt({joining:info}),Date.parse(info.effectiveAt));assert.equal(joiningSourceLabel(info),'지정 합류일');assert.equal(joiningDateLabel(info.effectiveAt),'2027-05-01');
 const edited=rosterJoiningInfo({joining:info,합류일:'2027-04-01',_rosterAddedAt:info.registeredAt});assert.equal(edited.manualDate,'2027-04-01');assert.equal(edited.registeredAt,info.registeredAt);
});
test('registration fallback, invalid explicit dates, historical dates and damaged date objects cannot silently change sources',()=>{
 const registration=rosterJoiningInfo({createdAt:{seconds:0,nanoseconds:123000000}});assert.equal(registration.registeredAt,'1970-01-01T00:00:00.123Z');assert.deepEqual(rosterJoiningInfo({joining:registration}),registration);
 const invalid=rosterJoiningInfo({합류일:'2027-02-30',createdAt:'2027-05-01T00:00:00Z'});assert.equal(invalid.source,'unknown');assert.equal(invalid.effectiveAt,null);assert.equal(invalid.invalidManualDate,true);assert.equal(invalid.registeredAt,'2027-05-01T00:00:00.000Z');assert.deepEqual(rosterJoiningInfo({joining:invalid}),invalid);
 assert.equal(rosterJoinedAt({createdAt:'2027-02-30T12:00:00'}),undefined);assert.equal(rosterJoiningInfo({createdAt:{toDate(){throw Error('bad date');}}}).registeredAt,null);
 const legacy=rosterJoiningInfo({joining:{schemaVersion:1,source:'archived',effectiveAt:'2027-04-30T15:00:00Z'}});assert.equal(legacy.registeredAt,null);assert.equal(legacy.manualDate,null);assert.equal(joiningSourceLabel(legacy),'이전 백업 판정일');
 assert.equal(rosterJoiningInfo({}).source,'unknown');assert.equal(rosterJoinedAt({createdAt:{seconds:0,nanoseconds:1000000000}}),undefined);
});
test('naive historic timestamps use Korean time consistently across PC process timezones',()=>{
 const url=new URL('../lib/user-roster.ts',import.meta.url).href;
 const script='import {rosterJoiningInfo} from '+JSON.stringify(url)+';process.stdout.write(JSON.stringify(rosterJoiningInfo({createdAt:"2027-05-01T00:00:00"})));';
 const results=['UTC','America/New_York','Asia/Seoul'].map(TZ=>{
  const result=spawnSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',script],{env:{...process.env,TZ},encoding:'utf8',timeout:10000});assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
 });assert.deepEqual(results[0],results[1]);assert.deepEqual(results[0],results[2]);assert.equal(results[0].registeredAt,'2027-04-30T15:00:00.000Z');
});
test('roster view and CSV expose the joining proof without altering the existing grade table',()=>{
 const roster=sampleArchive('roster',0,'가상 B센터','교육생 4','F2');assert.equal(roster.total,1);assert.equal(roster.rows[0].joining.manualDate,'2026-05-01');
 const csv=createArchiveCsv(roster,'2026');assert.match(csv.fileName,/명단·합류정보\.csv$/);for(const field of ['지정 합류일','최초 등록일(UTC)','판정 합류일','합류일 기준','2026-05-01','2026-05-03T00:00:00.000Z'])assert.ok(csv.csv.includes(field),field);
 const report=sampleArchive('report');assert.equal(report.table.length,7);assert.equal(report.table[3][2],'yes');
});
test('response identity deduplication retains distinct centers/roles/dates while keeping all CSV records',()=>{
 const info=rosterJoiningInfo({createdAt:'2027-03-01T00:00:00Z'}),a={institution:'AMC',position:'F1',name:'가상',email:'same@example.test',joining:info};
 const people=Array.from({length:5000},(_,i)=>i%2?a:{...a,institution:'세브란스',position:'F2'}),unique=uniqueArchivePeople(people);
 assert.equal(unique.length,2);assert.ok(JSON.stringify(unique).length<JSON.stringify(people).length/1000);
 assert.equal(uniqueArchivePeople([a,{...a,joining:rosterJoiningInfo({합류일:'2027-05-01'})}]).length,2);
});
test('shared deadline caches keep individual dates separate, preserve row order and never cache across requests',()=>{
 const table=[['','소속','AMC','AMC','AMC'],['','직위','F1','F1','F1'],['','이름','첫째','둘째','셋째'],['Simulator Basic Course','EMT','yes','no','no'],['EGD lesion Dx F1','04월','1','0','0']];
 const context={schemaVersion:1,joins:['2027-03-01','2027-04-01','2027-05-01'].map((day,i)=>({column:i+2,at:Date.parse(day+'T00:00:00+09:00'),year:2027,hospital:'AMC',position:'f1'})),deadlines:[{institution:'AMC',year:2027,target:'F1',module:'EMT',end:Date.parse('2027-04-01T00:00:00+09:00')}],warnings:[]};
 assert.deepEqual(reportInapplicableCells(table,context),[[3,3],[3,4],[4,4]]);
 context.deadlines[0].end=Date.parse('2027-06-01T00:00:00+09:00');assert.deepEqual(reportInapplicableCells(table,context),[[4,4]]);
});