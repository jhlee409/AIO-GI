'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';

interface Report { id: string; fileName: string; name: string; position: string; hospital: string; updated: string }

function ReportView() {
    const { user, loading } = useAuth();
    const params = useSearchParams();
    const requested = params.get('report');
    const [reports, setReports] = useState<Report[]>([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const download = useCallback(async (id: string) => {
        setBusy(true); setError('');
        try {
            const response = await authenticatedFetch('/api/emt-report?report=' + encodeURIComponent(id));
            if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || '평가서를 다운로드하지 못했습니다.');
            const name = /filename\*=UTF-8''(.+)$/.exec(response.headers.get('content-disposition') || '')?.[1];
            const url = URL.createObjectURL(await response.blob());
            const link = document.createElement('a');
            link.href = url;
            link.download = name ? decodeURIComponent(name) : 'EMT-평가서.txt';
            document.body.appendChild(link);
            link.click(); link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (err) { setError(err instanceof Error ? err.message : '다운로드하지 못했습니다.'); }
        finally { setBusy(false); }
    }, []);
    useEffect(() => {
        if (!user || requested) return;
        let current = true;
        authenticatedFetch('/api/emt-report').then(async response => {
            if (!response.ok) throw new Error('평가서 목록을 조회하지 못했습니다.');
            const data = await response.json();
            if (current) setReports(data.reports || []);
        }).catch(err => { if (current) setError(err.message); });
        return () => { current = false; };
    }, [user, requested]);

    return <section className="mx-auto max-w-3xl space-y-4 p-6 text-slate-900">
        <h1 className="text-xl font-semibold">EMT / EMT-L 평가서</h1>
        {loading ? <p>로그인 상태를 확인하고 있습니다.</p> : !user ?
            <Link className="rounded bg-blue-700 px-4 py-2 text-white" href={'/login?emtReport=' + encodeURIComponent(requested || '')}>로그인 후 평가서 확인</Link> : <>
            {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-700">{error}</p>}
            {requested ? <div className="flex flex-wrap items-center gap-3">
                <button className="rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-50" disabled={busy} onClick={() => void download(requested)}>평가서 다운로드</button>
                <Link href="/emt-report" className="text-blue-700 underline">조회 가능한 평가서 목록</Link>
            </div> : <div className="divide-y rounded border">{reports.length ? reports.map(report =>
                <div key={report.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div><p className="font-medium">{report.fileName}</p><p className="text-xs text-slate-500">{report.hospital} {report.updated ? new Date(report.updated).toLocaleDateString('ko-KR') : ''}</p></div>
                    <button className="rounded border px-3 py-1 text-blue-700" disabled={busy} onClick={() => void download(report.id)}>다운로드</button>
                </div>) : <p className="p-4 text-slate-600">조회 가능한 평가서가 없습니다.</p>}</div>}
        </>}
    </section>;
}

export default function EmtReportPage() {
    return <Suspense fallback={<p>평가서를 불러오는 중입니다.</p>}><ReportView /></Suspense>;
}
