'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { isPblWorkbook, pblCaseNumber, pblSourceNumber } from '@/lib/pbl-f2-source';
import { PblF2CasePage } from './PblF2CasePage';

type CatalogEntry = { number: string; title: string; active: boolean };
type SourceFolder = { number: string; folder: string };
type Catalog = { cases: CatalogEntry[]; generation: number; local: boolean; candidates?: SourceFolder[] };
type Operation = 'update' | 'remove' | 'register';
const operations: { id: Operation; label: string; description: string }[] = [
    { id: 'update', label: '갱신', description: '선택한 증례를 원자료로 갱신합니다. 웹에서 삭제한 증례도 다시 공개할 수 있습니다.' },
    { id: 'remove', label: '웹에서 삭제', description: '선택한 증례를 학습 목록에서 내립니다. 원자료와 학습 기록은 보존됩니다.' },
    { id: 'register', label: '새 증례 등록', description: '사용하지 않은 번호의 증례를 등록합니다. 문제지와 필요한 이미지를 함께 반영합니다.' },
];
const endpoint = '/api/pbl-f2';
const button = 'rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const primary = 'rounded-lg bg-teal-800 px-3.5 py-2 font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-50';
const danger = 'rounded-lg bg-red-800 px-3.5 py-2 font-semibold text-white hover:bg-red-900 disabled:cursor-not-allowed disabled:opacity-50';

async function payload<T>(response: Response): Promise<T> {
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || '증례 목록에 연결할 수 없습니다.');
    return data as T;
}

function groupFolderFiles(files: File[]) {
    const folders = new Map<string, File[]>();
    for (const file of files) {
        const parts = file.webkitRelativePath.split('/');
        const folder = parts.at(-2);
        if (parts.length < 2 || parts.length > 3 || !folder || !pblSourceNumber(folder)) continue;
        const key = parts.slice(0, -1).join('/');
        const siblings = folders.get(key) ?? [];
        siblings.push(file);
        folders.set(key, siblings);
    }
    return folders;
}

async function stageFolderCases(folders: Map<string, File[]>, numbers: string[], operation: 'update' | 'register',
    generation: number, fetcher: typeof authenticatedFetch) {
    const { parsePblF2Workbook } = await import('@/lib/pbl-f2-sheet');
    const drafts = [];
    for (const number of numbers) {
        const matches = [...folders].filter(([path]) => pblSourceNumber(path.split('/').at(-1) ?? '') === number);
        if (matches.length !== 1) throw new Error(number + '번 원자료 폴더가 한 개 들어 있는 위치를 선택해 주세요.');
        const [, files] = matches[0];
        const books = files.filter(file => isPblWorkbook(file.name, number));
        if (books.length !== 1) throw new Error(number + '번 증례 폴더에는 문제지 XLSX가 한 개 있어야 합니다.');
        const [workbook] = books;
        if (workbook.size > 2_000_000) throw new Error(number + '번의 XLSX 용량을 확인해 주세요.');
        const lesson = parsePblF2Workbook(await workbook.arrayBuffer(), 'PBL_F2_' + number);
        const form = new FormData();
        form.append('case', number);
        form.append('action', operation);
        form.append('generation', String(generation));
        // Directory inputs can serialize a relative path unless the filename is explicit.
        form.append('workbook', workbook, workbook.name);
        for (const source of lesson.steps.flatMap(step => step.images ?? [])) {
            const image = files.find(file => file.name === source.fileName);
            if (!image) throw new Error(number + '번 ' + source.fileName + ' 파일을 찾을 수 없습니다.');
            form.append('image', image, image.name);
        }
        drafts.push({ number, form });
    }
    const revisions: Record<string, string> = {};
    for (const draft of drafts) {
        const result = await payload<{ revision: string }>(await fetcher(endpoint, { method: 'POST', body: draft.form }));
        revisions[draft.number] = result.revision;
    }
    return revisions;
}

export function PblCaseCatalog({ canManage, preview = false, initialCase = null }: {
    canManage: boolean;
    preview?: boolean;
    initialCase?: string | null;
}) {
    const [catalog, setCatalog] = useState<Catalog | null>(null);
    const [managing, setManaging] = useState(false);
    const [operation, setOperation] = useState<Operation>('update');
    const [openCase, setOpenCase] = useState(initialCase && pblCaseNumber.test(initialCase) ? initialCase : null);
    const [selected, setSelected] = useState<string[]>([]);
    const [folders, setFolders] = useState<Map<string, File[]>>(() => new Map());
    const [busy, setBusy] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const fetcher = preview ? fetch : authenticatedFetch;
    const setting = operations.find(item => item.id === operation)!;

    const load = useCallback(async (manage: boolean, signal?: AbortSignal, sources = false) => {
        const query = manage ? '?manage=1' + (sources ? '&sources=1' : '') : '';
        const result = await payload<Catalog>(await fetcher(endpoint + query, { signal, cache: 'no-store' }));
        if (!signal?.aborted) setCatalog(result);
    }, [fetcher]);

    useEffect(() => {
        const request = new AbortController();
        load(managing, request.signal, operation === 'register').catch(reason => {
            if (!request.signal.aborted) setError(reason.message);
        });
        return () => request.abort();
    }, [load, managing, operation]);

    const reset = () => {
        setError('');
        setNotice('');
        setSelected([]);
        setConfirming(false);
    };

    const changeMode = () => {
        reset();
        setCatalog(null);
        setOperation('update');
        setManaging(value => !value);
    };

    const changeOperation = (next: Operation) => {
        reset();
        setOperation(next);
    };

    const listed = catalog?.cases.filter(item => operation !== 'remove' || item.active) ?? [];
    const browserSources = [...folders.keys()].map(path => path.split('/').at(-1) ?? '').map(folder =>
        ({ folder, number: pblSourceNumber(folder)! }));
    const candidates = (catalog?.local ? catalog.candidates ?? [] : browserSources)
        .filter(candidate => !catalog?.cases.some(item => item.number === candidate.number))
        .sort((left, right) => left.number.localeCompare(right.number));
    const eligible = operation === 'register' ? candidates : listed;
    const picked = selected.filter(number => eligible.some(item => item.number === number));
    const allSelected = listed.length > 0 && picked.length === listed.length;
    const needsFolder = operation !== 'remove' && !catalog?.local;

    const submit = async () => {
        if (!catalog || !picked.length || busy || (needsFolder && !folders.size)) return;
        if (operation === 'remove' && !confirming) {
            setConfirming(true);
            return;
        }
        setBusy(true);
        setConfirming(false);
        setError('');
        setNotice('');
        try {
            const generation = catalog.generation;
            const action = operation === 'remove' ? 'remove' : operation === 'register'
                ? catalog.local ? 'registerLocal' : 'register'
                : catalog.local ? 'updateLocal' : 'publish';
            const revisions = !catalog.local && operation !== 'remove'
                ? await stageFolderCases(folders, picked, operation, generation, fetcher) : undefined;
            const response = await fetcher(endpoint, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action, cases: picked, generation, revisions }),
            });
            const updated = await payload<Catalog>(response);
            setCatalog({ ...updated, candidates: catalog.candidates });
            setNotice(operation === 'register' ? picked[0] + '번 증례를 등록했습니다.'
                : operation === 'remove' ? picked.length + '개 증례를 웹에서 삭제했습니다.'
                : picked.length + '개 증례를 갱신했습니다.');
            setSelected([]);
        } catch (reason) {
            setError((reason as Error).message);
            await load(true, undefined, operation === 'register').catch(() => {});
        } finally {
            setBusy(false);
        }
    };

    if (openCase) return <PblF2CasePage caseNumber={openCase} onClose={() => {
        setOpenCase(null);
        load(false).catch(reason => setError(reason.message));
    }} />;

    return (
        <section className="mx-auto max-w-6xl space-y-4 text-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-bold">{preview ? 'F2 PBL 로컬 체험' : 'Problem-Based Learning (PBL) for F2'}</h2>
                {canManage && <button type="button" className={button} disabled={busy} onClick={changeMode}>{managing ? '공개 증례 보기' : '증례 관리'}</button>}
            </div>
            {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">
                {error}
                {!catalog && <button type="button" className="ml-3 underline" onClick={() => {
                    setError('');
                    load(managing, undefined, operation === 'register').catch(reason => setError(reason.message));
                }}>다시 불러오기</button>}
            </div>}
            {notice && <p role="status" className="rounded-lg bg-teal-50 p-3 text-sm text-teal-950">{notice}</p>}
            {!catalog && !error && <p role="status">증례 목록을 불러오는 중입니다.</p>}
            {busy && <p role="status">선택한 증례를 처리하고 있습니다.</p>}
            {catalog && (managing ? (
                <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
                    <div role="group" aria-label="증례 관리 작업 선택" className="grid grid-cols-3 gap-2 text-sm">
                        {operations.map(item => <button key={item.id} type="button" aria-pressed={item.id === operation}
                            className={item.id === operation ? primary : button} disabled={busy} onClick={() => changeOperation(item.id)}>{item.label}</button>)}
                    </div>
                    <p className="text-sm text-slate-700">{setting.description}</p>
                    {needsFolder && <div className="flex flex-wrap items-center gap-2 text-sm">
                        <input ref={input} type="file" className="hidden" aria-label="PBL 원자료 폴더"
                            {...{ webkitdirectory: '', directory: '' }} multiple onChange={event => {
                                setFolders(groupFolderFiles(Array.from(event.currentTarget.files ?? [])));
                                event.currentTarget.value = '';
                                if (operation === 'register') setSelected([]);
                                setError('');
                            }} />
                        <button type="button" className={button} disabled={busy} onClick={() => input.current?.click()}>
                            {folders.size ? '원자료 폴더 변경' : 'PBL증례 폴더 선택'}
                        </button>
                        {folders.size > 0 && <span className="text-slate-600">원자료 폴더 선택됨</span>}
                    </div>}
                    {operation === 'register' ? (
                        <>
                            <label className="block text-sm font-semibold" htmlFor="pbl-new-source">등록할 새 증례</label>
                            <select id="pbl-new-source" className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
                                value={picked[0] ?? ''} disabled={busy || !candidates.length}
                                onChange={event => setSelected(event.currentTarget.value ? [event.currentTarget.value] : [])}>
                                <option value="">증례 선택</option>
                                {candidates.map(({ number, folder }, index) => <option key={number + '-' + index} value={number}>{number}번 · {folder}</option>)}
                            </select>
                            {!candidates.length && <p className="text-sm text-slate-600">
                                {catalog.local && !catalog.candidates && !error ? '원자료 폴더를 확인하고 있습니다.'
                                    : needsFolder && !folders.size ? '새 증례 폴더 또는 그 폴더가 들어 있는 PBL증례 폴더를 선택하세요.'
                                    : '미등록 증례 폴더가 없습니다. 예시 폴더 이름은 PBL_amc_F2_15_증례명입니다.'}
                            </p>}
                        </>
                    ) : (
                        <>
                            <div className="flex items-center gap-3 text-sm">
                                <label className="flex cursor-pointer items-center gap-2 font-semibold">
                                    <input type="checkbox" className="h-4 w-4 accent-teal-800" checked={allSelected}
                                        ref={element => { if (element) element.indeterminate = picked.length > 0 && !allSelected; }}
                                        disabled={busy || confirming || !listed.length}
                                        onChange={event => setSelected(event.target.checked ? listed.map(item => item.number) : [])} />
                                    전체 선택
                                </label>
                                <span className="text-slate-600">{picked.length}개 선택</span>
                            </div>
                            <ul className="divide-y divide-slate-100">
                                {listed.map(item => <li key={item.number}>
                                    <label className="flex cursor-pointer items-center gap-3 py-2.5">
                                        <input type="checkbox" aria-label={item.number + '번 증례 선택'} checked={picked.includes(item.number)}
                                            disabled={busy || confirming} onChange={event => setSelected(event.target.checked
                                                ? [...picked, item.number] : picked.filter(number => number !== item.number))}
                                            className="h-4 w-4 shrink-0 accent-teal-800" />
                                        <span className="font-semibold tabular-nums text-teal-800">{item.number}</span>
                                        <span className="min-w-0 flex-1">{item.title}</span>
                                        <span className="shrink-0 text-sm text-slate-600">{item.active ? '공개' : '웹에서 삭제됨'}</span>
                                    </label>
                                </li>)}
                            </ul>
                            {!listed.length && <p className="text-sm text-slate-600">삭제할 공개 증례가 없습니다.</p>}
                        </>
                    )}
                    {confirming && <p role="status" className="text-sm font-semibold text-red-900">
                        {picked.length}개 증례를 학습 목록에서 내리시겠습니까?
                    </p>}
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm">
                        <button type="button" className={operation === 'remove' ? danger : primary}
                            disabled={busy || !picked.length || (needsFolder && !folders.size)} onClick={submit}>
                            {operation === 'register' ? '증례 등록' : operation === 'update' ? '선택 증례 갱신' : confirming ? '삭제 확인' : '선택 증례 삭제'}
                        </button>
                        {confirming && <button type="button" className={button} onClick={() => setConfirming(false)}>취소</button>}
                    </div>
                </div>
            ) : (
                catalog.cases.length ? <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {catalog.cases.map(item => {
                        const label = <><span className="text-sm font-bold tabular-nums text-teal-800">{item.number}</span><span className="font-semibold">{item.title}</span></>;
                        const style = 'flex h-full w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-teal-700 hover:bg-teal-50';
                        return <li key={item.number}>{preview ? <Link className={style} href={'/pbl-preview/' + item.number} prefetch={false}>{label}</Link>
                            : <button type="button" className={style} onClick={() => setOpenCase(item.number)}>{label}</button>}</li>;
                    })}
                </ul> : <p role="status" className="rounded-lg bg-slate-50 p-5 text-slate-700">공개된 증례가 없습니다.</p>
            ))}
        </section>
    );
}

