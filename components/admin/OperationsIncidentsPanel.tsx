'use client';

import { useEffect, useState } from 'react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import type { Incident, IncidentAction, IncidentKind, IncidentReview } from '@/lib/operations-incidents';
import type { OperationsHealth } from '@/lib/operations-health';

const API='/api/admin/operations-incidents';
const kinds: Array<{kind:IncidentKind;label:string}>=[{kind:'analysis',label:'분석 장애'},{kind:'result-mail',label:'수행 결과 메일'},{kind:'education-mail',label:'교육관리 메일'},{kind:'legacy-analysis',label:'과거 미종료 분석'}];
const labels:Record<IncidentAction,string>={retry:'재처리 요청',received:'수신 확인',exclude:'발송 제외',acknowledge:'재제출 안내 완료'};
const descriptions:Record<IncidentAction,string>={retry:'선택한 장애를 다시 처리하도록 요청합니다.',received:'실제 수신을 확인한 메일을 처리 완료로 기록합니다.',exclude:'선택한 메일을 이후 발송 대상에서 제외합니다.',acknowledge:'분석 실패에 대한 원본 재제출 안내 완료를 기록합니다.'};
const identify=(row:Incident)=>`${row.kind}:${row.id}:${row.recipient??''}`;
const date=(at:number)=>at?new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'확인 불가';
const reasonLabels:Record<string,string>={acceptance_unknown:'SMTP 접수 여부 확인 필요',smtp_failed:'SMTP 발송 실패',smtp_retry:'자동 재시도 대기',admin_retry:'관리자 재시도 요청'};
type Dashboard={cycleId:string;phase:string;items:Incident[];history:IncidentReview[];health:OperationsHealth[]};
const stateLabels:Record<string,string>={pending:'대기',processing:'진행 중',completed:'분석 완료',failed:'실패',sent:'접수/수신 확인',sending:'발송 중',uncertain:'확인 필요',skipped:'발송 제외',declined:'발송 제외',retry_ready:'관리자 발송 승인 대기'};
const healthLabels:Record<OperationsHealth['state'],string>={success:'정상',failure:'실패',stale:'예정 실행 지연',paused:'교육주기 중단',unobserved:'첫 실행 대기'};
const countLabels:Record<string,string>={pending:'대기',processing:'진행 중',delayed:'지연',dispatchDue:'처리 대상',submissionPending:'제출 완료 대기',due:'발송 예정',errors:'오류',reviewRequired:'확인 필요',expiredSending:'발송 중 만료',resultReviewRequired:'수행 메일 확인',videosDeleted:'제출 영상 삭제',videosFailed:'영상 삭제 실패',visualizationDeleted:'시각화 삭제',visualizationFailed:'시각화 삭제 실패',temporaryUploadsDeleted:'임시 업로드 삭제',temporaryUploadsFailed:'임시 삭제 실패'};
const actionLabel=(kind:IncidentKind,action:IncidentAction)=>kind==='legacy-analysis'&&action==='acknowledge'?'과거 기록 검토 완료':labels[action];

export default function OperationsIncidentsPanel({onPendingChanged}:{onPendingChanged:()=>void}) {
    const [data,setData]=useState<Dashboard|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[healthError,setHealthError]=useState('');
    const [kind,setKind]=useState<IncidentKind>('analysis'),[selected,setSelected]=useState<string[]>([]),[refresh,setRefresh]=useState(0);
    const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[action,setAction]=useState<IncidentAction|null>(null),[note,setNote]=useState('');
    useEffect(()=>{
        const controller=new AbortController();setLoading(true);setError('');setHealthError('');
        void (async()=>{try{
            const response=await authenticatedFetch(API,{signal:controller.signal});const result=await response.json();
            if(!response.ok)throw new Error(result.error||'운영장애 조회 실패');
            if(!controller.signal.aborted){setData(result);setSelected([]);}
        }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'운영장애 조회 실패');}
        finally{if(!controller.signal.aborted)setLoading(false);}})();
        return()=>controller.abort();
    },[refresh]);
    const loadedCycleId=data?.cycleId;
    useEffect(()=>{
        if(busy||action||selected.length||loading||!loadedCycleId)return;
        const controller=new AbortController();let checking=false;
        const timer=window.setInterval(()=>{if(checking||document.visibilityState!=='visible')return;checking=true;
            void(async()=>{try{
                const response=await authenticatedFetch(`${API}?healthOnly=1`,{signal:controller.signal});
                if(!response.ok)throw new Error('감시 상태 갱신 실패');
                const latest=await response.json() as Pick<Dashboard,'cycleId'|'phase'|'health'>;
                if(controller.signal.aborted)return;
                setHealthError('');
                if(latest.cycleId!==loadedCycleId){setRefresh(value=>value+1);return;}
                setData(current=>current?{...current,phase:latest.phase,health:latest.health}:current);
            }catch{if(!controller.signal.aborted)setHealthError('감시 상태 갱신 실패 · 새로고침하여 다시 확인하세요.');}
            finally{checking=false;}})();
        },60_000);
        return()=>{controller.abort();window.clearInterval(timer);};
    },[busy,action,selected.length,loading,loadedCycleId]);
    const rows=data?.items.filter(row=>row.kind===kind)??[];
    const selectable=rows.filter(row=>row.actions.length>0);
    const picked=selectable.filter(row=>selected.includes(identify(row)));
    const all=picked.length>0&&picked.length===selectable.length;
    const possible=(['retry','received','exclude','acknowledge'] as IncidentAction[]).filter(value=>picked.length&&picked.every(row=>row.actions.includes(value)));
    const actionText=kind==='analysis'?'기존 분석의 시간·시도 한도 내에서 재처리 대기열에 등록합니다. 실패로 종료된 분석은 원본 재제출이 필요합니다.':kind==='result-mail'?'확정된 재시도 요청은 다음 서버 자동 처리에서 발송될 수 있습니다. 기존 수신 권한을 다시 확인합니다.':'재시도 요청은 자동 관리의 미발송 승인 목록으로 이동합니다. 관리자 발송 승인이 필요합니다.';

    async function apply(){
        if(!data||!action||!possible.includes(action)||note.trim().length<2||busy)return;
        setBusy(true);setError('');setNotice('');
        let processed=0,failed=0;
        for(const row of picked){
            try{
                const response=await authenticatedFetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:row.kind,id:row.id,recipient:row.recipient,version:row.version,cycleId:data.cycleId,action,note:note.trim()})});
                if(response.ok)processed++;else failed++;
            }catch{failed++;}
        }
        setNotice(`${actionLabel(kind,action)} ${processed}건 처리${failed?` · 상태 변경 또는 처리 실패 ${failed}건 (새로 조회)` : ''}`);
        setAction(null);setNote('');setBusy(false);setSelected([]);setRefresh(value=>value+1);
        if(kind==='education-mail')onPendingChanged();
    }

    return <section className="min-w-0 space-y-4 text-slate-900" aria-label="운영장애 관리">
        <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-lg font-bold">운영장애 관리</h1>
            <button type="button" title="현재 교육주기의 분석과 메일 장애를 다시 조회합니다." disabled={loading||busy} onClick={()=>setRefresh(value=>value+1)} className="rounded border bg-white px-3 py-1.5 text-sm disabled:opacity-50">새로고침</button></header>
        <div className="rounded-lg border bg-white p-3" aria-label="자동 감시 상태">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">자동 감시 상태</h2><a href="https://console.cloud.google.com/monitoring/alerting/policies?project=amcgi-bulletin" target="_blank" rel="noreferrer" title="Google Cloud Monitoring의 경보 정책을 엽니다." className="text-xs font-medium text-blue-700 underline">Cloud Monitoring 경보 정책</a></div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">{(data?.health??[]).map(row=><article key={row.id} className="rounded border border-slate-200 p-3 text-xs">
                <div className="flex flex-wrap justify-between gap-1"><h3 className="font-semibold text-sm">{row.label}</h3><span className={`rounded px-2 py-0.5 ${row.state==='success'?'bg-emerald-50 text-emerald-800':row.state==='failure'||row.state==='stale'?'bg-red-50 text-red-800':'bg-amber-50 text-amber-800'}`}>{healthLabels[row.state]}</span></div>
                <dl className="mt-2 space-y-1 text-slate-600"><div><dt className="inline font-medium">최근 실행 </dt><dd className="inline">{date(row.lastFinishedAt)}</dd></div><div><dt className="inline font-medium">최근 성공 </dt><dd className="inline">{date(row.lastSuccessAt)}</dd></div><div><dt className="inline font-medium">최근 실패 </dt><dd className="inline">{date(row.lastFailureAt)}</dd></div></dl>
                {Object.keys(row.counts).length>0&&<div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t pt-2">{Object.entries(row.counts).filter(([key])=>countLabels[key]).map(([key,value])=><span key={key} className={['delayed','errors','reviewRequired','expiredSending','resultReviewRequired'].includes(key)&&value>0?'font-semibold text-red-700':'text-slate-600'}>{countLabels[key]} {value}</span>)}</div>}
            </article>)}</div>
            {!data?.health?.length&&<p className="text-sm text-slate-500">감시 상태 조회 중…</p>}
            {healthError&&<p role="alert" className="mt-2 text-xs text-red-700">{healthError}</p>}
            <p className="mt-2 text-xs text-slate-500">감시 상태는 1분마다 갱신됩니다. 장애 목록은 새로고침으로 조회하며 경보 정책이 설정되면 접속 여부와 관계없이 클라우드에서 감시합니다.</p>
        </div>
        <p className="text-sm text-slate-600">5분 이상 분석·수행 결과 메일 지연, 발송 실패 및 SMTP 접수 여부 확인이 필요한 건을 표시합니다. SMTP 접수 성공만으로 실제 수신 여부를 알 수 없습니다.</p>
        <div className="flex flex-wrap gap-2">{kinds.map(item=><button type="button" key={item.kind} disabled={busy} title={`${item.label} 목록을 표시합니다.`} onClick={()=>{setKind(item.kind);setSelected([]);setAction(null);setNotice('');}} className={`rounded border px-3 py-2 text-sm ${kind===item.kind?'border-blue-700 bg-blue-700 text-white':'bg-white'}`}>{item.label} {data?.items.filter(row=>row.kind===item.kind).length??'–'}건</button>)}</div>
        {kind==='legacy-analysis'&&<p className="rounded bg-slate-50 p-2 text-sm text-slate-700">이전 분석 원본은 보존하고 검토 완료 이력을 별도로 저장합니다.</p>}
        {data&&data.phase!=='active'&&<p role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-900">교육주기 초기화·명단 교체 중에는 장애 처리 요청이 중단됩니다.</p>}
        {error&&<p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">{error}</p>}
        {notice&&<p role="status" className="rounded bg-emerald-50 p-2 text-sm text-emerald-800">{notice}</p>}
        <div className="rounded-lg border bg-white p-3">
            <div className="mb-3 flex flex-wrap items-center gap-2"><span className="mr-auto text-sm">전체 {rows.length}건 · 선택 {picked.length}건</span>
                {possible.map(value=><button type="button" key={value} title={kind==='legacy-analysis'?'이전 분석의 검토 이력만 기록합니다.':descriptions[value]} disabled={loading||busy||data?.phase!=='active'} onClick={()=>{setAction(value);setNote('');}} className="rounded border border-blue-700 px-3 py-1.5 text-sm text-blue-700 disabled:opacity-50">{value==='retry'&&kind!=='analysis'?'미수신 확인 후 재시도':actionLabel(kind,value)}</button>)}
            </div>
            {picked.length>0&&!possible.length&&<p className="mb-2 text-sm text-amber-800">같은 처리 방법을 선택할 수 있는 건을 함께 선택하세요.</p>}
            <div className="max-h-[65vh] overflow-auto"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-100"><tr>
                <th className="p-2"><input type="checkbox" aria-label="처리 가능한 전체 장애 선택" title="현재 탭에서 처리 가능한 모든 장애를 선택합니다." checked={all} disabled={busy||!selectable.length} ref={element=>{if(element)element.indeterminate=picked.length>0&&!all;}} onChange={event=>setSelected(event.target.checked?selectable.map(identify):[])} /></th>
                <th className="p-2">대상</th><th className="p-2">상태·사유</th><th className="p-2">시각·시도</th><th className="p-2">가능한 처리</th></tr></thead><tbody>
                {rows.map(row=><tr key={identify(row)} className="border-t align-top"><td className="p-2"><input type="checkbox" aria-label={`${row.title} 선택`} title="이 장애를 일괄 처리 대상으로 선택합니다." disabled={!row.actions.length||busy} checked={selected.includes(identify(row))} onChange={event=>setSelected(values=>event.target.checked?[...values,identify(row)]:values.filter(value=>value!==identify(row)))} /></td>
                    <td className="p-2"><div className="font-medium">{row.title||row.id}</div>{row.recipient&&<div className="break-all text-xs text-slate-600">{row.recipient}</div>}{row.messageId&&<details className="mt-1 text-xs text-slate-500"><summary title="메일 서버 기록에서 찾을 식별번호를 표시합니다.">메일 식별번호</summary><span className="break-all select-all">{row.messageId}</span></details>}</td>
                    <td className="p-2"><div className="font-medium text-amber-800">{row.state}</div><div className="text-xs text-slate-600">{reasonLabels[row.detail]||row.detail}</div></td>
                    <td className="p-2 whitespace-nowrap">{date(row.at)}{row.attempts!==undefined&&<div className="text-xs text-slate-600">{row.attempts}회</div>}</td>
                    <td className="p-2 text-xs text-slate-600">{row.actions.map(value=>actionLabel(row.kind,value)).join(' · ')||(row.kind==='legacy-analysis'?'기록 보존':'자동 처리 대기')}</td></tr>)}
            </tbody></table>{loading?<p className="p-4 text-center text-sm text-slate-500">조회 중…</p>:rows.length===0&&!error?<p className="p-4 text-center text-sm text-slate-500">확인할 장애가 없습니다.</p>:null}</div>
        </div>
        <details className="rounded border bg-white p-3"><summary title="최근 관리자 조치와 현재 처리 상태를 표시합니다." className="cursor-pointer font-medium">최근 처리 결과</summary>
            <div className="mt-2 max-h-64 overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-2">대상</th><th className="p-2">조치 시각</th><th className="p-2">조치·근거</th><th className="p-2">현재 상태</th></tr></thead><tbody>{data?.history.filter(row=>row.kind===kind).map((row,index)=><tr key={`${row.at}:${index}`} className="border-t"><td className="p-2">{row.title}</td><td className="p-2">{date(row.at)}</td><td className="p-2">{actionLabel(row.kind,row.action)} · {row.note}</td><td className="p-2">{stateLabels[row.state]||row.state}</td></tr>)}</tbody></table>{!data?.history.some(row=>row.kind===kind)&&<p className="p-2 text-slate-500 text-xs">아직 처리한 내역이 없습니다.</p>}</div>
        </details>
        {action&&<div role="dialog" aria-modal="true" aria-label="장애 처리 확인" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><div className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 shadow-xl">
            <h2 className="font-bold">{actionLabel(kind,action)} · {picked.length}건</h2>
            <p className="text-sm">{kind==='legacy-analysis'?'과거 미종료 분석의 검토 이력만 추가합니다. 원본 분석 기록과 수료 상태를 보존합니다.':action==='retry'?actionText:action==='received'?'실제로 메일을 받았는지 확인한 경우만 선택하세요.':action==='exclude'?'선택한 메일을 발송 대상에서 제외합니다.':'원본 재제출이 필요하다는 안내를 완료한 건을 기록합니다.'}</p>
            {action==='retry'&&kind!=='analysis'&&<p className="rounded bg-amber-50 p-2 text-sm text-amber-900">수신자에게 확인하여 기존 메일을 받지 않았음을 확인한 건만 재시도하세요.</p>}
            <label className="block text-sm font-medium">처리 사유·확인 근거<textarea value={note} maxLength={500} disabled={busy} onChange={event=>setNote(event.target.value)} className="mt-1 w-full rounded border p-2" rows={3} placeholder="확인한 내용 또는 조치 사유" /></label>
            <div className="flex justify-end gap-2"><button type="button" title="요청을 취소하고 장애 목록으로 돌아갑니다." disabled={busy} onClick={()=>setAction(null)} className="rounded border px-3 py-2 text-sm">취소</button><button type="button" title="입력한 사유와 선택한 장애의 처리 요청을 저장합니다." disabled={busy||note.trim().length<2} onClick={()=>void apply()} className="rounded bg-blue-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">{busy?'처리 중…':'확인하고 처리'}</button></div>
        </div></div>}
    </section>;
}
