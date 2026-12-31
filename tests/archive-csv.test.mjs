import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import {archiveFileName,csvArchiveField,createArchiveCsv} from '../lib/archive-csv.ts';
import {saveArchiveCsv} from '../lib/archive-csv-save.ts';
import {sampleArchive} from '../lib/training-cycle-archive-types.ts';
import {prepareCycleBackup} from '../lib/training-cycle-backup.ts';
import {listCycleArchives,readCycleArchive,exportCycleArchiveCsv} from '../lib/training-cycle-archive.ts';
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const parse=csv=>{const wb=XLSX.read(csv,{type:'string',raw:true});return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,defval:''});};
const person={institution:'AMC',position:'F1',name:'홍길동'};
test('archive filenames use exactly year_center_position_name_kind and distinguish mixed or missing identities',()=>{
 assert.equal(archiveFileName('2026',[person],'watch'),'2026_AMC_F1_홍길동_시청기록.csv');
 assert.equal(archiveFileName('2026',[person,{institution:'세브란스',position:'F2',name:'가상인물'}],'completion'),'2026_전체센터_전체지위_전체이름_이수·완료로그.csv');
 assert.equal(archiveFileName('2026',[{institution:'',position:'',name:''}],'analysis'),'2026_센터미상_지위미상_이름미상_EMT·EMT-L분석결과·평가서.csv');
 const unsafe=archiveFileName('2026',[{institution:'센터/외부',position:'F:1',name:'이름\\경로_줄\n바꿈?'}],'watch');
 assert.doesNotMatch(unsafe,/[<>:"/\\|?*\x00-\x1f]/);assert.equal(unsafe.split('_').length,5);
 assert.ok(archiveFileName('2026',[{institution:'😀'.repeat(200),position:'😀'.repeat(200),name:'😀'.repeat(200)}],'report').length<=255);
 for(const year of ['','26','2026/../','2026년'])assert.throws(()=>archiveFileName(year,[person],'watch'));
});
test('CSV preserves Hangul, zero, quotes, commas and multiline details while quoting formula-like fields safely',()=>{
 const view={...sampleArchive('analysis',0,'가상 B센터','교육생 4','F2'),rows:[{id:'one',institution:'가상 B센터',position:'F2',name:'가상 교육생 4',email:'test@example.test',module:'EMT-L',at:'2027-02-13',status:0,details:'쉼표, 인용 "내용"\r\n다음 줄'}]};
 const output=createArchiveCsv(view,'2026'),rows=parse(output.csv);assert.ok(output.csv.startsWith('\uFEFF'));assert.equal(rows.length,2);assert.equal(rows[1][7],'0');assert.equal(rows[1][8],'쉼표, 인용 "내용"\r\n다음 줄');
 assert.equal(output.fileName,'2026_가상 B센터_F2_가상 교육생 4_EMT·EMT-L분석결과·평가서.csv');
 assert.equal(parse(createArchiveCsv(view,'2027').csv)[1][0],'2026');assert.ok(createArchiveCsv(view,'2027').fileName.startsWith('2027_'));
 for(const value of ['=1+1','  +CMD','-2+1','@SUM(A1)','\t=1'])assert.ok(csvArchiveField(value).startsWith('"\''));
 assert.equal(csvArchiveField('일반 텍스트'),'"일반 텍스트"');
 assert.throws(()=>createArchiveCsv({...view,total:2},'2026'),/전체 기록/);assert.throws(()=>createArchiveCsv({...view,total:0},'2026'),/기록이 없습니다/);
});
function disk(){let body='OLD',pending='',created=0,aborted=0;const events=[];
 const file={createWritable:async()=>{events.push('writable');return {write:async text=>{events.push('write');pending=text;},close:async()=>{events.push('close');body=pending;},abort:async()=>{aborted++;pending='';}};}};
 const directory={name:'가상 저장 폴더',getFileHandle:async(_name,options)=>{events.push(options?.create?'create':'exists');if(options?.create){created++;return file;}if(body==='MISSING')throw Object.assign(Error('missing'),{name:'NotFoundError'});return file;}};
 return {directory,file,events,set value(x){body=x;},get value(){return body;},get created(){return created;},get aborted(){return aborted;}};
}
test('the directory picker runs before any data load and confirmed saves commit to the selected directory',async()=>{
 const f=disk();f.value='MISSING';const output=createArchiveCsv(sampleArchive('watch',0,'가상 A센터','교육생 1','F1'),'2026');
 const result=await saveArchiveCsv({chooseDirectory:async options=>{assert.equal(options.mode,'readwrite');f.events.push('picker');return f.directory;},load:async()=>{f.events.push('load');return output;},confirmOverwrite:()=>assert.fail('new file')});
 assert.deepEqual(f.events,['picker','load','exists','create','writable','write','close']);assert.equal(result.directory,'가상 저장 폴더');assert.equal(f.value,output.csv);assert.equal(f.created,1);
});
test('picker cancellation, denied permissions, refused overwrite and write failure cannot replace an existing CSV',async()=>{
 const f=disk(),load=()=>assert.fail('cancelled picker must not load records');
 await assert.rejects(saveArchiveCsv({chooseDirectory:async()=>{throw Object.assign(Error('cancel'),{name:'AbortError'});},load,confirmOverwrite:()=>false}),{name:'AbortError'});
 await assert.rejects(saveArchiveCsv({chooseDirectory:async()=>{throw Object.assign(Error('denied'),{name:'NotAllowedError'});},load,confirmOverwrite:()=>false}),{name:'NotAllowedError'});
 const options={chooseDirectory:async()=>f.directory,load:async()=>({fileName:'2026_AMC_F1_홍길동_시청기록.csv',csv:'NEW',records:1}),confirmOverwrite:()=>false};
 assert.equal((await saveArchiveCsv(options)).cancelled,true);assert.equal(f.value,'OLD');assert.equal(f.created,0);
 const writable=await f.file.createWritable();f.file.createWritable=async()=>({...writable,write:async()=>{throw Error('disk failure');}});
 await assert.rejects(saveArchiveCsv({...options,confirmOverwrite:()=>true}),/disk failure/);assert.equal(f.value,'OLD');assert.equal(f.aborted,1);
 await assert.rejects(saveArchiveCsv({...options,load:async()=>({fileName:'../outside.csv',csv:'',records:1})}),/이름/);
});
test('verified archive export includes every page, correct report columns, position filters and preserves source hashes',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'aio-archive-csv-'));
 try {
  const objects=new Map(Array.from({length:205},(_,i)=>['log/log-'+i+'.txt',{body:Buffer.from('Email: a@example.test\nName: 가상A\nHospital: AMC\nPosition: F1\nResult: '+i),metadata:{generation:'1',size:'100',contentType:'text/plain'}}]));
  const docs=Array.from({length:205},(_,i)=>({id:String(i),ref:{path:'video_watch_times/'+i,parent:{id:'video_watch_times'}},updateTime:{seconds:1,nanoseconds:0},data:()=>({userEmail:'a@example.test',watchedTime:i,videoTitle:'가상영상'})}));
  const db={collection:name=>({get:async()=>({docs:name==='video_watch_times'?docs:[]})})};
  const bucket={name:'synthetic-archive-csv',getFiles:async({prefix})=>[[...objects].filter(([name])=>name.startsWith(prefix)).map(([name,item])=>({name,metadata:item.metadata}))],file:(name,{generation})=>({download:async()=>{assert.equal(generation,'1');return[objects.get(name).body];}})};
  const table=[['','소속','A','세'],['','직위','F1','F2'],['','이름','가상A','가상B'],...Array.from({length:205},(_,i)=>['기초강의','과정'+i,'yes',String(i)])];
  const identities={rosterYear:2026,learners:[{name:'가상A',email:'a@example.test',hospital:'AMC',position:'F1'},{name:'가상B',email:'b@example.test',hospital:'세브란스',position:'F2'}]};
  const backup=await prepareCycleBackup(db,bucket,root,{cycleId:'old',resetId:'synthetic',label:'과거 기수'}, {tableData:table,inapplicableCells:[[153,3]]},identities);
  const original=await fs.readFile(path.join(backup.folder,'전체리포트.json')),manifest=await fs.readFile(path.join(backup.folder,'manifest.json'));
  const [archive]=await listCycleArchives(root),page=await readCycleArchive(root,archive.id,'completion');assert.equal(page.rows.length,100);assert.equal(page.total,205);assert.equal(page.people.length,1);assert.equal(page.year,'2026');
  const output=await exportCycleArchiveCsv(root,archive.id,'completion','AMC','','F1');assert.equal(output.records,205);assert.equal(parse(output.csv).length,206);assert.equal(output.fileName,'2026_AMC_F1_가상A_이수·완료로그.csv');
  const report=await exportCycleArchiveCsv(root,archive.id,'report','세브란스','','F2');const reportRows=parse(report.csv);assert.equal(reportRows.length,208);assert.equal(reportRows[0].length,3);assert.equal(reportRows[2][2],'가상B');assert.equal(reportRows.at(-1)[2],'204');
  const reportPage=await readCycleArchive(root,archive.id,'report',1,'세브란스','','F2');assert.deepEqual(reportPage.inapplicableCells,[[53,2]]);
  assert.equal((await exportCycleArchiveCsv(root,archive.id,'watch')).records,205);
  await assert.rejects(()=>exportCycleArchiveCsv(root,archive.id,'completion','세브란스','','F2'),/기록이 없습니다/);
  await assert.rejects(()=>exportCycleArchiveCsv(root,'../outside','watch'),/선택/);
  assert.equal(hash(await fs.readFile(path.join(backup.folder,'전체리포트.json'))),hash(original));assert.equal(hash(await fs.readFile(path.join(backup.folder,'manifest.json'))),hash(manifest));
  await fs.appendFile(path.join(backup.folder,'전체리포트.json'),'tamper');await assert.rejects(()=>exportCycleArchiveCsv(root,archive.id,'completion'),/integrity/);
 } finally {assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));assert.ok(path.basename(root).startsWith('aio-archive-csv-'));await fs.rm(root,{recursive:true,force:true});}
});
test('Windows launcher and helper installation recognize CSV-capable health without touching the installed helper',{skip:process.platform!=='win32'},async()=>{
 const {readFileSync}=await import('node:fs');const {spawnSync}=await import('node:child_process');
 const files=['scripts/Start-AioGi.ps1','scripts/Start-TrainingCycleHelper.ps1','scripts/Install-TrainingCycleHelper.ps1'];
 const expressions=files.flatMap(file=>readFileSync(new URL('../'+file,import.meta.url),'utf8').split(/\r?\n/).filter(line=>line.includes('if (')&&line.includes('backupProtocolVersion -eq 4')).map(line=>{
   const expression=/if \((.+)\) \{/.exec(line)?.[1];assert.ok(expression,file);return Buffer.from(expression).toString('base64');
 }));assert.equal(expressions.length,4);
 const script="$pcSettings=@{destination='destination'};$AppOrigin='site';$ApiOrigin='api';$site='site';$api='api';$destination='destination';$launcherPath='launcher';$arguments='same';$existing=@{Triggers=@(1,2);Actions=@{Execute='launcher';Arguments='same'}};"+
 "foreach($encoded in @("+expressions.map(x=>"'"+x+"'").join(',')+")){foreach($cap in @(0,1)){foreach($join in @(0,1)){$health=@{service='aio-gi-training-cycle';version=2;backupProtocolVersion=4;archiveCsvVersion=$cap;archiveJoiningVersion=$join;localSettingsVersion=1;destination='destination';appOrigin='site';apiOrigin='api';busy=$false};$existingHealth=$health;$expr=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encoded));$result=& ([scriptblock]::Create($expr));if([bool]$result -ne (($cap -eq 1) -and ($join -eq 1))){throw 'CSV helper health mismatch'}}}};'4 guards passed'";
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{encoding:'utf8',timeout:15000});
 assert.equal(result.status,0,result.stderr||result.error?.message);assert.match(result.stdout,/4 guards passed/);
});