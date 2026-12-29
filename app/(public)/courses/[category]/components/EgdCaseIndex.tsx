'use client';
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Search, X, ZoomIn } from 'lucide-react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { egdMonthLabel, egdCaseDisplayName, filterEgdGroupCases, type EgdCatalogue, type EgdGroup, type EgdCase } from '@/lib/egd-review-policy';

export function EgdMonthPicker({ catalogue, selected, disabled, onSelect }: {
    catalogue: EgdCatalogue; selected: string; disabled: boolean; onSelect: (id: string) => void;
}) {
    const current = catalogue.groups.find(group => group.mode === 'current');
    const own = catalogue.groups.filter(group => group.id !== current?.id && group.level === catalogue.courseLevel);
    const reference = catalogue.courseLevel === 'F2' ? catalogue.groups.filter(group => group.level === 'F1') : [];
    return <select aria-label="EGD 월 선택" title={'03월 31일부터 게시된 04월 증례를 학습하고 04월 실적으로 기록합니다. 현재 월은 코드명 썸네일, 이전 월' + (catalogue.courseLevel === 'F2' ? '과 F1 04~14월 복습' : '') + '은 정식명 썸네일로 표시합니다. 복습은 수료 실적에 반영하지 않습니다.'}
        className="max-w-32 rounded border border-slate-300 bg-white px-1 py-1 text-xs text-slate-900" value={selected}
        disabled={disabled} onChange={event => onSelect(event.target.value)}>
        {current ? <option value={current.id}>현재 {egdMonthLabel(current.month)}</option> : <option value="">월 선택</option>}
        {!!own.length && <optgroup label={catalogue.canBrowseAll ? "전체 월 열람" : catalogue.courseLevel === 'F1' && !current ? "F1 전체 월 참고" : "이전 월 복습"}>{own.map(group => <option key={group.id} value={group.id}>{egdMonthLabel(group.month)}</option>)}</optgroup>}
        {!!reference.length && <optgroup label="F1 전체 월 참고">{reference.map(group => <option key={group.id} value={group.id}>F1 {egdMonthLabel(group.month)}</option>)}</optgroup>}
    </select>;
}

const caseTitle = (group: EgdGroup, canComplete: boolean) => group.mode === 'current' && canComplete ? '클릭하여 증례를 열고 진행하면 학습 실적에 반영됩니다. 우클릭하면 약 3배 확대합니다.' : '클릭하여 증례를 열고 우클릭하면 약 3배 확대합니다. 수료 실적에 반영하지 않습니다.';

function CaseCard({ entry, group, busy, canComplete, onOpen, onZoom }: {
    entry: EgdCase; group: EgdGroup; busy: boolean; canComplete: boolean; onOpen: () => void; onZoom: (width: number) => void;
}) {
    const thumbnailBox = useRef<HTMLDivElement>(null);
    const zoom = () => onZoom(thumbnailBox.current?.getBoundingClientRect().width ?? 320);
    const [thumbnail, setThumbnail] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        let objectUrl: string | undefined;
        const query = new URLSearchParams({ imageName: entry.code, version: group.level, thumbnail:'1' });
        void authenticatedFetch('/api/egd-dx-image-url?' + query, { signal:controller.signal }).then(async response => {
            if (!response.ok) throw new Error('thumbnail');
            const blob = await response.blob();
            if (controller.signal.aborted) return;
            objectUrl = URL.createObjectURL(blob);
            setThumbnail(objectUrl); setFailed(false);
        }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }, [entry.code, group.level]);
    return <article className="relative overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
        <button type="button" disabled={busy} onClick={onOpen}
            onContextMenu={event => { event.preventDefault(); if (!busy) zoom(); }}
            title={caseTitle(group, canComplete)}
            className="block w-full text-left hover:bg-slate-50 disabled:opacity-60">
            <div ref={thumbnailBox} className="flex aspect-[4/3] items-center justify-center bg-slate-950 text-sm text-white">
                {thumbnail ? <Image unoptimized width={480} height={360} src={thumbnail} alt={egdCaseDisplayName(group, entry)} className="h-full w-full object-contain" /> : failed ? '사진을 불러오지 못했습니다' : '사진 불러오는 중…'}
            </div>
            <p className="break-all p-3 text-sm font-semibold text-slate-800">{egdCaseDisplayName(group, entry)}</p>
        </button>
        <button type="button" onClick={zoom} disabled={busy} title="원본 사진을 최대 약 3배로 확대합니다."
            aria-label="사진 확대" className="absolute right-2 top-2 rounded-lg bg-white/90 p-2 text-slate-900"><ZoomIn className="size-5" /></button>
    </article>;
}

export default function EgdCaseIndex({ group, query, busy, canComplete, onQuery, onOpen }: {
    group: EgdGroup; query: string; busy: boolean; canComplete: boolean; onQuery: (value: string) => void; onOpen: (entry: EgdCase) => void;
}) {
    const [preview, setPreview] = useState<EgdCase | null>(null);
    const [url, setUrl] = useState<string | null>(null);
    const [previewWidth, setPreviewWidth] = useState(960);
    const [error, setError] = useState(false);
    const current = group.mode === 'current';
    const searchLabel = current ? '증례 코드 검색' : '정식 파일명 검색';
    const cases = filterEgdGroupCases(group, query);
    useEffect(() => {
        if (!preview) return;
        const controller = new AbortController();
        const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') setPreview(null); };
        window.addEventListener('keydown', dismiss);
        const query = new URLSearchParams({ imageName:preview.code, version:group.level });
        void authenticatedFetch('/api/egd-dx-image-url?' + query, { signal:controller.signal }).then(async response => {
            if (!response.ok) throw new Error('preview');
            const data = await response.json();
            if (!controller.signal.aborted) setUrl(data.url);
        }).catch(() => { if (!controller.signal.aborted) setError(true); });
        return () => { controller.abort(); window.removeEventListener('keydown', dismiss); };
    }, [preview, group.level]);
    function zoom(entry: EgdCase, width: number) { setUrl(null); setError(false); setPreviewWidth(width * 3 + 24); setPreview(entry); }
    return <>
        <div className="mb-5 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 rounded-lg border bg-white px-3 py-2"><Search className="size-4" />
                <input aria-label={searchLabel} title={current ? "현재 학습 월의 코드명으로 검색합니다." : "복습용 정식 파일명으로 검색합니다."} type="search" value={query} onChange={event => onQuery(event.target.value)} placeholder={searchLabel} className="min-w-0 w-40 bg-transparent sm:w-48" />
                {query && <button type="button" onClick={() => onQuery('')} aria-label="검색 지우기" className="rounded p-1 hover:bg-slate-100"><X aria-hidden="true" className="size-4" /></button>}
            </label>
            <span className="text-slate-600" role="status">{group.level} {egdMonthLabel(group.month)} {current ? "현재" : "복습"} · {cases.length}/{group.cases.length}개{(!current || !canComplete) && " · 수료 실적 제외"}</span>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {cases.map(entry => <CaseCard key={entry.code} entry={entry} group={group} busy={busy} canComplete={canComplete} onOpen={() => onOpen(entry)} onZoom={width => zoom(entry, width)} />)}
        </div>
        {!cases.length && <p className="py-12 text-center text-slate-600">{current ? (group.cases.length ? "검색에 일치하는 증례가 없습니다." : "게시된 증례가 없습니다.") : "표시할 복습 증례가 없습니다."}</p>}
        {preview && <div role="dialog" aria-modal="true" aria-label="확대 사진" className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4" onClick={() => setPreview(null)}>
            <div style={{ width: previewWidth, maxWidth:'94vw' }} className="relative flex max-h-[94vh] flex-col rounded-xl bg-slate-950 p-3 text-white" onClick={event => event.stopPropagation()}>
                <button type="button" title="확대 사진 닫기" aria-label="확대 사진 닫기" onClick={() => setPreview(null)} className="absolute top-2 right-2 z-10 rounded bg-white/90 p-2 text-slate-900"><X className="size-5" /></button>
                <button type="button" title="사진을 클릭하면 증례 질문·답변 화면으로 들어갑니다." onClick={() => { onOpen(preview); setPreview(null); }} disabled={!url || busy}
                    className="flex min-h-40 flex-1 items-center justify-center overflow-auto">
                    {url ? <Image unoptimized width={1440} height={960} src={url} alt={egdCaseDisplayName(group, preview)} className="max-h-[80vh] w-full object-contain" /> : error ? '사진 불러오기 실패' : '원본 사진 불러오는 중…'}
                </button>
                <p className="break-all p-2 text-center">{egdCaseDisplayName(group, preview)} · 클릭하여 증례 열기</p>
            </div>
        </div>}
    </>;
}
