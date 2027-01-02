import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFragment } from 'parse5';
import { buildReportTableHTML } from '../lib/instructor-report-table.ts';
import { styleReportCellBackgrounds } from '../lib/report-export.ts';
import * as XLSX from 'xlsx';

function reportRows(html) {
    const table = parseFragment(html).childNodes.find(node => node.tagName === 'table');
    const body = table.childNodes.find(node => node.tagName === 'tbody');
    return body.childNodes.filter(node => node.tagName === 'tr')
        .map(row => row.childNodes.filter(node => node.tagName === 'td'));
}

const hasDivider = cell => cell.attrs.find(attr => attr.name === 'style').value.includes('border-top:3px solid #374151;');
const text = cell => cell.childNodes.map(node => node.value ?? '').join('');

test('report separates adjacent categories across all columns without changing source rows', () => {
    const data = [
        ['', '소속', 'AMC'], ['', '직위', 'F1'], ['', '이름', 'Test'],
        ['EGD variation', 'A1', 'yes'], ['egd VARIATION ', 'B2', '0%'],
        ['Other lectures', 'Lecture <safe>', '50%'], ['Other lectures', 'Second', 'yes'],
        ['EGD variation', 'T1', '75%'],
    ];
    const original = structuredClone(data);
    const rows = reportRows(buildReportTableHTML(data, [[5, 2], [6, 2]]));
    assert.deepEqual(rows.map(row => row.map(hasDivider)), [
        [false, false, false], [false, false, false], [true, true, true],
        [false, false, false], [true, true, true],
    ]);
    assert.deepEqual(rows.map(row => text(row[1])), ['A1 (필수)', 'B2 (선택)', 'Lecture <safe>', 'Second', 'T1 (필수)']);
    assert.equal(text(rows[1][2]), '0%');
    assert.ok(rows[1].every(cell => cell.attrs.find(attr => attr.name === 'style').value.includes('border-top:2px solid #94a3b8;')));
    assert.doesNotMatch(rows[2][2].attrs.find(attr => attr.name === 'style').value, /background:/);
    assert.match(rows[3][2].attrs.find(attr => attr.name === 'style').value, /background:#fef08a;/);
    assert.deepEqual(data, original);
});

test('screen and downloaded Excel use the same completion colors and preserve original values', async () => {
    const data = [
        ['', '소속', 'Test', 'Test', 'Test', 'Test', 'Test', 'Test', 'Test', 'Test'],
        ['', '직위', 'F1', 'F1', 'F1', 'F1', 'F1', 'F1', 'F1', 'F1'],
        ['', '이름', 'A','B','C','D','E','F','G','H'],
        ['EGD variation','A1','no','25%','79%','yes','yes','no','yes','80%'],
        ['EGD lesion Dx F1','13월','0','1','2','3','0','1','0','0'],
    ];
    const recent = [[3,2],[3,3],[3,6],[3,7],[3,8],[3,9],[4,2],[4,4]];
    const inactive = [[3,8]];
    const expected = [
        [null,null,null,'#bbf7d0','#fef08a',null,'#e5e7eb',null],
        [null,'#bbf7d0','#fef08a','#bbf7d0',null,'#bbf7d0',null,null],
    ];
    const original = structuredClone(data);
    const rows = reportRows(buildReportTableHTML(data,recent,[],inactive));
    const colors = rows.map(row => row.slice(2).map(cell =>
        /background:(#[a-f0-9]+);/.exec(cell.attrs.find(attr => attr.name === 'style').value)?.[1] ?? null));
    assert.deepEqual(colors,expected);
    const workbook = XLSX.utils.book_new();
    const converted = data.map((row,r) => row.map((value,c) => r >= 3 && c >= 2 && /^\d+%$/.test(value)
        ? { t:'n', v:Number(value.slice(0,-1))/100, z:'0%' } : value));
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(converted),'Report');
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([['untouched']]),'학습기간');
    const raw = XLSX.write(workbook,{bookType:'xlsx',type:'array'});
    const styled = await styleReportCellBackgrounds(raw,data,recent,inactive);
    const result = XLSX.read(styled,{type:'array',cellStyles:true,cellNF:true});
    const sheet = result.Sheets.Report;
    for(let r=0;r<expected.length;r++) for(let c=0;c<expected[r].length;c++) {
        const cell = sheet[XLSX.utils.encode_cell({r:r+3,c:c+2})];
        const actual = cell.s?.fgColor?.rgb ? '#'+cell.s.fgColor.rgb.toLowerCase() : null;
        assert.equal(actual,expected[r][c], 'row '+r+' col '+c);
        const source = data[r+3][c+2];
        if(source.endsWith('%')) { assert.equal(cell.v,Number(source.slice(0,-1))/100); assert.equal(cell.z,'0%'); }
        else assert.equal(cell.v,source);
    }
    assert.equal(result.Sheets['학습기간'].A1.v,'untouched');
    assert.deepEqual(data,original);
});

test('legacy two-header report has the same boundary behavior', () => {
    const rows = reportRows(buildReportTableHTML([
        ['', '직위', 'F2'], ['', '이름', 'Test'], ['One', 'Lecture A', 'yes'], ['Two', 'Lecture B', 'no'],
    ]));
    assert.equal(rows.length, 2);
    assert.ok(rows[0].every(cell => !hasDivider(cell)));
    assert.ok(rows[1].every(hasDivider));
});
