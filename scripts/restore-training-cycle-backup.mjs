import {styleInactiveReportCells} from '../lib/report-export.ts';
import {reportInapplicableCells} from '../lib/report-applicability.ts';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';
import * as XLSX from 'xlsx';
import { readVerifiedCycleSnapshot } from '../lib/training-cycle-backup.ts';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hash = content=>createHash('sha256').update(content).digest('hex');

// Replay the same report handler using read-only data and an explicit import list. No Firebase SDK credentials or connections.
export async function renderArchivedCycleReport(snapshot) {
    const context = snapshot.report.backupContext;
    if (context?.schemaVersion !== 1 || !Array.isArray(context.catalogue) || !Array.isArray(context.learners) ||
        !Array.isArray(context.categories) || !Array.isArray(context.contents) || !Number.isFinite(context.capturedAt)) {
        throw new Error('This archive does not contain the complete historical report inputs. Its stored report can still be recovered.');
    }
    const collections = new Map([
        ['users', context.learners.map((data,index)=>({id:String(index),data}))], ['patients', []],
        ['lecture_list', context.catalogue.map(({id,...data},index)=>({id:id??String(index),data}))],
        ['contents', context.contents.map(({id,...data})=>({id,data}))],
        ...['video_watch_times','emtJobs'].map(collection=>[collection, [...snapshot.documents].filter(([name])=>name.startsWith(collection+'/')).map(([name,record])=>({id:name.split('/').at(-1),data:record.data}))]),
    ]);
    const field = (data,key)=>key.split('.').reduce((object,part)=>object?.[part],data);
    const query = records=>({
        where(key,operator,value) {
            if (!['==','in'].includes(operator)) throw new Error('Unexpected report query');
            return query(records.filter(record=>operator==='in' ? value.includes(field(record.data,key)) : field(record.data,key)===value));
        },
        select() { return query(records); },
        async get() { return {docs:records.map(record=>({id:record.id,data:()=>record.data,get:key=>field(record.data,key)}))}; },
    });
    const db = { collection(name) {
        if (!collections.has(name)) throw new Error('Unexpected archived collection '+name);
        return query(collections.get(name));
    } };
    const bucket = { name:'offline-cycle-'+snapshot.manifest.resetId,
        async getFiles({prefix}) { return [[...snapshot.storage.keys()].filter(name=>name.startsWith(prefix)).map(name=>this.file(name))]; },
        file(name) {
            const record=snapshot.storage.get(name);
            if (!record) throw new Error('Archived object missing');
            return {name,metadata:record.metadata,getMetadata:async()=>[record.metadata],download:async()=>[Buffer.from(record.body)]};
        },
    };
    const accounts = new Map(Object.entries(context.accounts ?? {}));
    class NextResponse { static json(body,options) { return {body,status:options?.status??200}; } }
    const imports = new Map([
        ['next/server',{NextResponse}],
        ['@/lib/firebase-admin',{getAdminDb:()=>db,getAdminStorage:()=>({bucket:()=>bucket}),getAdminAuth:()=>({})}],
        ['@/lib/api-auth',{requireInstructor:async()=>({isAdmin:true})}],
        ['path',path],['fs',{existsSync:()=>true,readFileSync:()=>Buffer.from(context.templateBase64,'base64')}],['xlsx',XLSX],
    ]);
    class ArchiveDate extends Date { static now() { return context.capturedAt; } }
    const load = async relative=>{
        const source=await fs.readFile(path.join(project,relative),'utf8');
        const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
        const exports={};
        vm.runInNewContext(code,{exports,Buffer,Date:ArchiveDate,console:{error(){}},process:{cwd:()=>project},require(name){
            if (!imports.has(name)) throw new Error('Unexpected offline report import: '+name);
            return imports.get(name);
        }});
        return exports;
    };
    for(const name of ['user-roster','error-handler','report-watch-time','report-log-match','report-log-read','egd-completion','report-learners','egd-variation','hooks/useCalculateAccumulatedWatchTime']) {
        const module=await load('lib/'+name+'.ts');
        if(name==='report-learners') module.getReportAccountIds=async(_db,_auth,uids)=>new Map([...uids].filter(uid=>accounts.has(uid)).map(uid=>[uid,accounts.get(uid)]));
        imports.set('@/lib/'+name,module);
    }
    imports.set('@/lib/report-applicability',{readReportApplicability:async(_db,_bucket,_users,table)=>({cells:reportInapplicableCells(table,context.applicability),context:context.applicability,warnings:context.applicability?.warnings??[]})});
    const handler=await load('app/api/instructor/generate-report/route.ts');
    const result=await handler.POST({json:async()=>({categories:context.categories,includeBackupContext:true})});
    assert.equal(result.status,200,typeof result.body?.error==='string'?result.body.error:'Offline report generation failed');
    return JSON.parse(JSON.stringify(result.body));
}

export async function restoreTrainingCycleBackup(folder, destination) {
    if (!path.isAbsolute(folder) || !path.isAbsolute(destination)) throw new Error('Provide absolute paths for the verified backup and a new recovery folder.');
    const receipt=JSON.parse(await fs.readFile(path.join(folder,'백업검증완료.json'),'utf8'));
    const snapshot=await readVerifiedCycleSnapshot(folder,receipt.manifestSha256);
    // A backup made before the report context was introduced can recover data and the stored table.
    const replayed=Boolean(snapshot.report.backupContext);
    const report=await verifyArchivedReport(snapshot);
    // An exclusive output folder makes a restoration safe to run repeatedly on different destinations.
    await fs.mkdir(destination);
    await fs.mkdir(path.join(destination,'storage'));
    const storage=[];
    for(const [name,record] of snapshot.storage){
        const file='storage/'+hash(name)+'.bin';
        await fs.writeFile(path.join(destination,file),record.body,{flag:'wx'});
        assert.equal(hash(await fs.readFile(path.join(destination,file))),hash(record.body));
        storage.push({name,file,metadata:record.metadata,sha256:hash(record.body)});
    }
    const documents=[...snapshot.documents].map(([name,record])=>({name,createTime:record.createTime,updateTime:record.updateTime,data:record.encoded}));
    await fs.writeFile(path.join(destination,'복원자료.json'),JSON.stringify({schemaVersion:1,sourceManifestSha256:receipt.manifestSha256,storage,documents,identities:snapshot.identities},null,2),{flag:'wx'});
    await fs.writeFile(path.join(destination,'복원리포트.json'),JSON.stringify(report,null,2),{flag:'wx'});
    const workbook=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(report.tableData),'Report');
    const reportFile=path.join(destination,'복원리포트.xlsx');
    const rawWorkbook=XLSX.write(workbook,{type:'buffer',bookType:'xlsx'});
    await fs.writeFile(reportFile,report.inapplicableCells?.length?await styleInactiveReportCells(rawWorkbook,report.inapplicableCells):rawWorkbook,{flag:'wx'});
    const readBack=XLSX.utils.sheet_to_json(XLSX.read(await fs.readFile(reportFile),{type:'buffer'}).Sheets.Report,{header:1,defval:''});
    const width=Math.max(...[...report.tableData,...readBack].map(row=>row.length));
    const normalize=rows=>rows.map(row=>Array.from({length:width},(_,index)=>row[index]??''));
    assert.deepEqual(normalize(readBack),normalize(snapshot.report.tableData));
    const summary={verified:true,sourceRecords:storage.length+documents.length,reportRows:report.tableData.length,reportCellsMatch:true,recomputedFromRestoredRecords:replayed};
    await fs.writeFile(path.join(destination,'복원검증완료.json'),JSON.stringify(summary,null,2),{flag:'wx'});
    return summary;
}

export async function verifyArchivedReport(snapshot, requireHistoricalInputs = false) {
    const replayed=Boolean(snapshot.report.backupContext);
    if (requireHistoricalInputs && !replayed) throw new Error('최신 서버의 전체 리포트 복구 입력이 없습니다. 코드 배포 후 백업을 다시 시작해 주세요.');
    const report=replayed ? await renderArchivedCycleReport(snapshot) : snapshot.report;
    assert.deepEqual(report.tableData,snapshot.report.tableData,'The restored source records generate a different report');
    if (replayed) {
        assert.deepEqual(report.recentlyChangedCells,snapshot.report.recentlyChangedCells,'Report change highlights differ');
        assert.deepEqual(report.peachBackgroundNameCols,snapshot.report.peachBackgroundNameCols,'Report roster highlights differ');
        if(snapshot.report.backupContext?.joiningInfoVersion===1)assert.deepEqual(report.backupContext.learners.map(row=>row.joining),snapshot.report.backupContext.learners.map(row=>row.joining),'Report joining metadata differs');
        if(snapshot.report.inapplicableCells)assert.deepEqual(report.inapplicableCells,snapshot.report.inapplicableCells,'Report joining-date highlights differ');
    }
    return report;
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
    if (process.argv.length!==4) throw new Error('Usage: restore-training-cycle-backup.mjs ABSOLUTE_BACKUP_FOLDER NEW_ABSOLUTE_RECOVERY_FOLDER');
    console.log(JSON.stringify(await restoreTrainingCycleBackup(process.argv[2],process.argv[3])));
}
