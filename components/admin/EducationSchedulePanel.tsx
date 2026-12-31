'use client';
import {reportClientFailure} from '@/lib/client-operations-reporter';

import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { FileSpreadsheet, Upload, LoaderCircle } from 'lucide-react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import {
    annualScheduleMonthEnds,
    compareEducationScheduleVersions,
    measureAnnualScheduleColumns,
    MAX_EDUCATION_SCHEDULE_BYTES,
    parseEducationScheduleName,
    type EducationScheduleSheet,
    type EducationScheduleView,
    type LatestEducationSchedule,
} from '@/lib/education-schedule';

const API = '/api/admin/education-schedule';
const ROW_LABEL_WIDTH = 28;
const COLUMN_HEADER_HEIGHT = 22;

function cellTextColor(fill?: string): string {
    if (!fill) return '#1e293b';
    const [r, g, b] = [1, 3, 5].map(index => Number.parseInt(fill.slice(index, index + 2), 16));
    return r * 0.299 + g * 0.587 + b * 0.114 < 128 ? '#ffffff' : '#1e293b';
}

function ScheduleSheet({ sheet }: { sheet: EducationScheduleSheet }) {
    const tableRef = useRef<HTMLTableElement>(null);
    const [measuredWidths, setMeasuredWidths] = useState<number[] | null>(null);
    const frozenCount = sheet.isAnnualSchedule ? 4 : 0;
    const monthEnds = sheet.isAnnualSchedule ? annualScheduleMonthEnds(sheet) : new Set<number>();
    const rowLabelWidth = sheet.isAnnualSchedule ? ROW_LABEL_WIDTH : 36;
    const columnWidths = sheet.isAnnualSchedule && measuredWidths ? measuredWidths : sheet.columns.map(column => column.width);

    useLayoutEffect(() => {
        if (!sheet.isAnnualSchedule || !tableRef.current) return;
        const context = document.createElement('canvas').getContext('2d');
        if (!context) return;
        const family = getComputedStyle(tableRef.current).fontFamily;
        setMeasuredWidths(measureAnnualScheduleColumns(sheet, (text, header) => {
            context.font = `${header ? '600 11px' : '400 12px'} ${family}`;
            return context.measureText(text).width;
        }));
    }, [sheet]);

    let width = rowLabelWidth;
    const offsets = columnWidths.map(columnWidth => {
        const offset = width;
        width += columnWidth;
        return offset;
    });
    const monthBorder = '2px solid #64748b';

    return (
        <div className="min-h-0 min-w-0 flex-1 overflow-auto rounded-xl border border-slate-200 bg-white" aria-label={sheet.name + ' 일정표'}>
            <table ref={tableRef} className="table-fixed border-separate border-spacing-0 text-xs text-slate-800" style={{ width }}>
                <colgroup>
                    <col style={{ width: rowLabelWidth }} />
                    {sheet.columns.map((column, index) => <col key={column.label} style={{ width: columnWidths[index] }} />)}
                </colgroup>
                <thead className="sticky top-0 z-30">
                    <tr style={{ height: COLUMN_HEADER_HEIGHT }}>
                        <th aria-label="행 번호" className="sticky left-0 z-40 border-b border-r border-slate-300 bg-slate-200 text-slate-500" />
                        {sheet.columns.map((column, index) => (
                            <th key={column.label} scope="col"
                                className="border-b border-r border-slate-300 bg-slate-100 text-[11px] font-medium text-slate-500"
                                style={{
                                    ...(index < frozenCount ? { position: 'sticky', left: offsets[index], zIndex: 35 } : {}),
                                    ...(monthEnds.has(index) ? { borderRight: monthBorder } : {}),
                                }}>
                                {column.label}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {sheet.rows.map(row => {
                        const header = sheet.isAnnualSchedule && row.number === 1;
                        const alternate = row.number % 2 === 0;
                        const height = sheet.isAnnualSchedule ? Math.max(19, Math.round(row.height * 0.7)) : row.height;
                        return (
                            <tr key={row.number}>
                                <th scope="row" className="sticky left-0 border-b border-r border-slate-200 bg-slate-100 text-[11px] font-medium text-slate-500"
                                    style={{ height, top: header ? COLUMN_HEADER_HEIGHT : undefined, zIndex: header ? 25 : 15 }}>
                                    {row.number}
                                </th>
                                {row.cells.map(cell => {
                                    const frozen = cell.column < frozenCount;
                                    const calendar = sheet.isAnnualSchedule && cell.column >= 4;
                                    const endColumn = cell.column + (cell.colSpan ?? 1) - 1;
                                    const fill = header ? '#27466B' : cell.fill ?? (alternate ? '#F8FAFC' : '#FFFFFF');
                                    const style: CSSProperties = {
                                        backgroundColor: fill,
                                        color: header ? '#FFFFFF' : cellTextColor(fill),
                                        height,
                                        ...(header || frozen ? { position: 'sticky' } : {}),
                                        ...(header ? { top: COLUMN_HEADER_HEIGHT, zIndex: frozen ? 24 : 20 } : {}),
                                        ...(frozen ? { left: offsets[cell.column], ...(header ? {} : { zIndex: 10 }) } : {}),
                                        ...(monthEnds.has(endColumn) ? { borderRight: monthBorder } : endColumn === frozenCount - 1 ? { borderRight: '2px solid #A7B8CB' } : {}),
                                    };
                                    const classes = `border-b border-r border-slate-200 align-middle ${calendar ? 'px-0.5 text-center' : sheet.isAnnualSchedule ? 'px-1' : 'px-2'} ${sheet.isAnnualSchedule ? 'py-0 leading-[16px]' : 'py-1'} ${header ? 'whitespace-nowrap text-[11px] font-semibold' : 'whitespace-pre-wrap [overflow-wrap:anywhere]'}`;
                                    return header ? (
                                        <th key={cell.column} scope="col" title={cell.text} colSpan={cell.colSpan} rowSpan={cell.rowSpan}
                                            className={classes} style={style}>{cell.text}</th>
                                    ) : (
                                        <td key={cell.column} title={cell.text || undefined} colSpan={cell.colSpan} rowSpan={cell.rowSpan}
                                            className={classes} style={style}>{cell.text}</td>
                                    );
                                })}
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            {sheet.notes.length > 0 && (
                <aside aria-label="일정표 주석" className="sticky left-0 w-full space-y-0.5 border-t border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700">
                    <h3 className="font-semibold text-slate-900">주석</h3>
                    {sheet.notes.map(note => (
                        <p className="whitespace-pre-wrap [overflow-wrap:anywhere] leading-snug" key={note.rowNumber}>{note.text}</p>
                    ))}
                </aside>
            )}
        </div>
    );
}

export default function EducationSchedulePanel() {
    const inputRef = useRef<HTMLInputElement>(null);
    const catalogRequestRef = useRef<AbortController | null>(null);
    const [schedules, setSchedules] = useState<LatestEducationSchedule[]>([]);
    const [year, setYear] = useState('');
    const [institution, setInstitution] = useState('');
    const [catalogLoading, setCatalogLoading] = useState(true);
    const [catalogError, setCatalogError] = useState('');
    const [catalogAttempt, setCatalogAttempt] = useState(0);
    const [view, setView] = useState<EducationScheduleView | null>(null);
    const [viewLoading, setViewLoading] = useState(false);
    const [viewError, setViewError] = useState('');
    const [viewRevision, setViewRevision] = useState(0);
    const [activeSheet, setActiveSheet] = useState(0);
    const [uploading, setUploading] = useState(false);
    const [uploadError, setUploadError] = useState('');
    const [notice, setNotice] = useState('');

    useEffect(() => {
        const controller = new AbortController();
        catalogRequestRef.current = controller;
        async function loadCatalog() {
            setCatalogLoading(true);
            setCatalogError('');
            try {
                const response = await authenticatedFetch(API, { signal: controller.signal });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || '교육기관을 불러오지 못했습니다.');
                if (controller.signal.aborted) return;
                const items: LatestEducationSchedule[] = data.schedules;
                setSchedules(items);
                setYear(items[0]?.year ?? String(new Date().getFullYear()));
                setInstitution(items[0]?.institution ?? '');
            } catch (error) {
                if (!controller.signal.aborted) setCatalogError(error instanceof Error ? error.message : '교육기관을 불러오지 못했습니다.');
            } finally {
                if (!controller.signal.aborted) setCatalogLoading(false);
            }
        }
        void loadCatalog();
        return () => controller.abort();
    }, [catalogAttempt]);

    useEffect(() => {
        if (!year || !institution) return;
        const controller = new AbortController();
        async function loadView() {
            setViewLoading(true);
            setViewError('');
            setView(null);
            setActiveSheet(0);
            try {
                const query = new URLSearchParams({ year, institution });
                const response = await authenticatedFetch(`${API}?${query}`, { signal: controller.signal });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || '일정표를 불러오지 못했습니다.');
                if (controller.signal.aborted) return;
                setView(data);
                setSchedules(data.schedules);
            } catch (error) {
                if (!controller.signal.aborted) setViewError(error instanceof Error ? error.message : '일정표를 불러오지 못했습니다.');
            } finally {
                if (!controller.signal.aborted) setViewLoading(false);
            }
        }
        void loadView();
        return () => controller.abort();
    }, [year, institution, viewRevision]);

    const thisYear = new Date().getFullYear();
    const years = [...new Set([...schedules.map(item => item.year), String(thisYear), String(thisYear + 1), year].filter(Boolean))].sort((a, b) => b.localeCompare(a));
    const institutions = [...new Set([...schedules.map(item => item.institution), institution].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
    const current = view?.schedule?.year === year && view.schedule.institution === institution ? view.schedule : null;
    const sheet = current ? view?.sheets[activeSheet] : undefined;

    function changeYear(value: string) {
        setYear(value);
        setNotice('');
        setUploadError('');
        if (!schedules.some(item => item.year === value && item.institution === institution)) {
            const first = schedules.find(item => item.year === value);
            if (first) setInstitution(first.institution);
        }
    }

    async function updateSchedule(event: ChangeEvent<HTMLInputElement>) {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (!file || uploading) return;
        setUploadError('');
        setNotice('');
        const parsed = parseEducationScheduleName(file.name);
        if (!parsed) {
            setUploadError('파일 이름은 연간일정_교육기관_연도_v버전.xlsx 형식이어야 합니다.');
            return;
        }
        if (!file.size || file.size > MAX_EDUCATION_SCHEDULE_BYTES) {
            setUploadError('0바이트보다 크고 10MB 이하인 XLSX 파일을 선택해 주세요.');
            return;
        }
        const previous = schedules.find(item => item.year === parsed.year && item.institution === parsed.institution);
        if (previous && compareEducationScheduleVersions(parsed.version, previous.version) <= 0) {
            setUploadError(`현재 최신 버전 v${previous.version}보다 높은 버전의 파일을 선택해 주세요.`);
            return;
        }
        setUploading(true);
        try {
            const body = new FormData();
            body.append('file', file);
            const response = await authenticatedFetch(API, { method: 'POST', body });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || '일정표를 갱신하지 못했습니다.');
            // A first import is allowed while the initial catalog is loading.
            // Cancel that possibly stale read before selecting the saved file.
            catalogRequestRef.current?.abort();
            setCatalogLoading(false);
            setCatalogError('');
            setYear(data.uploaded.year);
            setInstitution(data.uploaded.institution);
            setNotice(`v${data.uploaded.version} 등록 완료. 이전 버전도 보관됩니다.`);
            setViewRevision(value => value + 1);
        } catch (error) {
            reportClientFailure(error,{kind:'upload',module:'schedule',stage:'submit'});
            setUploadError(error instanceof Error ? error.message : '일정표를 갱신하지 못했습니다.');
        } finally {
            setUploading(false);
        }
    }

    return (
        <section className="flex h-full min-h-0 min-w-0 flex-col gap-1" aria-label="각 교육기관 연간 일정">
            <h1 className="text-[14.4px] leading-[18px] font-semibold text-slate-900">각 교육기관 연간 일정</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    연도
                    <select aria-label="연도" value={year} onChange={event => changeYear(event.target.value)} disabled={catalogLoading || uploading}
                        className="min-w-[96px] rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-900">
                        {years.map(value => <option key={value} value={value}>{value}년</option>)}
                    </select>
                </label>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                    교육기관
                    <select aria-label="교육기관" value={institution} onChange={event => {
                        setInstitution(event.target.value);
                        setNotice('');
                        setUploadError('');
                    }} disabled={catalogLoading || uploading || !institutions.length}
                        className="min-w-[150px] rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-900">
                        {!institutions.length && <option value="">등록된 기관 없음</option>}
                        {institutions.map(value => <option key={value} value={value}>{value}</option>)}
                    </select>
                </label>
                {current && (
                    <div className="flex items-center gap-1 text-xs">
                        <span className="text-xs text-slate-500">최신 버전</span>
                        <span className="font-semibold text-blue-800">v{current.version} <span className="ml-1 text-xs font-normal text-slate-500">보관 {current.versionCount}개</span></span>
                    </div>
                )}
                {view && current && view.sheets.length > 1 && (
                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                        시트
                        <select aria-label="엑셀 시트" title="통합 문서에 포함된 다른 시트를 표시합니다."
                            value={activeSheet} onChange={event => setActiveSheet(Number(event.target.value))}
                            className="max-w-[220px] rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-900">
                            {view.sheets.map((item, index) => <option key={item.name} value={index}>{item.name}</option>)}
                        </select>
                    </label>
                )}
                {notice && <p role="status" title={notice} className="max-w-[180px] truncate text-[11px] text-emerald-800">{notice}</p>}
                <div className="ml-auto flex items-center">
                    <input ref={inputRef} type="file" accept=".xlsx" className="hidden" onChange={updateSchedule} />
                    <button type="button" title="연간일정_교육기관_연도_v버전.xlsx 파일을 선택합니다. 더 높은 버전으로 등록하며 기존 버전은 보관합니다."
                        disabled={uploading}
                        onClick={() => inputRef.current?.click()}
                        className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
                        {uploading ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />}
                        {uploading ? '업로드 중…' : '일정표 가져오기·업데이트'}
                    </button>
                </div>
            </div>

            {uploadError && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{uploadError}</p>}
            {catalogError || viewError ? (
                <div role="alert" className="rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-700">
                    <p>{catalogError || viewError}</p>
                    <button type="button" title="일정표 자료를 다시 조회합니다." onClick={() => {
                        if (catalogError) setCatalogAttempt(value => value + 1);
                        else setViewRevision(value => value + 1);
                    }} className="mt-3 rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-700">다시 조회</button>
                </div>
            ) : catalogLoading || viewLoading ? (
                <div role="status" className="flex min-h-40 flex-1 items-center justify-center gap-2 text-sm text-slate-500">
                    <LoaderCircle className="size-5 animate-spin" aria-hidden="true" /> 일정표를 불러오는 중…
                </div>
            ) : view && sheet && current ? (
                <ScheduleSheet key={sheet.name} sheet={sheet} />
            ) : (
                <div className="flex min-h-40 flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 text-slate-500">
                    <FileSpreadsheet className="size-8 text-slate-400" aria-hidden="true" />
                    <p>선택한 연도·교육기관에 등록된 일정표가 없습니다.</p>
                    <p className="text-sm">일정표 가져오기·업데이트에서 엑셀 파일을 선택해 주세요.</p>
                </div>
            )}
        </section>
    );
}
