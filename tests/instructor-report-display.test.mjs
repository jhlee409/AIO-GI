import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFragment } from 'parse5';
import { buildReportTableHTML } from '../lib/instructor-report-table.ts';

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
    const rows = reportRows(buildReportTableHTML(data, [[5, 2]]));
    assert.deepEqual(rows.map(row => row.map(hasDivider)), [
        [false, false, false], [false, false, false], [true, true, true],
        [false, false, false], [true, true, true],
    ]);
    assert.deepEqual(rows.map(row => text(row[1])), ['A1 (필수)', 'B2 (선택)', 'Lecture <safe>', 'Second', 'T1 (필수)']);
    assert.equal(text(rows[1][2]), '0%');
    assert.ok(rows[1].every(cell => cell.attrs.find(attr => attr.name === 'style').value.includes('border-top:2px solid #94a3b8;')));
    assert.match(rows[2][2].attrs.find(attr => attr.name === 'style').value, /background:#fef08a;/);
    assert.deepEqual(data, original);
});

test('legacy two-header report has the same boundary behavior', () => {
    const rows = reportRows(buildReportTableHTML([
        ['', '직위', 'F2'], ['', '이름', 'Test'], ['One', 'Lecture A', 'yes'], ['Two', 'Lecture B', 'no'],
    ]));
    assert.equal(rows.length, 2);
    assert.ok(rows[0].every(cell => !hasDivider(cell)));
    assert.ok(rows[1].every(hasDivider));
});
