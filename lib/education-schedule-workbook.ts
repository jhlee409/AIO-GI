import * as XLSX from 'xlsx';
import type { EducationScheduleCell, EducationScheduleSheet } from './education-schedule.ts';

const MAX_RENDERED_CELLS = 200_000;

function cellFill(cell: XLSX.CellObject | undefined): string | undefined {
    const style = cell?.s as { patternType?: string; fgColor?: { rgb?: string } } | undefined;
    const rgb = style?.fgColor?.rgb;
    if (style?.patternType !== 'solid' || typeof rgb !== 'string' || !/^(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(rgb)) return undefined;
    return '#' + rgb.slice(-6).toUpperCase();
}

function displayText(cell: XLSX.CellObject | undefined): string {
    if (!cell) return '';
    if (cell.v === undefined || cell.v === null) return cell.f ? '=' + cell.f : '';
    return cell.w ?? XLSX.utils.format_cell(cell);
}

/** Move only trailing explanatory rows out of the annual calendar.
 * Asterisks within an ordinary module/period row remain part of that row.
 */
function splitScheduleNotes(rows: EducationScheduleSheet['rows']) {
    const notes: EducationScheduleSheet['notes'] = [];
    let end = rows.length;
    while (end > 1) {
        const row = rows[end - 1];
        const populated = row.cells.filter(cell => cell.text.trim());
        if (!populated.length) {
            // A blank spacer between footer lines does not belong to the calendar.
            if (notes.length && !row.cells.some(cell => cell.fill && cell.fill !== '#FFFFFF')) {
                end--;
                continue;
            }
            break;
        }
        const leadingText = populated[0].text.trim();
        const marked = populated.every(cell => cell.column < 4) && /^(?:\*+|※|주석\s*[:：]|참고\s*[:：])/.test(leadingText);
        const programLink = populated.every(cell => cell.column < 2) &&
            populated.some(cell => /https?:\/\//i.test(cell.text));
        if (!marked && !programLink) break;
        notes.unshift({ rowNumber: row.number, text: populated.map(cell => cell.text.trim()).join(' ') });
        end--;
    }

    const tableRows = rows.slice(0, end);
    if (notes.length) {
        // Keep a merge within the displayed table when it crosses the footer.
        for (const [index, row] of tableRows.entries()) {
            for (const cell of row.cells) {
                if (cell.rowSpan && cell.rowSpan > end - index) cell.rowSpan = end - index;
            }
        }
    }
    return { rows: tableRows, notes };
}

export function readEducationScheduleWorkbook(buffer: Buffer): EducationScheduleSheet[] {
    if (buffer.length < 4 || buffer.subarray(0, 4).toString('hex') !== '504b0304') {
        throw new Error('올바른 XLSX 통합 문서가 아닙니다.');
    }
    const book = XLSX.read(Buffer.from(buffer), { type: 'buffer', cellStyles: true, sheetStubs: true, cellHTML: false });
    const result: EducationScheduleSheet[] = [];
    let totalCells = 0;

    for (const [index, name] of book.SheetNames.entries()) {
        if (book.Workbook?.Sheets?.[index]?.Hidden) continue;
        const sheet = book.Sheets[name];
        if (!sheet) continue;
        let lastRow = -1;
        let lastColumn = -1;
        const textWidths = new Map<number, number>();

        // Excel often includes hundreds of empty formatted rows. Retain real text,
        // meaningful colored schedule blocks and merged cells, omitting empty tails.
        for (const [address, raw] of Object.entries(sheet)) {
            if (!/^[A-Z]+\d+$/.test(address)) continue;
            const cell = raw as XLSX.CellObject;
            const text = displayText(cell);
            const fill = cellFill(cell);
            if (!text && (!fill || fill === '#FFFFFF')) continue;
            const { r, c } = XLSX.utils.decode_cell(address);
            lastRow = Math.max(lastRow, r);
            lastColumn = Math.max(lastColumn, c);
            if (text) {
                textWidths.set(c, Math.max(textWidths.get(c) ?? 0, Math.min(400, text.length * 9 + 20)));
            }
        }

        const merges = sheet['!merges'] ?? [];
        for (const merge of merges) {
            lastRow = Math.max(lastRow, merge.e.r);
            lastColumn = Math.max(lastColumn, merge.e.c);
        }
        if (lastRow < 0 || lastColumn < 0) continue;
        totalCells += (lastRow + 1) * (lastColumn + 1);
        if (totalCells > MAX_RENDERED_CELLS) {
            throw new Error('표시할 셀 수가 너무 많습니다. 일정표의 불필요한 빈 영역을 정리해 주세요.');
        }

        const isAnnualSchedule = ['실무', '감독', '대상', '모듈'].every((label, column) =>
            displayText(sheet[XLSX.utils.encode_cell({ r: 0, c: column })]).trim() === label);
        const columns = Array.from({ length: lastColumn + 1 }, (_, column) => {
            const sourceColumn = sheet['!cols']?.[column];
            // Annual sheets use Excel's character-based width consistently.
            // The library's calculated pixel width depends on the previously read workbook.
            const originalWidth = isAnnualSchedule && sourceColumn?.width !== undefined
                ? sourceColumn.width * 7 : sourceColumn?.wpx;
            let width = originalWidth ?? Math.max(80, textWidths.get(column) ?? 0);
            if (isAnnualSchedule) {
                const minimums = [110, 86, 54, 240];
                width = Math.max(width, minimums[column] ?? 38);
                if (column >= 4) width = Math.max(38, Math.min(width, 76));
            }
            return { label: XLSX.utils.encode_col(column), width: Math.round(Math.min(500, Math.max(24, width))) };
        });

        const starts = new Map<string, { rowSpan: number; colSpan: number }>();
        const covered = new Set<string>();
        for (const merge of merges) {
            starts.set(`${merge.s.r}:${merge.s.c}`, {
                rowSpan: merge.e.r - merge.s.r + 1,
                colSpan: merge.e.c - merge.s.c + 1,
            });
            for (let row = merge.s.r; row <= merge.e.r; row++) {
                for (let column = merge.s.c; column <= merge.e.c; column++) {
                    if (row !== merge.s.r || column !== merge.s.c) covered.add(`${row}:${column}`);
                }
            }
        }
        const rows = Array.from({ length: lastRow + 1 }, (_, row) => {
            const cells: EducationScheduleCell[] = [];
            for (let column = 0; column <= lastColumn; column++) {
                const key = `${row}:${column}`;
                if (covered.has(key)) continue;
                const cell: XLSX.CellObject | undefined = sheet[XLSX.utils.encode_cell({ r: row, c: column })];
                cells.push({ column, text: displayText(cell), fill: cellFill(cell), ...starts.get(key) });
            }
            const height = sheet['!rows']?.[row]?.hpx ?? 28;
            return { number: row + 1, height: Math.max(26, Math.min(300, Math.round(height))), cells };
        });
        const content = isAnnualSchedule ? splitScheduleNotes(rows) : { rows, notes: [] };
        result.push({ name, columns, ...content, isAnnualSchedule });
    }

    if (!result.length) throw new Error('표시할 일정표 내용이 없습니다.');
    return result;
}
