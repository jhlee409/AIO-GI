import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as XLSX from 'xlsx';
import { NextRequest, NextResponse } from 'next/server.js';
import * as schedule from '../lib/education-schedule.ts';
import * as workbook from '../lib/education-schedule-workbook.ts';
import * as storage from '../lib/education-schedule-storage.ts';

const prefix = schedule.EDUCATION_SCHEDULE_PREFIX;
const name = (institution, year, version) => `연간일정_${institution}_${year}_v${version}.xlsx`;

function fixtureWorkbook(text) {
    const book = XLSX.utils.book_new();
    const annual = XLSX.utils.aoa_to_sheet([
        ['실무', '감독', '대상', '모듈', '2월전', '2월후'],
        ['간사', '지도전문의', 'F1', text, 'x', null],
    ]);
    annual['!ref'] = 'A1:F950';
    annual['!cols'] = [{ wpx: 130 }, { wpx: 100 }, { wpx: 35 }, { wpx: 260 }, { wpx: 22 }, { wpx: 22 }];
    XLSX.utils.book_append_sheet(book, annual, '연간일정');
    const secondary = XLSX.utils.aoa_to_sheet([['부가자료', null], ['내용', 3]]);
    secondary['!merges'] = [XLSX.utils.decode_range('A1:B1')];
    XLSX.utils.book_append_sheet(book, secondary, '교육 자료');
    return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}

test('schedule names group by institution and year, selecting greater dotted versions numerically', () => {
    const list = [
        prefix + name('AMC', '2026', '1.04'), prefix + name('AMC', '2026', '1.10'),
        prefix + name('AMC', '2025', '2.0'), prefix + name('한림대성심병원', '2026', '1.02'),
        prefix + 'default.xlsx', prefix + 'nested/' + name('AMC', '2026', '8.0'),
        'other/' + name('AMC', '2026', '9.0'),
    ];
    assert.equal(schedule.parseEducationScheduleName('../' + name('AMC', '2026', '1.05')), null);
    assert.ok(schedule.compareEducationScheduleVersions('1.10', '1.04') > 0);
    assert.equal(schedule.compareEducationScheduleVersions('1.04', '1.4'), 0);
    const latest = schedule.latestEducationSchedules(list);
    assert.equal(latest.length, 3);
    const amc = latest.find(item => item.year === '2026' && item.institution === 'AMC');
    assert.equal(amc.version, '1.10');
    assert.equal(amc.versionCount, 2);
});

test('sheet conversion retains data and merges while trimming Excel blank formatting tails', () => {
    const sheets = workbook.readEducationScheduleWorkbook(fixtureWorkbook('신규 모듈'));
    assert.equal(sheets.length, 2);
    assert.equal(sheets[0].isAnnualSchedule, true);
    assert.equal(sheets[0].rows.length, 2);
    assert.equal(sheets[0].columns.length, 6);
    assert.equal(sheets[0].rows[1].cells[3].text, '신규 모듈');
    assert.equal(sheets[0].rows[1].cells[4].text, 'x');
    assert.deepEqual(sheets[1].rows[0].cells.map(cell => [cell.text, cell.colSpan]), [['부가자료', 2]]);
    assert.throws(() => workbook.readEducationScheduleWorkbook(Buffer.from('not xlsx')), /XLSX/);
});

let fixtureCounter = 0;
function api({ authorized = true, empty = false } = {}) {
    const oldName = prefix + name('AMC', '2026', '1.04');
    const oldBytes = fixtureWorkbook('기존 모듈');
    const records = new Map(empty ? [] : [[oldName, oldBytes]]);
    const saves = [];
    const generations = new Map(empty ? [] : [[oldName, '1']]);
    let lists = 0, metadataReads = 0, downloads = 0;
    const bucket = {
        name: 'test-bucket-' + (++fixtureCounter),
        getFiles: async () => { lists++; return [[...records.keys()].map(name => ({ name, metadata: { size: records.get(name).length, generation: generations.get(name) } }))]; },
        file: (name, options) => ({
            name,
            getMetadata: async () => { metadataReads++; return [{ size: records.get(name).length, generation: generations.get(name) }]; },
            download: async () => { downloads++; assert.equal(options?.generation,generations.get(name)); return [records.get(name)]; },
            save: async (buffer, options) => {
                assert.equal(options.preconditionOpts.ifGenerationMatch, 0);
                if (records.has(name)) throw Object.assign(new Error('already exists'), { code: 412 });
                saves.push(name);
                records.set(name, Buffer.from(buffer));
                generations.set(name, '1');
            },
        }),
    };
    const source = fs.readFileSync(new URL('../app/api/admin/education-schedule/route.ts', import.meta.url), 'utf8');
    const output = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const exports = {};
    const imports = {
        'next/server': { NextResponse },
        '@/lib/api-auth': { requireAdmin: async () => authorized ? { uid: 'admin' } : NextResponse.json({}, { status: 403 }) },
        '@/lib/firebase-admin': { getAdminStorage: () => ({ bucket: () => bucket }) },
        '@/lib/education-schedule': schedule,
        '@/lib/education-schedule-workbook': workbook,
        '@/lib/education-schedule-storage': storage,
    };
    vm.runInNewContext(output, { exports, console, Buffer, File, require: module => {
        assert.ok(Object.hasOwn(imports, module), module);
        return imports[module];
    } });
    return { ...exports, records, generations, saves, oldName, oldBytes, listCalls: () => lists, metadataCalls: () => metadataReads, downloadCalls: () => downloads };
}

const url = 'http://localhost/api/admin/education-schedule';
const get = (year = '2026', institution = 'AMC') => new NextRequest(`${url}?year=${year}&institution=${encodeURIComponent(institution)}`);
function upload(fileName, bytes, year = '2026', institution = 'AMC') {
    const body = new FormData();
    if (year !== null) body.append('year', year);
    if (institution !== null) body.append('institution', institution);
    body.append('file', new File([bytes], fileName, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    return new NextRequest(url, { method: 'POST', body });
}

test('a valid update appends original XLSX bytes, preserves prior versions, and reads the newest sheet', async () => {
    const fixture = api();
    const initial = await (await fixture.GET(get())).json();
    assert.equal(initial.schedule.version, '1.04');
    assert.equal(initial.sheets[0].rows[1].cells[3].text, '기존 모듈');
    const newName = name('AMC', '2026', '1.10');
    const newBytes = fixtureWorkbook('갱신 모듈');
    const response = await fixture.POST(upload(newName, newBytes));
    assert.equal(response.status, 201);
    assert.deepEqual(fixture.saves, [prefix + newName]);
    assert.deepEqual(fixture.records.get(fixture.oldName), fixture.oldBytes);
    assert.deepEqual(fixture.records.get(prefix + newName), newBytes);
    const latest = await (await fixture.GET(get())).json();
    assert.equal(latest.schedule.version, '1.10');
    assert.equal(latest.schedule.versionCount, 2);
    assert.equal(latest.sheets[0].rows[1].cells[3].text, '갱신 모듈');
    assert.equal((await fixture.POST(upload(newName, newBytes))).status, 409);
    assert.equal((await fixture.POST(upload(name('AMC', '2026', '1.05'), newBytes))).status, 409);
    assert.equal(fixture.saves.length, 1);
});

test('invalid or unauthorized schedule updates never write to Storage', async () => {
    const denied = api({ authorized: false });
    assert.equal((await denied.GET(get())).status, 403);
    assert.equal((await denied.POST(upload(name('AMC', '2026', '1.05'), fixtureWorkbook('Test')))).status, 403);
    assert.equal(denied.listCalls(), 0);
    assert.equal(denied.saves.length, 0);
    const fixture = api();
    assert.equal((await fixture.POST(upload(name('세브란스', '2026', '1.05'), fixtureWorkbook('Test')))).status, 400);
    assert.equal((await fixture.POST(upload(name('AMC', '2027', '1.05'), fixtureWorkbook('Test')))).status, 400);
    assert.equal((await fixture.POST(upload('잘못된이름.xlsx', fixtureWorkbook('Test')))).status, 400);
    assert.equal((await fixture.POST(upload(name('AMC', '2026', '1.05'), Buffer.from('invalid')))).status, 400);
    assert.equal(fixture.saves.length, 0);
    const missing = await (await fixture.GET(get('2027'))).json();
    assert.equal(missing.schedule, null);
    assert.deepEqual(missing.sheets, []);
    assert.equal((await fixture.POST(upload(name('AMC', '2027', '1.0'), fixtureWorkbook('다음년도'), '2027'))).status, 201);
    const next = await (await fixture.GET(get('2027'))).json();
    assert.equal(next.sheets[0].rows[1].cells[3].text, '다음년도');
    assert.deepEqual(fixture.records.get(fixture.oldName), fixture.oldBytes);
});


test('trailing asterisk notes and program links leave the schedule grid without losing their text', () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
        ['실무', '감독', '대상', '모듈', '2월전', '2월후'],
        ['*간사', '', 'F1', '시술 실습', 'x'],
        ['', '', '공통', '일반 교육 **', '', 'x'],
        ['*', '설명 첫 번째'],
        ['**', '설명 두 번째'],
        [],
        ['***', '설명 세 번째'],
        ['https://example.test/training', '교육 프로그램 주소'],
    ]), '연간일정');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['기타 자료'], ['* 표의 설명']]), '기타');
    const [annual, other] = workbook.readEducationScheduleWorkbook(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
    assert.equal(annual.rows.length, 3);
    assert.equal(annual.rows[1].cells[0].text, '*간사');
    assert.equal(annual.rows[2].cells[3].text, '일반 교육 **');
    assert.deepEqual(annual.notes, [
        { rowNumber: 4, text: '* 설명 첫 번째' },
        { rowNumber: 5, text: '** 설명 두 번째' },
        { rowNumber: 7, text: '*** 설명 세 번째' },
        { rowNumber: 8, text: 'https://example.test/training 교육 프로그램 주소' },
    ]);
    assert.equal(other.rows.length, 2);
    assert.deepEqual(other.notes, []);
});

test('annual calendar widths fit grid text independent of footer or source widths, and month boundaries include extended academic months', () => {
    const book = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
        ['실무', '감독', '대상', '모듈', '2월전', '2월후', '3월', null, '13월전', '13월후'],
        ['간사', '', 'F1', 'EGD Hemostasis', 'x', '', '공통', null, '', 'x'],
        ['*', '아주 긴 주석'.repeat(100)],
    ]);
    sheet['!merges'] = [XLSX.utils.decode_range('G1:H1'), XLSX.utils.decode_range('G2:H2')];
    sheet['!cols'] = Array.from({ length: 10 }, () => ({ wpx: 500 }));
    XLSX.utils.book_append_sheet(book, sheet, '연간일정');
    const [annual] = workbook.readEducationScheduleWorkbook(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }));
    assert.deepEqual([...schedule.annualScheduleMonthEnds(annual)], [5, 7, 9]);
    const measure = text => text.length * 7;
    const widths = schedule.measureAnnualScheduleColumns(annual, measure);
    assert.equal(widths[1], 26);
    assert.equal(widths[3], 'EGD Hemostasis'.length * 7 + 12);
    assert.ok(widths[4] < 40);
    assert.deepEqual(widths, schedule.measureAnnualScheduleColumns({ ...annual, notes: [], columns: annual.columns.map(col => ({ ...col, width: 25 })) }, measure));
});

test('file-only first import creates the year and institution in an empty catalog, and subsequent import preserves history', async () => {
    const fixture = api({ empty: true });
    const catalog = await (await fixture.GET(new NextRequest(url))).json();
    assert.deepEqual(catalog.schedules, []);

    const firstName = name('새병원', '2028', '1.01');
    const initial = fixtureWorkbook('최초 일정');
    const first = await fixture.POST(upload(firstName, initial, null, null));
    assert.equal(first.status, 201);
    assert.deepEqual(await first.json(), { uploaded: { fileName: firstName, year: '2028', institution: '새병원', version: '1.01' } });
    const imported = await (await fixture.GET(get('2028', '새병원'))).json();
    assert.equal(imported.schedule.version, '1.01');
    assert.equal(imported.sheets[0].rows[1].cells[3].text, '최초 일정');

    const nextName = name('새병원', '2028', '1.02');
    const updated = fixtureWorkbook('갱신 일정');
    assert.equal((await fixture.POST(upload(nextName, updated, null, null))).status, 201);
    const latest = await (await fixture.GET(get('2028', '새병원'))).json();
    assert.equal(latest.schedule.version, '1.02');
    assert.equal(latest.schedule.versionCount, 2);
    assert.deepEqual(fixture.records.get(prefix + firstName), initial);
    assert.deepEqual(fixture.records.get(prefix + nextName), updated);
    assert.equal((await fixture.POST(upload(firstName, initial, null, null))).status, 409);

    const another = name('다른병원', '2027', '1.0');
    assert.equal((await fixture.POST(upload(another, fixtureWorkbook('다른 기관 일정'), null, null))).status, 201);
    const selected = await (await fixture.GET(get('2027', '다른병원'))).json();
    assert.equal(selected.schedule.institution, '다른병원');
    assert.equal(selected.schedules.length, 2);
    assert.equal(fixture.records.size, 3);
});

test('authorized reads reuse parsed generations, refresh the catalog, and recognize same-name external generation changes', async () => {
    const fixture = api();
    const first = await (await fixture.GET(get())).json();
    const repeat = await (await fixture.GET(get())).json();
    assert.deepEqual(first, repeat);
    assert.equal(fixture.listCalls(), 2);
    assert.equal(fixture.metadataCalls(), 0);
    assert.equal(fixture.downloadCalls(), 1);
    fixture.records.set(fixture.oldName, fixtureWorkbook('동일 파일명 새 Storage 버전'));
    fixture.generations.set(fixture.oldName, '2');
    const changed = await (await fixture.GET(get())).json();
    assert.equal(changed.schedule.version, '1.04');
    assert.equal(changed.sheets[0].rows[1].cells[3].text, '동일 파일명 새 Storage 버전');
    assert.equal(fixture.downloadCalls(), 2);
});

test('concurrent generation reads coalesce and a transient failed download can be retried', async () => {
    const bytes=fixtureWorkbook('동시 요청');
    const entry={schedule:{year:'2026',institution:'AMC',version:'1.0',fileName:'fixture.xlsx',versionCount:1},path:'education_schedule/fixture.xlsx',generation:'37',size:bytes.length};
    let calls=0,fail=true;
    const bucket={name:'coalescing-test-bucket',file:(_name,options)=>({download:async()=>{calls++;assert.equal(options.generation,'37');if(fail)throw Error('transient');return [bytes];}})};
    const failed=await Promise.allSettled([storage.readEducationScheduleSheets(bucket,entry),storage.readEducationScheduleSheets(bucket,entry)]);
    assert.ok(failed.every(item=>item.status==='rejected'));assert.equal(calls,1);
    fail=false;
    const [a,b]=await Promise.all([storage.readEducationScheduleSheets(bucket,entry),storage.readEducationScheduleSheets(bucket,entry)]);
    assert.equal(calls,2);assert.deepEqual(a,b);
    await storage.readEducationScheduleSheets(bucket,entry);assert.equal(calls,2);
});
