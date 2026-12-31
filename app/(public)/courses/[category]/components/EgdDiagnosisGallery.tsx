'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, Images, RefreshCw, RotateCcw, Search, X, ZoomIn } from 'lucide-react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { emptyGalleryFilters, filterGalleryCases, galleryChoices, GALLERY_ORGANS, GALLERY_SORTS,
    type EgdGalleryCase, type GalleryFilters, type GallerySort } from '@/lib/egd-diagnosis-gallery';
import type { EgdLevel } from '@/lib/egd-completion';
import type { PilotGeometry } from '@/lib/egd-f1-pilot';
import type { EgdAnswerMarker, EgdRichNode } from '@/lib/egd-rich-document';
import EgdSelectedImageViewer from './EgdSelectedImageViewer';
import EgdRichDocument from './EgdRichDocument';

type DocumentData = { text: string; richContent: EgdRichNode[]; annotation?: PilotGeometry | null;
    annotationWarning?: string; legacyAnswerMarker?: EgdAnswerMarker; answerMarkerWarning?: string };
type PhotoData = { url: string; imageRevision: string };
const buttonStyle = 'inline-flex items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-40';
const darkButton = 'rounded-md border border-white/40 p-2 text-white hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white disabled:opacity-40';
const cardWidth = (scale: number) => `calc((100% - 3rem) * ${scale / 500})`;
const identity = (entry: EgdGalleryCase) => new URLSearchParams({ version: entry.level, imageName: entry.code, expectedRevision: entry.imageRevision });
async function readJson<T>(url: string, signal: AbortSignal): Promise<T> {
    const response = await authenticatedFetch(url, { signal });
    const data = await response.json();
    if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : '증례를 불러오지 못했습니다.');
    return data as T;
}
function useVisible() {
    const ref = useRef<HTMLDivElement>(null);
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        if (!ref.current) return;
        if (!('IntersectionObserver' in window)) { setVisible(true); return; }
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
        }, { rootMargin: '200px' });
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, []);
    return { ref, visible };
}
function GalleryCard({ entry, width, answers, epoch, selected, onOpen, onZoom }: {
    entry: EgdGalleryCase; width: string; answers: boolean; epoch: number; selected: boolean; onOpen: () => void; onZoom: () => void;
}) {
    const { ref, visible } = useVisible();
    const showAnswers = answers && entry.mode !== 'current';
    const [url, setUrl] = useState<string | null>(null);
    const [error, setError] = useState(false);
    const [answer, setAnswer] = useState<string | null>(null);
    const [answerError, setAnswerError] = useState(false);
    useEffect(() => {
        if (!visible) return;
        const controller = new AbortController();
        let objectUrl: string | undefined;
        setUrl(null); setError(false);
        const query = identity(entry); query.set('thumbnail', '1');
        void authenticatedFetch('/api/egd-dx-image-url?' + query, { signal: controller.signal }).then(async response => {
            if (!response.ok) throw new Error('thumbnail');
            const blob = await response.blob();
            if (!controller.signal.aborted) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }
        }).catch(() => { if (!controller.signal.aborted) setError(true); });
        return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }, [entry, epoch, visible]);
    useEffect(() => {
        if (!showAnswers || !visible) return;
        const controller = new AbortController();
        const query = identity(entry); query.set('fileNumber', '2'); query.set('imageRevision', entry.imageRevision);
        setAnswer(null); setAnswerError(false);
        void readJson<DocumentData>('/api/egd-dx-docx-content?' + query, controller.signal)
            .then(data => { if (!controller.signal.aborted) setAnswer(data.text || '답변 내용이 없습니다.'); })
            .catch(() => { if (!controller.signal.aborted) setAnswerError(true); });
        return () => controller.abort();
    }, [showAnswers, entry, epoch, visible]);
    return <article ref={ref} data-egd-gallery-card="" style={{ width }} className={'relative flex h-full min-h-0 min-w-[140px] shrink-0 flex-col overflow-hidden rounded-lg border-2 bg-white ' + (selected ? 'border-blue-600' : 'border-slate-200')}>
        <button type="button" onClick={onOpen} onContextMenu={event => { event.preventDefault(); onZoom(); }}
            title="이미지·답변 보기 · 우클릭하면 사진을 확대합니다" className={'flex min-h-0 w-full flex-col text-left hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-600 ' + (showAnswers ? 'max-h-[55%] shrink-0' : 'flex-1')}>
            <div className={'flex min-h-0 w-full items-center justify-center bg-slate-950 text-xs text-white ' + (showAnswers ? 'aspect-[4/3]' : 'flex-1')}>
                {url ? <Image unoptimized src={url} alt={entry.originalName} width={480} height={360} className="h-full w-full object-contain" /> : error ? '사진을 불러오지 못했습니다' : '사진 불러오는 중…'}
            </div>
            <p className="shrink-0 break-all px-2 pt-2 text-xs font-semibold text-slate-900">{entry.originalName}</p>
            <p className="shrink-0 px-2 pb-2 pt-1 text-xs text-slate-600">{entry.level} · {String(entry.month).padStart(2, '0')}월 · {entry.mode === 'current' ? '현재 월' : entry.difficulty || '난이도 미등록'}</p>
        </button>
        <button type="button" onClick={onZoom} title="사진 확대" aria-label={entry.originalName + ' 사진 확대'} className="absolute right-1 top-1 rounded bg-white/95 p-1.5 text-slate-900"><ZoomIn className="size-4" /></button>
        {showAnswers && <section aria-label="답변 미리보기" className="flex min-h-0 flex-1 flex-col border-t border-slate-200 p-2 text-sm text-slate-800">
            <div className="mb-2 flex shrink-0 items-center justify-between gap-1">
                <h3 className="font-semibold">답변</h3>
                <button type="button" onClick={onOpen} className="rounded border border-blue-500 px-2 py-1 text-xs font-medium text-blue-800 hover:bg-blue-50">증례 보기</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-snug">{answerError ? '답변을 불러오지 못했습니다. 증례를 다시 열어 주세요.' : answer ?? '답변 불러오는 중…'}</div>
        </section>}
    </article>;
}
function GalleryStrip({ cases, label, answers, scale, epoch, onOpen, onZoom }: {
    cases: EgdGalleryCase[]; label: string; answers: boolean; scale: number; epoch: number;
    onOpen: (entry: EgdGalleryCase, group: EgdGalleryCase[]) => void; onZoom: (entry: EgdGalleryCase) => void;
}) {
    const [filters, setFilters] = useState<GalleryFilters>(emptyGalleryFilters);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const filtered = useMemo(() => filterGalleryCases(cases, filters), [cases, filters]);
    const choices = useMemo(() => galleryChoices(cases, filters), [cases, filters]);
    const select = (key: keyof GalleryFilters, value: string) => setFilters(previous => ({ ...previous, [key]: value,
        ...(key === 'organ' ? { diagnosis: '', detail: '' } : key === 'diagnosis' ? { detail: '' } : {}) }));
    const fieldStyle = 'min-w-0 rounded border border-slate-400 bg-white px-2 py-1.5 text-xs text-slate-900 focus-visible:ring-2 focus-visible:ring-blue-600';
    const picker = (name: string, control: ReactNode) => <label className="flex items-center gap-1.5 text-xs font-medium text-slate-800"><span>{name}</span>{control}</label>;
    return <section aria-label={label} className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-slate-300 bg-white">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-100 p-1.5">
            {picker('장기', <select aria-label={label + ' 장기'} className={fieldStyle} value={filters.organ} onChange={event => select('organ', event.target.value)}><option value="">전체</option>{Object.entries(GALLERY_ORGANS).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>)}
            {picker('진단명', <select aria-label={label + ' 진단명'} className={fieldStyle + ' max-w-44'} value={filters.diagnosis} onChange={event => select('diagnosis', event.target.value)}><option value="">전체</option>{choices.diagnoses.map(value => <option key={value}>{value}</option>)}</select>)}
            {picker('detail', <select aria-label={label + ' detail'} className={fieldStyle + ' max-w-40'} value={filters.detail} onChange={event => select('detail', event.target.value)}><option value="">전체</option>{choices.hasEmptyDetail && <option value="__none__">없음</option>}{choices.details.map(value => <option key={value}>{value}</option>)}</select>)}
            <button type="button" title={label + ' 조건 초기화'} aria-label={label + ' 조건 초기화'} className={buttonStyle + ' !p-1.5'} onClick={() => setFilters(emptyGalleryFilters())}><RotateCcw className="size-4" /></button>
            {picker('정렬', <select aria-label={label + ' 정렬'} className={fieldStyle} value={filters.sort} onChange={event => select('sort', event.target.value as GallerySort)}>{GALLERY_SORTS.map(value => <option key={value}>{value}</option>)}</select>)}
            <label className="flex min-w-32 max-w-64 flex-1 items-center gap-1 rounded border border-slate-400 bg-white px-2 text-slate-700"><Search className="size-4 shrink-0" /><input aria-label={label + ' 증례 검색'} placeholder="코드·복습 진단·월 검색" className="min-w-0 flex-1 bg-transparent py-1.5 text-xs text-slate-900 outline-none" value={filters.query} onChange={event => select('query', event.target.value)} /></label>
            <span role="status" className="text-xs font-medium text-slate-700">{filtered.length} / {cases.length}개</span>
        </div>
        <div data-egd-gallery-scroll="" className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden p-2">
            {filtered.length ? <div className="flex h-full w-full min-w-0 items-stretch gap-3">{filtered.map(entry => <GalleryCard key={entry.id + ':' + entry.imageRevision} entry={entry}
                width={cardWidth(scale)} answers={answers} epoch={epoch} selected={selectedId === entry.id} onOpen={() => { setSelectedId(entry.id); onOpen(entry, filtered); }} onZoom={() => onZoom(entry)} />)}</div>
                : <p className="p-8 text-center text-sm text-slate-600">조건에 맞는 증례가 없습니다.</p>}
        </div>
    </section>;
}
function GalleryDetail({ entry, imageShare, onImageShare, onClose, previous, next }: {
    entry: EgdGalleryCase; imageShare: number; onImageShare: (value: number) => void; onClose: () => void; previous?: () => void; next?: () => void;
}) {
    const [data, setData] = useState<{ photo: PhotoData; annotation: PilotGeometry | null; annotationWarning?: string; answer: DocumentData } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [marker, setMarker] = useState<EgdAnswerMarker | null>(null);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        setData(null); setError(null); setMarker(null);
        void (async () => {
            const photo = await readJson<PhotoData>('/api/egd-dx-image-url?' + identity(entry), controller.signal);
            const read = (number: '1' | '2') => {
                const query = identity(entry); query.set('imageRevision', photo.imageRevision); query.set('fileNumber', number);
                return readJson<DocumentData>('/api/egd-dx-docx-content?' + query, controller.signal);
            };
            const [question, answer] = await Promise.all([read('1'), read('2')]);
            if (!controller.signal.aborted) { setData({ photo, annotation: question.annotation ?? null, annotationWarning: question.annotationWarning, answer }); setMarker(answer.legacyAnswerMarker ?? null); }
        })().catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '증례를 불러오지 못했습니다.'); });
        return () => controller.abort();
    }, [entry, retry]);
    return <section aria-label="증례 읽기 전용 보기" className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg bg-slate-950 text-white">
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/20 bg-slate-900 p-3">
            <button type="button" aria-label="이전 증례" title="이전 증례" className={darkButton} disabled={!previous} onClick={previous}><ChevronLeft className="size-5" /></button>
            <button type="button" aria-label="다음 증례" title="다음 증례" className={darkButton} disabled={!next} onClick={next}><ChevronRight className="size-5" /></button>
            <h2 className="min-w-0 flex-1 break-all text-sm font-semibold">{entry.level} {String(entry.month).padStart(2, '0')}월 · {entry.originalName}</h2>
            <label className="hidden items-center gap-2 text-xs md:flex">이미지 크기<input aria-label="증례 이미지 크기" type="range" min={30} max={70} step={5} value={imageShare} onChange={event => onImageShare(Number(event.target.value))} className="w-36" /><span className="w-9">{imageShare}%</span></label>
            <button type="button" aria-label="증례 보기 종결" title="종결 · 갤러리로 복귀" className={darkButton} onClick={onClose}><X className="size-5" /></button>
        </header>
        {error ? <div role="alert" className="p-6 text-amber-100">{error}<div className="mt-4 flex gap-3"><button className={darkButton} onClick={() => setRetry(value => value + 1)}>다시 시도</button><button className={darkButton} onClick={onClose}>갤러리로 복귀</button></div></div>
            : !data ? <p role="status" className="p-8 text-center">증례 불러오는 중…</p>
                : <div className="flex min-h-0 flex-1 flex-col md:flex-row" style={{ '--gallery-image-share': `${imageShare}%` } as CSSProperties}>
                    <div data-egd-gallery-photo="" className="flex h-[45%] min-h-0 w-full min-w-0 shrink-0 flex-col p-3 md:h-full md:w-[var(--gallery-image-share)]">
                        <EgdSelectedImageViewer key={entry.id + data.photo.imageRevision} imageUrl={data.photo.url} imageName={entry.originalName}
                            annotation={data.annotation} answerMarker={marker} readOnlyGallery
                            warning={[data.annotationWarning, data.answer.answerMarkerWarning].filter(Boolean).join(' ')} />
                    </div>
                    <section aria-label="대답" className="min-h-0 min-w-0 flex-1 overflow-y-auto border-t border-white/20 bg-slate-900 p-4 md:border-l md:border-t-0">
                        <h3 className="mb-2 font-semibold">답변</h3><EgdRichDocument content={data.answer.richContent} fallback={data.answer.text}
                            activeMarker={marker?.id} onMarker={value => setMarker(current => current?.id === value.id ? null : value)} />
                    </section>
                </div>}
    </section>;
}
function PhotoPreview({ entry, scale, onClose }: { entry: EgdGalleryCase; scale: number; onClose: () => void }) {
    const [url, setUrl] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        void readJson<PhotoData>('/api/egd-dx-image-url?' + identity(entry), controller.signal).then(data => {
            if (!controller.signal.aborted) setUrl(data.url);
        }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '사진을 불러오지 못했습니다.'); });
        return () => controller.abort();
    }, [entry]);
    return <div role="dialog" aria-modal="true" aria-label="갤러리 사진 확대" className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/90 p-4">
        <div style={{ width: `${Math.round(scale * .75)}vw` }} className="flex max-h-full max-w-full flex-col overflow-hidden rounded-lg bg-slate-900 text-white">
            <header className="flex items-center gap-3 p-3"><p className="min-w-0 flex-1 break-all text-sm">{entry.originalName}</p><button type="button" aria-label="사진 확대 종결" title="종결 · 갤러리로 복귀" className={darkButton} onClick={onClose}><X className="size-5" /></button></header>
            {url ? <Image unoptimized src={url} alt={entry.originalName} width={1536} height={1080} className="min-h-0 w-full flex-1 object-contain" /> : <p role="status" className="p-8">{error ?? '사진 불러오는 중…'}</p>}
        </div>
    </div>;
}
export default function EgdDiagnosisGallery({ courseLevel, onClose }: { courseLevel: EgdLevel; onClose: () => void }) {
    const [cases, setCases] = useState<EgdGalleryCase[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [epoch, setEpoch] = useState(0);
    const [mode, setMode] = useState<'compare' | 'gallery'>('gallery');
    const [comparisonOpened, setComparisonOpened] = useState(false);
    const [scale, setScale] = useState(100);
    const [imageShare, setImageShare] = useState(50);
    const [selection, setSelection] = useState<{ entry: EgdGalleryCase; group: EgdGalleryCase[] } | null>(null);
    const [preview, setPreview] = useState<EgdGalleryCase | null>(null);
    useEffect(() => {
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = previous; };
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        setLoading(true); setError(null); setCases([]);
        let boundaryTimer: number | undefined;
        let sequence = 0;
        async function load() {
            const request = ++sequence;
            try {
                const data = await readJson<{ cases: EgdGalleryCase[]; serverTime?: number; refreshAt?: number }>('/api/egd-diagnosis-gallery?version=' + courseLevel, controller.signal);
                if (controller.signal.aborted || request !== sequence) return;
                setCases(data.cases); setLoading(false); setError(null);
                const available = new Map(data.cases.map(entry => [entry.id, entry]));
                setSelection(current => {
                    if (!current) return null;
                    const entry = available.get(current.entry.id);
                    return entry?.imageRevision === current.entry.imageRevision ? { entry,
                        group: current.group.flatMap(item => available.has(item.id) ? [available.get(item.id)!] : []) } : null;
                });
                setPreview(current => {
                    if (!current) return null;
                    const entry = available.get(current.id);
                    return entry?.imageRevision === current.imageRevision ? entry : null;
                });
                window.clearTimeout(boundaryTimer);
                if (typeof data.refreshAt === 'number' && typeof data.serverTime === 'number') {
                    boundaryTimer = window.setTimeout(() => {
                        setSelection(null); setPreview(null); setCases([]); setLoading(true); void load();
                    }, Math.max(0, Math.min(86_400_000, data.refreshAt - data.serverTime + 20)));
                }
            } catch (reason) {
                if (!controller.signal.aborted && request === sequence) {
                    setCases([]); setSelection(null); setPreview(null);
                    setError(reason instanceof Error ? reason.message : '목록을 불러오지 못했습니다.'); setLoading(false);
                }
            }
        }
        setSelection(null); setPreview(null);
        const resume = () => { if (document.visibilityState === 'visible') void load(); };
        void load();
        const timer = window.setInterval(resume, 60_000);
        document.addEventListener('visibilitychange', resume); window.addEventListener('focus', resume);
        return () => {
            controller.abort(); window.clearTimeout(boundaryTimer); window.clearInterval(timer);
            document.removeEventListener('visibilitychange', resume); window.removeEventListener('focus', resume);
        };
    }, [courseLevel, epoch]);
    const selectedIndex = selection?.group.findIndex(entry => entry.id === selection.entry.id) ?? -1;
    function browse(offset: number) { setSelection(current => {
        if (!current) return current;
        const index = current.group.findIndex(entry => entry.id === current.entry.id) + offset;
        return index >= 0 && index < current.group.length ? { ...current, entry: current.group[index] } : current;
    }); }
    return createPortal(<div role="dialog" aria-modal="true" aria-label="진단 갤러리 및 비교" className="fixed inset-0 z-[80] flex h-dvh min-h-0 flex-col bg-slate-50 p-2" data-egd-diagnosis-gallery="">
        <div className={selection ? 'hidden' : 'flex min-h-0 flex-1 flex-col gap-2'}>
            <header className="flex shrink-0 flex-wrap items-center gap-2">
                <div className="mr-auto">
                    <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900"><Images className="size-5" />진단 갤러리 및 비교</h1>
                    <p className="text-xs text-slate-600">현재 월은 코드명·사진으로 표시 · 복습은 진단명·답변 표시 · 학습·수료 실적 미반영</p>
                </div>
                <div role="group" aria-label="갤러리 표시 방식" className="flex gap-1">{(['compare', 'gallery'] as const).map(value => <button type="button" key={value} aria-pressed={mode === value}
                    className={buttonStyle + ' aria-pressed:border-blue-700 aria-pressed:bg-blue-700 aria-pressed:text-white'} onClick={() => { if (value === 'compare') setComparisonOpened(true); setMode(value); }}>{value === 'compare' ? '비교' : '갤러리'}</button>)}</div>
                <label className="flex items-center gap-2 text-xs text-slate-800">이미지 크기<input aria-label="갤러리 이미지 크기" type="range" min={50} max={150} step={5} value={scale} onChange={event => setScale(Number(event.target.value))} className="w-36" /><span className="w-9">{scale}%</span></label>
                <button type="button" aria-label="갤러리 새로고침" title="게시된 증례 목록 새로고침" className={buttonStyle + ' !p-2'} onClick={() => setEpoch(value => value + 1)} disabled={loading}><RefreshCw className="size-4" /></button>
                <button type="button" aria-label="진단 갤러리 종결" title="종결 · EGD Lesion Dx로 복귀" className={buttonStyle + ' !p-2'} onClick={onClose}><X className="size-5" /></button>
            </header>
            {loading ? <p role="status" className="p-8 text-center text-slate-700">증례 목록 불러오는 중…</p> : error ? <p role="alert" className="rounded border border-red-300 bg-red-50 p-4 text-red-800">{error}</p>
                : <div className="flex min-h-0 flex-1 flex-col gap-2">
                    <GalleryStrip cases={cases} label="위쪽" answers={mode === 'gallery'} scale={scale} epoch={epoch} onOpen={(entry, group) => setSelection({ entry, group })} onZoom={setPreview} />
                    {comparisonOpened && <div className={mode === 'compare' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}><GalleryStrip cases={cases} label="아래쪽" answers={false} scale={scale} epoch={epoch} onOpen={(entry, group) => setSelection({ entry, group })} onZoom={setPreview} /></div>}
                </div>}
        </div>
        {selection && <GalleryDetail key={selection.entry.id + ':' + selection.entry.imageRevision} entry={selection.entry} imageShare={imageShare} onImageShare={setImageShare} onClose={() => setSelection(null)}
            previous={selectedIndex > 0 ? () => browse(-1) : undefined} next={selectedIndex >= 0 && selectedIndex < selection.group.length - 1 ? () => browse(1) : undefined} />}
        {preview && <PhotoPreview entry={preview} scale={scale} onClose={() => setPreview(null)} />}
    </div>, document.body);
}
