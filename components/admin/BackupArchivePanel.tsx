'use client';
import {joiningDateLabel,joiningSourceLabel} from '@/lib/user-roster';
import {createArchiveCsv} from '@/lib/archive-csv';
import {saveArchiveCsv,type CsvDirectoryPicker} from '@/lib/archive-csv-save';
import {useCallback,useEffect,useState} from 'react';
import {authenticatedFetch} from '@/lib/client-authenticated-fetch';
import {TRAINING_RESET_LOCAL_ORIGIN,isTrainingCycleHelperHealth} from '@/lib/training-cycle-config';
import {ARCHIVE_KINDS,SAMPLE_ARCHIVE,sampleArchive,type ArchiveKind,type ArchiveSummary,type ArchiveView} from '@/lib/training-cycle-archive-types';
export default function BackupArchivePanel({sample=false}:{sample?:boolean}) {
    const [demo,setDemo]=useState(sample),[archives,setArchives]=useState<ArchiveSummary[]>(sample?[SAMPLE_ARCHIVE]:[]),[selected,setSelected]=useState(sample?'sample':'');
    const [kind,setKind]=useState<ArchiveKind>('report'),[institution,setInstitution]=useState(''),[query,setQuery]=useState(''),[page,setPage]=useState(0),[position,setPosition]=useState('');
    const [view,setView]=useState<ArchiveView|null>(sample?sampleArchive('report'):null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[destination,setDestination]=useState('');
    const [exporting,setExporting]=useState(false),[exportYear,setExportYear]=useState(sample?'2026':''),[csvReady,setCsvReady]=useState(sample),[exportNotice,setExportNotice]=useState(''),[joiningReady,setJoiningReady]=useState(sample);
    const loadArchives=useCallback(async()=>{
        setError('');setView(null);setSelected('');setArchives([]);setExportYear('');setCsvReady(demo);setJoiningReady(demo);setExportNotice('');
        if(demo){setArchives([SAMPLE_ARCHIVE]);setSelected('sample');return;}
        setBusy(true);
        try {
            const health=await fetch(TRAINING_RESET_LOCAL_ORIGIN+'/health',{signal:AbortSignal.timeout(3000)}).then(r=>r.json());
            if(!isTrainingCycleHelperHealth(health,window.location.origin))throw Error('최신 PC 도우미와 이 PC의 백업 경로를 확인해 주세요.');
            setDestination(health.destination);setCsvReady(health.archiveCsvVersion===1);setJoiningReady(health.archiveJoiningVersion===1);setKind(current=>health.archiveJoiningVersion!==1&&current==='roster'?'report':current);
            const response=await authenticatedFetch(TRAINING_RESET_LOCAL_ORIGIN+'/archives');
            const data=await response.json();if(!response.ok)throw Error(data.error||'백업 목록을 읽지 못했습니다.');
            setArchives(data.archives);setSelected(data.archives[0]?.id||'');
        }catch(e){setError(e instanceof Error?e.message:'PC 도우미 연결을 확인해 주세요.');}finally{setBusy(false);}
    },[demo]);
    useEffect(()=>{void loadArchives();},[loadArchives]);
    useEffect(()=>{
        if(!selected)return;
        if(demo){const sampleView=sampleArchive(kind,page,institution,query,position);setView(sampleView);setExportYear(y=>y||sampleView.year||'');return;}
        const controller=new AbortController();setBusy(true);setError('');setView(null);
        const params=new URLSearchParams({archive:selected,type:kind,page:String(page),institution,position,q:query});
        void authenticatedFetch(TRAINING_RESET_LOCAL_ORIGIN+'/archive?'+params,{signal:controller.signal}).then(async r=>{
            const data=await r.json();if(!r.ok)throw Error(data.error);if(!controller.signal.aborted){setView(data);setExportYear(y=>y||data.year||'');}
        }).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});
        return()=>controller.abort();
    },[demo,selected,kind,institution,query,page,position]);
    async function exportCsv() {
        const picker=(window as Window&{showDirectoryPicker?:CsvDirectoryPicker}).showDirectoryPicker;
        if(!picker){setError('이 브라우저에서는 폴더를 선택할 수 없습니다. Chrome 또는 Edge에서 열어 주세요.');return;}
        const selection={archive:selected,type:kind,institution,position,q:query,year:exportYear};
        setExporting(true);setError('');setExportNotice('');
        try {
            const result=await saveArchiveCsv({chooseDirectory:options=>picker.call(window,options),load:async()=>{
                if(demo)return createArchiveCsv(sampleArchive(kind,0,institution,query,position,true),exportYear);
                const response=await authenticatedFetch(TRAINING_RESET_LOCAL_ORIGIN+'/archive-export?'+new URLSearchParams(selection));
                const data=await response.json();if(!response.ok)throw Error(data.error||'CSV 기록을 읽지 못했습니다.');return data;
            },confirmOverwrite:name=>window.confirm('선택한 폴더에 '+name+' 파일이 있습니다. 이 CSV 파일을 덮어쓸까요?')});
            setExportNotice(result.cancelled?'CSV 출력을 취소했습니다.':String(result.records)+'건을 '+result.directory+' 폴더의 '+result.fileName+' 파일로 저장했습니다.');
        }catch(e){if((e as {name?:string}).name==='AbortError')setExportNotice('CSV 출력을 취소했습니다.');else setError(e instanceof Error?e.message:'CSV 저장에 실패했습니다.');}
        finally{setExporting(false);}
    }
    async function download(entry:string) {
        try {
            const response=await authenticatedFetch(TRAINING_RESET_LOCAL_ORIGIN+'/archive-file?'+new URLSearchParams({archive:selected,entry}));
            if(!response.ok)throw Error('첨부 검증 또는 다운로드에 실패했습니다.');
            const url=URL.createObjectURL(await response.blob()),a=document.createElement('a');
            a.href=url;a.download=decodeURIComponent(response.headers.get('X-Archive-Filename')||'백업첨부');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        }catch(e){setError(e instanceof Error?e.message:'다운로드 실패');}
    }
    return <section className="space-y-4 text-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">이전 기록 조회</h1>
            <div className="flex gap-2"><button type="button" disabled={exporting} title="운영 자료를 읽지 않고 가상의 백업 표본을 표시합니다." onClick={()=>{setDemo(!demo);setPage(0);setInstitution('');setPosition('');setQuery('');}} className="rounded border px-3 py-2">{demo?'실제 백업 조회':'가상 자료 보기'}</button>
            <button type="button" disabled={exporting} title="이 PC에서 동기화된 백업 목록을 다시 읽습니다. 복구·삭제하지 않습니다." onClick={()=>void loadArchives()} className="rounded border px-3 py-2">목록 새로고침</button>
            <button type="button" title="현재 조건에 맞는 전체 페이지 기록을 CSV로 출력합니다. 탐색기에서 저장 폴더를 선택합니다." disabled={exporting||busy||!view?.total||!csvReady||!/^(?:20|21)\d{2}$/.test(exportYear)} onClick={()=>void exportCsv()} className="rounded bg-emerald-700 px-3 py-2 text-white disabled:opacity-50">{exporting?'CSV 저장 중…':'CSV로 출력'}</button></div></div>
        <p className="rounded bg-blue-50 p-3">{demo?'가상 자료 표본 — 실제 사용자·성적은 포함하지 않습니다.':'검증된 로컬 백업을 읽기 전용으로 조회합니다. Firebase에 복원하거나 현재 기록을 변경하지 않습니다.'}</p>
        {!demo&&<p className="text-sm break-all">이 PC의 백업 위치: {destination||'도우미 연결 후 표시'} · 다른 PC에서는 OneDrive 동기화와 도우미 연결이 필요합니다.</p>}
        <div className="flex flex-wrap gap-3">
            <label>교육주기 <select aria-label="백업 교육주기" disabled={exporting} value={selected} onChange={e=>{setSelected(e.target.value);setPage(0);setExportYear('');}} className="rounded border p-2"><option value="">선택</option>{archives.map(a=><option key={a.id} value={a.id}>{a.label} · {a.createdAt.slice(0,10)}</option>)}</select></label>
            <label>기록 종류 <select aria-label="백업 기록 종류" disabled={exporting} value={kind} onChange={e=>{setKind(e.target.value as ArchiveKind);setInstitution('');setPosition('');setQuery('');setPage(0);}} className="rounded border p-2">{Object.entries(ARCHIVE_KINDS).map(([id,label])=><option key={id} value={id} disabled={id==='roster'&&!joiningReady}>{label}</option>)}</select></label>
            <label>기관 <select aria-label="백업 기관" disabled={exporting} value={institution} onChange={e=>{setInstitution(e.target.value);setPage(0);}} className="rounded border p-2"><option value="">전체 기관</option>{view?.institutions.map(x=><option key={x}>{x}</option>)}</select></label>
            <label>지위 <select aria-label="백업 지위" disabled={exporting} value={position} onChange={e=>{setPosition(e.target.value);setPage(0);}} className="rounded border p-2"><option value="">전체 지위</option>{view?.positions?.map(x=><option key={x}>{x}</option>)}</select></label>
            <input disabled={exporting} aria-label="백업 이름 검색" placeholder={kind==='report'?'이름·이메일 검색':'이름·이메일·과정 검색'} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} className="rounded border p-2"/>
            <label>년도(파일명) <input aria-label="CSV 파일명 년도" disabled={exporting} inputMode="numeric" maxLength={4} placeholder="예: 2026" value={exportYear} onChange={e=>setExportYear(e.target.value)} className="w-24 rounded border p-2"/></label>
        </div>
        <p className="text-sm text-slate-600">CSV는 현재 조건의 전체 기록을 년도_센터_지위_이름_백업종류.csv로 저장합니다. 여러 항목이 포함되면 전체센터·전체지위·전체이름으로 표시합니다.</p>
        {!demo&&view&&!csvReady&&<p role="status">CSV 출력을 사용하려면 이 PC의 백업 도우미를 최신 버전으로 갱신해 주세요.</p>}
        {!demo&&view&&!joiningReady&&<p role="status">명단·합류정보 조회는 최신 PC 도우미에서 지원합니다. 도우미를 갱신해 주세요.</p>}
        {exportNotice&&<p role="status" className="rounded bg-emerald-50 p-3 text-emerald-950">{exportNotice}</p>}
        {error&&<p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
        {busy&&<p role="status">백업 무결성을 확인하고 기록을 읽는 중…</p>}
        {view&&<><p role="status">{view.label} · {ARCHIVE_KINDS[kind]} · {view.total}건</p><div className="max-h-[60vh] overflow-auto rounded border">
            <table className="w-full border-collapse text-sm"><tbody>{view.table?view.table.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j} style={view.inapplicableCells?.some(([r,c])=>r===i&&c===j)?{background:'#e5e7eb',color:'#4b5563'}:undefined} title={view.inapplicableCells?.some(([r,c])=>r===i&&c===j)?'합류 전 마감 · 비활성 표시 (기존 성적 보존)':undefined} className={'border p-2 '+(i<3?'bg-slate-100 font-semibold':'')}>{String(cell??'')}</td>)}</tr>):<>
                <tr className="bg-slate-100">{(kind==='roster'?['기관','지위','이름','정보 종류','판정 합류일','판정 기준','세부 기록']:['기관','지위','이름','과정','일시','결과','세부 기록']).map(x=><th key={x} className="border p-2 text-left">{x}</th>)}</tr>
                {view.rows.map(row=><tr key={row.id}><td className="border p-2">{row.institution}</td><td className="border p-2">{row.position||'미상'}</td><td className="border p-2">{row.name}<div className="text-xs">{row.email}</div></td><td className="border p-2">{row.module}</td><td className="border p-2">{kind==='roster'?joiningDateLabel(row.joining?.effectiveAt):row.at}</td><td className="border p-2">{kind==='roster'?joiningSourceLabel(row.joining):row.status}</td><td className="border p-2"><details><summary title="이 백업 기록의 상세 내용을 펼칩니다.">내용 보기</summary><pre className="max-w-lg whitespace-pre-wrap break-all">{kind==='roster'?['지정 합류일: '+(row.joining?.manualDate||'정보 없음'),'최초 등록일(UTC): '+(row.joining?.registeredAt||'정보 없음'),'판정 합류일: '+(joiningDateLabel(row.joining?.effectiveAt)||'정보 없음'),'기준: '+joiningSourceLabel(row.joining)].join('\n'):row.details}</pre></details>{row.attachment&&!demo&&<button type="button" title="검증된 백업 첨부를 PC에 다운로드합니다." className="text-blue-800 underline" onClick={()=>void download(row.attachment!)}>평가서·원본 다운로드</button>}</td></tr>)}</>}
            </tbody></table></div><div className="flex gap-3"><button type="button" title="이전 100개 기록을 표시합니다." disabled={page===0||busy||exporting} onClick={()=>setPage(x=>x-1)} className="rounded border px-3 py-1">이전</button><span>{page+1} 페이지</span><button type="button" title="다음 100개 기록을 표시합니다." disabled={(page+1)*100>=view.total||busy||exporting} onClick={()=>setPage(x=>x+1)} className="rounded border px-3 py-1">다음</button></div></>}
        <p className="text-sm text-slate-600">제출 동영상은 백업하지 않으므로 과거 영상 재생·재분석은 제공하지 않습니다. 보존한 결과·평가서와 이수 기록을 확인할 수 있습니다.</p>
    </section>;
}