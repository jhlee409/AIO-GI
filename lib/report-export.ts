import JSZip from 'jszip';
import { REPORT_CELL_COLORS, reportCellBackground, type ReportCellColor } from './report-cell-colors.ts';

type CellFill = { row: number; column: number; color: ReportCellColor };

function columnName(index: number): string {
    let label = '';
    for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(65 + (n - 1) % 26) + label;
    return label;
}

/** Apply report fills without changing cell values, number formats or other workbook sheets. */
async function styleReportCells(bytes: ArrayBuffer | Uint8Array, cells: CellFill[]): Promise<Uint8Array> {
    const fillsByCell = new Map<string, ReportCellColor>();
    for (const { row, column, color } of cells) {
        if (Number.isInteger(row) && Number.isInteger(column) && row >= 0 && column >= 2)
            fillsByCell.set(columnName(column) + (row + 1), color);
    }
    if (!fillsByCell.size) return new Uint8Array(bytes);
    const zip = await JSZip.loadAsync(bytes);
    const stylePath = 'xl/styles.xml', sheetPath = 'xl/worksheets/sheet1.xml';
    let styles = await zip.file(stylePath)?.async('string');
    let sheet = await zip.file(sheetPath)?.async('string');
    if (!styles || !sheet) throw Error('리포트의 Excel 스타일을 읽지 못했습니다.');

    function append(tag: string, content: string): number {
        const pattern = new RegExp('<' + tag + ' count="(\\d+)"[^>]*>([\\s\\S]*?)</' + tag + '>');
        const found = pattern.exec(styles!);
        if (!found) throw Error('Excel 스타일 형식이 올바르지 않습니다.');
        const id = Number(found[1]);
        styles = styles!.replace(found[0], '<' + tag + ' count="' + (id + 1) + '">' + found[2] + content + '</' + tag + '>');
        return id;
    }

    const original = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1].match(/<xf\b[^>]*(?:\/>|>[\s\S]*?<\/xf>)/g);
    if (!original) throw Error('Excel 셀 스타일이 없습니다.');
    const fillIds = new Map<ReportCellColor, number>();
    const variants = new Map<string, number>();
    let inactiveFont: number | undefined;
    function fillId(color: ReportCellColor): number {
        let id = fillIds.get(color);
        if (id === undefined) {
            id = append('fills', '<fill><patternFill patternType="solid"><fgColor rgb="FF' + color.slice(1).toUpperCase() + '"/><bgColor indexed="64"/></patternFill></fill>');
            fillIds.set(color, id);
        }
        return id;
    }
    function variantId(base: number, color: ReportCellColor): number {
        const key = base + ':' + color;
        let variant = variants.get(key);
        if (variant !== undefined) return variant;
        let xf = original![base];
        if (!xf) throw Error('Excel 셀 스타일 참조가 올바르지 않습니다.');
        const attributes: Array<[string, number]> = [['fillId', fillId(color)], ['applyFill', 1]];
        if (color === REPORT_CELL_COLORS.inactive) {
            inactiveFont ??= append('fonts', '<font><sz val="11"/><color rgb="FF4B5563"/><name val="Calibri"/></font>');
            attributes.push(['fontId', inactiveFont], ['applyFont', 1]);
        }
        for (const [attribute, value] of attributes) {
            const regex = new RegExp('\\b' + attribute + '="[^"]*"');
            xf = regex.test(xf) ? xf.replace(regex, attribute + '="' + value + '"') : xf.replace('<xf', '<xf ' + attribute + '="' + value + '"');
        }
        variant = append('cellXfs', xf);
        variants.set(key, variant);
        return variant;
    }

    // Visit each worksheet cell once, even for large reports with thousands of completed cells.
    sheet = sheet.replace(/<c\b([^>]*?)(\/?)>/g, (whole, attributes: string, selfClosing: string) => {
        const ref = /\br="([^"]+)"/.exec(attributes)?.[1];
        const color = ref && fillsByCell.get(ref);
        if (!color) return whole;
        const base = Number(/\bs="(\d+)"/.exec(attributes)?.[1] ?? 0);
        const variant = variantId(base, color);
        return '<c' + attributes.replace(/\s+s="\d+"/, '') + ' s="' + variant + '"' + selfClosing + '>';
    });
    zip.file(stylePath, styles);
    zip.file(sheetPath, sheet);
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Historical backups retain their existing gray-only export behavior. */
export function styleInactiveReportCells(bytes: ArrayBuffer | Uint8Array, cells: [number, number][]): Promise<Uint8Array> {
    return styleReportCells(bytes, cells.map(([row, column]) => ({ row, column, color: REPORT_CELL_COLORS.inactive })));
}

export function styleReportCellBackgrounds(
    bytes: ArrayBuffer | Uint8Array,
    data: unknown[][],
    recentlyChangedCells: [number, number][] = [],
    inapplicableCells: [number, number][] = [],
): Promise<Uint8Array> {
    const recent = new Set(recentlyChangedCells.map(([row, column]) => row + ',' + column));
    const inactive = new Set(inapplicableCells.map(([row, column]) => row + ',' + column));
    const headers = data[0]?.[1] === '소속' ? 3 : 2;
    const cells: CellFill[] = [];
    for (let row = headers; row < data.length; row++) {
        for (let column = 2; column < data[row].length; column++) {
            const key = row + ',' + column;
            const color = reportCellBackground(data[row][column], recent.has(key), inactive.has(key));
            if (color) cells.push({ row, column, color });
        }
    }
    return styleReportCells(bytes, cells);
}
