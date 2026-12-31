import { EGD_VARIATION_REQUIRED_CODES } from './egd-variation.ts';

export const escapeReportHtml = (value: unknown): string =>
    String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const categoryKey = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

export function buildReportTableHTML(
    data: unknown[][],
    recentlyChangedCells?: [number, number][],
    peachBackgroundNameCols?: number[],
    inapplicableCells?: [number,number][]
) {
    const recentlySet = new Set(recentlyChangedCells?.map(([r, c]) => `${r},${c}`) ?? []);
    const inactiveSet = new Set(inapplicableCells?.map(([r,c])=>String(r)+','+String(c))??[]);
    const peachSet = new Set(peachBackgroundNameCols ?? []);
    const reportHeaderRowCount = data[0]?.[1] === '소속' ? 3 : 2;
    let html = '<table style="border-collapse:collapse;table-layout:auto;width:max-content;min-width:100%">';
    // thead
    html += '<thead style="position:sticky;top:0;background:#f3f4f6;z-index:10">';
    for (let r = 0; r < reportHeaderRowCount && r < data.length; r++) {
        html += '<tr>';
        (data[r] || []).forEach((cell, ci) => {
            const v = cell || '';
            let style = 'padding:4px 4px;border:1px solid #d1d5db;font-weight:600;color:#000;text-align:center;';
            if (ci === 0) style += 'position:sticky;left:0;z-index:5;background:#f3f4f6;min-width:200px;width:200px;';
            else if (ci === 1) style += 'position:sticky;left:200px;z-index:5;background:#f3f4f6;min-width:300px;width:300px;';
            // 3월 근무가 no인 F1/F2 사용자 이름 셀: 연한 복숭아색
            if (r === reportHeaderRowCount - 1 && ci >= 2 && peachSet.has(ci)) {
                style += 'background:#ffdab9;';
            }
            html += `<th style="${style}">${escapeReportHtml(v)}</th>`;
        });
        html += '</tr>';
    }
    html += '</thead><tbody>';
    // tbody
    data.slice(reportHeaderRowCount).forEach((row, rowIndex) => {
        const actualRow = reportHeaderRowCount + rowIndex;
        const category = categoryKey(row[0]);
        const previousRow = data[actualRow - 1];
        const categoryChanged = rowIndex > 0 && category !== categoryKey(previousRow?.[0]);
        const code = String(row[1] ?? '').trim().toUpperCase();
        const previousCode = String(previousRow?.[1] ?? '').trim().toUpperCase();
        const startsOptional = rowIndex > 0 && !categoryChanged && category === 'egd variation'
            && EGD_VARIATION_REQUIRED_CODES.includes(previousCode)
            && /^[A-Z]\d+$/.test(code) && !EGD_VARIATION_REQUIRED_CODES.includes(code);
        html += '<tr>';
        row.forEach((cell, ci) => {
            const rawValue = cell || '';
            const v = ci === 1 && category === 'egd variation' && /^[A-Z]\d+$/.test(code)
                ? String(rawValue) + (EGD_VARIATION_REQUIRED_CODES.includes(code) ? ' (필수)' : ' (선택)')
                : rawValue;
            let style = 'padding:4px 4px;border:1px solid #d1d5db;color:#000;text-align:center;';
            if (categoryChanged) style += 'border-top:3px solid #374151;';
            else if (startsOptional) style += 'border-top:2px solid #94a3b8;';
            let bg = '';
            if (ci === 0) { bg = '#eff6ff'; style += `position:sticky;left:0;z-index:3;min-width:200px;width:200px;`; }
            else if (ci === 1) { bg = '#f0fdf4'; style += `position:sticky;left:200px;z-index:3;min-width:300px;width:300px;`; }
            if (ci >= 2) {
                if (v === 'yes' || (typeof v === 'string' && /^\d+$/.test(v) && parseInt(v, 10) > 0)) {
                    bg = '#bbf7d0'; style += 'font-weight:500;';
                } else if (v === 'no') { style += 'font-weight:500;'; }
                if (typeof v === 'string' && v.endsWith('%')) {
                    const n = parseInt(v);
                    style += 'font-weight:500;';
                    if (recentlySet.has(`${actualRow},${ci}`)) {
                        bg = '#fef08a'; // 24시간 이내 변경: 노란색
                    } else if (n >= 80) {
                        bg = '#bbf7d0'; // 80% 이상: 연두색
                    }
                    // 80% 미만: bg 없음
                }
                // 24시간 이내 변경된 셀(yes, 숫자)은 노란색
                if (bg && recentlySet.has(`${actualRow},${ci}`) && !(typeof v === 'string' && v.endsWith('%'))) {
                    bg = '#fef08a';
                }
            }
            const inactive=ci>=2&&inactiveSet.has(String(actualRow)+','+String(ci));
            if(inactive){bg='#e5e7eb';style+='color:#4b5563;font-weight:400;';}
            if (bg) style += `background:${bg};`;
            html += `<td style="${style}"${inactive ? ' aria-disabled="true" title="합류 전에 마감된 교육 모듈 · 비활성 표시 (기존 성적 보존)"' : ''}>${escapeReportHtml(v)}</td>`;
        });
        html += '</tr>';
    });
    html += '</tbody></table>';
    return html;
}
