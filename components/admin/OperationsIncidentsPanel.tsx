'use client';

import { useEffect, useState } from 'react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import type { Incident, IncidentAction, IncidentKind, IncidentReview } from '@/lib/operations-incidents';
import type { OperationsHealth } from '@/lib/operations-health';

const API='/api/admin/operations-incidents';
const kinds: Array<{kind:IncidentKind;label:string;description:string}>=[
    {kind:'analysis',label:'분석 장애',description:'현재 교육주기의 서버 분석 실패와 5분 이상 갱신되지 않은 분석을 확인합니다. 재처리는 기존 시간·시도 한도 안에서 가능한 건만 요청할 수 있습니다.'},
    {kind:'result-mail',label:'수행 결과 메일',description:'수행 결과 메일의 발송 실패·지연과 접수 또는 수신 여부를 확인해야 하는 건입니다. 실제 수신자에게 확인한 뒤 수신 확인·재시도·발송 제외를 선택하세요.'},
    {kind:'legacy-analysis',label:'과거 미종료 분석',description:'이전 형식 또는 다른 교육주기의 미종료 분석을 확인합니다. 검토 완료 이력만 남기며 원래 분석·영상·수료 기록은 보존합니다.'},
    {kind:'browser',label:'브라우저 오류',description:'로그인한 사용자의 화면에서 수집된 JavaScript·Promise·화면 복구 오류 등 최소 진단정보입니다. 검토 완료는 진단에만 기록하며 학습 성적을 바꾸지 않습니다.'},
    {kind:'upload',label:'업로드 실패',description:'업로드 주소 준비·이미지 검사 요청·파일 전송·제출 등록 확인 단계의 실패입니다. 접수 여부 확인 필요인 경우 최근 분석 상태나 제출 영상 조회에서 기존 접수 여부부터 확인하세요.'},
];
const labels:Record<IncidentAction,string>={retry:'재처리 요청',received:'수신 확인',exclude:'발송 제외',acknowledge:'재제출 안내 완료'};
const descriptions:Record<IncidentAction,string>={retry:'실제 미수신을 확인한 메일만 재시도 요청합니다. 확정된 요청은 다음 자동 처리에서 발송될 수 있습니다.',received:'실제 수신을 확인한 메일을 처리 완료로 기록합니다.',exclude:'선택한 수신자의 메일을 발송 대상에서 제외합니다. 학습 성적은 변경하지 않습니다.',acknowledge:'분석 실패에 대한 원본 재제출 안내 완료를 기록합니다.'};
const identify=(row:Incident)=>`${row.kind}:${row.id}:${row.recipient??''}`;
const date=(at:number)=>at?new Date(at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'확인 불가';
const reasonLabels:Record<string,string>={acceptance_unknown:'SMTP 접수 여부 확인 필요',smtp_failed:'SMTP 발송 실패',smtp_retry:'자동 재시도 대기',admin_retry:'관리자 재시도 요청'};
type Dashboard={cycleId:string;phase:string;items:Incident[];history:IncidentReview[];health:OperationsHealth[];clientLimited?:boolean;clientUnavailable?:boolean};
const stateLabels:Record<string,string>={pending:'대기',processing:'진행 중',completed:'분석 완료',failed:'실패',sent:'접수/수신 확인',sending:'발송 중',uncertain:'확인 필요',skipped:'발송 제외',declined:'발송 제외',retry_ready:'관리자 발송 승인 대기'};
const healthLabels:Record<OperationsHealth['state'],string>={success:'정상',failure:'실패',stale:'예정 실행 지연',paused:'교육주기 중단',unobserved:'첫 실행 대기'};
const countLabels:Record<string,string>={pending:'대기',processing:'진행 중',delayed:'지연',dispatchDue:'처리 대상',submissionPending:'제출 완료 대기',due:'발송 예정',errors:'오류',reviewRequired:'확인 필요',expiredSending:'발송 중 만료',resultReviewRequired:'수행 메일 확인',videosDeleted:'제출 영상 삭제',videosFailed:'영상 삭제 실패',visualizationDeleted:'시각화 삭제',visualizationFailed:'시각화 삭제 실패',temporaryUploadsDeleted:'임시 업로드 삭제',temporaryUploadsFailed:'임시 삭제 실패'};
const healthHelp:Record<OperationsHealth['id'],string>={
    'emt-reconcile':'서버 분석 대기열과 지연 작업의 최근 자동 점검 결과입니다. 개별 장애는 분석 장애 탭에서 확인하세요.',
    'result-mail':'수행 결과 메일의 최근 자동 처리 결과입니다. 정상 처리 표시만으로 실제 수신 여부가 확인되지는 않습니다.',
    'education-mail':'발송 실패·접수 불확실·발송 중 만료 기록의 최근 점검 결과입니다. 이 카드를 보는 것만으로 메일을 보내지 않습니다.',
    'analysis-server':'비공개 분석 서버의 연결 점검 결과입니다. 연결 검사에서 수행 동영상 분석을 새로 실행하지 않습니다.',
    cleanup:'제출 영상 등 기존 자동 정리 작업의 최근 실행 결과입니다. 이 카드를 보는 것만으로 자료를 삭제하지 않습니다.',
};
const healthStateHelp:Record<OperationsHealth['state'],string>={success:'최근 점검이 정상 종료됐습니다. 개별 장애가 모두 해결됐다는 뜻은 아니므로 아래 목록도 확인하세요.',failure:'최근 점검에서 오류가 기록됐습니다. 최근 실패 시각과 장애 목록을 확인하세요.',stale:'예정된 시간 안에 점검 결과가 갱신되지 않았습니다. 작업 실행 상태를 확인하세요.',paused:'교육주기 초기화 등으로 예정된 작업이 중단된 상태입니다.',unobserved:'저장된 점검 결과가 아직 없습니다. 실제 감시 연결 여부를 확인하세요.'};
const actionLabel=(kind:IncidentKind,action:IncidentAction)=>['browser','upload'].includes(kind)&&action==='acknowledge'?'장애 검토 완료':kind==='legacy-analysis'&&action==='acknowledge'?'과거 기록 검토 완료':labels[action];

export default function OperationsIncidentsPanel() {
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
    const selectedKind=kinds.find(item=>item.kind===kind);
    const selectable=rows.filter(row=>row.actions.length>0);
    const picked=selectable.filter(row=>selected.includes(identify(row)));
    const all=picked.length>0&&picked.length===selectable.length;
    const possible=(['retry','received','exclude','acknowledge'] as IncidentAction[]).filter(value=>picked.length&&picked.every(row=>row.actions.includes(value)));
    const actionText=kind==='analysis'?'기존 분석의 시간·시도 한도 내에서 재처리 대기열에 등록합니다. 실패로 종료된 분석은 원본 재제출이 필요합니다.':'확정된 재시도 요청은 다음 서버 자동 처리에서 발송될 수 있습니다. 기존 수신 권한을 다시 확인합니다.';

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
    }

    return <section className="min-w-0 space-y-4 text-slate-900" aria-label="운영장애 관리">
        <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-lg font-bold">운영장애 관리</h1>
            <button type="button" title="장애 목록·처리 이력과 자동 감시 상태를 다시 읽습니다. 조회만 하며 학습 기록이나 제출 자료를 변경하지 않습니다." disabled={loading||busy} onClick={()=>setRefresh(value=>value+1)} className="rounded border bg-white px-3 py-1.5 text-sm disabled:opacity-50">새로고침</button></header>
        <div className="rounded-lg border bg-white p-3" aria-label="자동 감시 상태">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">자동 감시 상태</h2><a href="https://console.cloud.google.com/monitoring/alerting/policies?project=amcgi-bulletin" target="_blank" rel="noreferrer" title="서버 자동 감시의 Cloud Monitoring 경보 정책을 새 창으로 엽니다." className="text-xs font-medium text-blue-700 underline">Cloud Monitoring 경보 정책</a></div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">{(data?.health??[]).map(row=><article key={row.id} title={healthHelp[row.id]} className="rounded border border-slate-200 p-3 text-xs">
                <div className="flex flex-wrap justify-between gap-1"><h3 className="font-semibold text-sm">{row.label}</h3><span title={healthStateHelp[row.state]} className={`rounded px-2 py-0.5 ${row.state==='success'?'bg-emerald-50 text-emerald-800':row.state==='failure'||row.state==='stale'?'bg-red-50 text-red-800':'bg-amber-50 text-amber-800'}`}>{healthLabels[row.state]}</span></div>
                <dl className="mt-2 space-y-1 text-slate-600"><div><dt className="inline font-medium">최근 실행 </dt><dd className="inline">{date(row.lastFinishedAt)}</dd></div><div><dt className="inline font-medium">최근 성공 </dt><dd className="inline">{date(row.lastSuccessAt)}</dd></div><div><dt className="inline font-medium">최근 실패 </dt><dd className="inline">{date(row.lastFailureAt)}</dd></div></dl>
                {Object.keys(row.counts).length>0&&<div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t pt-2">{Object.entries(row.counts).filter(([key])=>countLabels[key]).map(([key,value])=><span key={key} title="최근 점검에 기록된 통계입니다. 실시간 남은 작업 수와 다를 수 있습니다." className={['delayed','errors','reviewRequired','expiredSending','resultReviewRequired'].includes(key)&&value>0?'font-semibold text-red-700':'text-slate-600'}>{countLabels[key]} {value}</span>)}</div>}
            </article>)}</div>
            {!data?.health?.length&&<p className="text-sm text-slate-500">감시 상태 조회 중…</p>}
            {healthError&&<p role="alert" className="mt-2 text-xs text-red-700">{healthError}</p>}
            <p className="mt-2 text-xs text-slate-500">상단 서버 감시 상태는 1분마다 갱신됩니다. 장애 목록과 처리 이력은 새로고침으로 확인하세요. 서버 감시와 별개로 사용자 진단은 해당 브라우저에서 전송된 정보만 표시합니다.</p>
        </div>
        <p className="text-sm text-slate-600">관리자뿐 아니라 로그인한 F1·F2·교육자 등 다른 사용자의 분석·메일 장애와 수집된 브라우저·업로드 진단도 함께 확인합니다. 브라우저 오류·업로드 실패는 두 탭을 합해 최근 30일 최대 200건을 표시합니다.</p>
        <div className="flex flex-wrap gap-2">{kinds.map(item=><button type="button" key={item.kind} disabled={busy} title={item.description} onClick={()=>{setKind(item.kind);setSelected([]);setAction(null);setNotice('');}} className={`rounded border px-3 py-2 text-sm ${kind===item.kind?'border-blue-700 bg-blue-700 text-white':'bg-white'}`}>{item.label} {data?.items.filter(row=>row.kind===item.kind).length??'–'}건</button>)}</div>
        <p aria-label="선택한 장애 목록 안내" className="rounded border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">{selectedKind?.description}</p>
        <details className="rounded border border-slate-200 bg-white p-3 text-sm text-slate-700"><summary title="사용자 진단의 수집 범위, 연결 끊김 처리와 개인정보 제외 항목을 확인합니다." className="cursor-pointer font-medium">사용자 진단 수집·연결 끊김 안내</summary><div className="mt-2 space-y-2">
            <p>오류 종류·화면·업로드 단계 등 최소 기술 정보와 확인된 사용자 정보를 표시합니다. 원문 오류 메시지·입력 내용·환자 자료·파일명·인증값은 진단에 수집하지 않습니다.</p>
            <p>연결이 끊기면 같은 브라우저와 계정의 제한된 대기열에서 재접속 시 전송을 시도합니다. 재전송 대상은 24시간 이내 최대 20건이며, 브라우저 종료·수집기 로드 실패·대기열 만료나 초과로 일부 오류가 표시되지 않을 수 있습니다.</p>
            <p>동일 오류의 반복 수집을 제한하므로 수집된 발생 횟수는 전체 실제 발생 횟수와 다를 수 있습니다. 최근 30일·200건은 조회 범위이며 서버 진단 원본의 자동 삭제 기간을 뜻하지 않습니다. 읽기 전용 점검에서는 사용자 진단을 전송하지 않습니다.</p>
        </div></details>
        {kind==='legacy-analysis'&&<p className="rounded bg-slate-50 p-2 text-sm text-slate-700">이전 분석 원본은 보존하고 검토 완료 이력을 별도로 저장합니다.</p>}
        {data&&data.phase!=='active'&&<p role="status" className="rounded bg-amber-50 p-2 text-sm text-amber-900">교육주기 초기화·명단 교체 중에는 장애 처리 요청이 중단됩니다.</p>}
        {data?.clientLimited&&<p role="status" className="text-sm text-amber-800">브라우저·업로드 진단이 200건을 초과하여 최근 200건을 표시합니다.</p>}
        {data?.clientUnavailable&&<p role="alert" className="text-sm text-red-800">브라우저·업로드 진단을 읽지 못했습니다. 기존 분석·메일 목록은 유지합니다. 새로고침하여 다시 확인하세요.</p>}
        {error&&<p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-800">{error}</p>}
        {notice&&<p role="status" className="rounded bg-emerald-50 p-2 text-sm text-emerald-800">{notice}</p>}
        <div className="rounded-lg border bg-white p-3">
            <div className="mb-3 flex flex-wrap items-center gap-2"><span className="mr-auto text-sm">전체 {rows.length}건 · 선택 {picked.length}건</span>
                {possible.map(value=><button type="button" key={value} title={['browser','upload'].includes(kind)?'오류 진단의 검토 완료만 기록하며 학습·수료 기록은 변경하지 않습니다.':kind==='legacy-analysis'?'이전 분석의 검토 이력만 기록하며 원본을 다시 실행하지 않습니다.':value==='retry'&&kind==='analysis'?'선택한 기존 분석을 원래 시간·시도 한도 안에서 재처리 요청합니다. 성적 기준이나 시도 한도를 초기화하지 않습니다.':descriptions[value]} disabled={loading||busy||data?.phase!=='active'} onClick={()=>{setAction(value);setNote('');}} className="rounded border border-blue-700 px-3 py-1.5 text-sm text-blue-700 disabled:opacity-50">{value==='retry'&&kind!=='analysis'?'미수신 확인 후 재시도':actionLabel(kind,value)}</button>)}
            </div>
            {picked.length>0&&!possible.length&&<p className="mb-2 text-sm text-amber-800">같은 처리 방법을 선택할 수 있는 건을 함께 선택하세요.</p>}
            <div className="max-h-[65vh] overflow-auto"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-100"><tr>
                <th className="p-2"><input type="checkbox" aria-label="처리 가능한 전체 장애 선택" title="현재 탭에서 처리 가능한 모든 장애를 선택합니다." checked={all} disabled={busy||!selectable.length} ref={element=>{if(element)element.indeterminate=picked.length>0&&!all;}} onChange={event=>setSelected(event.target.checked?selectable.map(identify):[])} /></th>
                <th className="p-2" title="장애 기록에 연결된 사용자·기관·지위 또는 메일 수신자입니다.">대상</th><th className="p-2" title="현재 상태와 기술적 오류 분류·발생 단계입니다. 제출 등록 확인 실패는 실제 접수 여부를 먼저 확인하세요.">상태·사유</th><th className="p-2" title="한국 시간의 기록 시각과 처리 시도 또는 수집된 발생 횟수입니다.">시각·횟수</th><th className="p-2" title="현재 상태에서 허용된 조치입니다. 진단 검토 완료는 학습·수료 기록을 변경하지 않습니다.">가능한 처리</th></tr></thead><tbody>
                {rows.map(row=><tr key={identify(row)} className="border-t align-top"><td className="p-2"><input type="checkbox" aria-label={`${row.title} 선택`} title="이 장애를 일괄 처리 대상으로 선택합니다." disabled={!row.actions.length||busy} checked={selected.includes(identify(row))} onChange={event=>setSelected(values=>event.target.checked?[...values,identify(row)]:values.filter(value=>value!==identify(row)))} /></td>
                    <td className="p-2"><div className="font-medium">{row.title||row.id}</div>{row.recipient&&<div className="break-all text-xs text-slate-600">{row.recipient}</div>}{row.messageId&&<details className="mt-1 text-xs text-slate-500"><summary title="메일 서버 기록에서 찾을 식별번호를 표시합니다.">메일 식별번호</summary><span className="break-all select-all">{row.messageId}</span></details>}</td>
                    <td className="p-2"><div className="font-medium text-amber-800">{row.state}</div><div className="text-xs text-slate-600">{reasonLabels[row.detail]||row.detail}</div></td>
                    <td className="p-2 whitespace-nowrap">{date(row.at)}{row.attempts!==undefined&&<div className="text-xs text-slate-600">{row.attempts}회</div>}{row.occurrences!==undefined&&<div className="text-xs text-slate-600"><span title="반복 수집 제한이 적용된 진단 횟수이며 모든 실제 발생의 총계는 아닙니다.">수집된 발생 {row.occurrences}회</span></div>}</td>
                    <td className="p-2 text-xs text-slate-600">{row.actions.map(value=>actionLabel(row.kind,value)).join(' · ')||(['legacy-analysis','browser','upload'].includes(row.kind)?'기록 보존':'자동 처리 대기')}</td></tr>)}
            </tbody></table>{loading?<p className="p-4 text-center text-sm text-slate-500">조회 중…</p>:rows.length===0&&!error?<p className="p-4 text-center text-sm text-slate-500">현재 수집·표시 범위에 해당하는 장애가 없습니다.</p>:null}</div>
        </div>
        <details className="rounded border bg-white p-3"><summary title="선택한 탭의 최근 관리자 조치·확인 근거·현재 상태를 펼칩니다. 사용자 진단 검토는 학습 성적과 별도로 기록됩니다." className="cursor-pointer font-medium">최근 처리 결과</summary>
            <div className="mt-2 max-h-64 overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-2">대상</th><th className="p-2">조치 시각</th><th className="p-2">조치·근거</th><th className="p-2">현재 상태</th></tr></thead><tbody>{data?.history.filter(row=>row.kind===kind).map((row,index)=><tr key={`${row.at}:${index}`} className="border-t"><td className="p-2">{row.title}</td><td className="p-2">{date(row.at)}</td><td className="p-2">{actionLabel(row.kind,row.action)} · {row.note}</td><td className="p-2">{stateLabels[row.state]||row.state}</td></tr>)}</tbody></table>{!data?.history.some(row=>row.kind===kind)&&<p className="p-2 text-slate-500 text-xs">아직 처리한 내역이 없습니다.</p>}</div>
        </details>
        {action&&<div role="dialog" aria-modal="true" aria-label="장애 처리 확인" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><div className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 shadow-xl">
            <h2 className="font-bold">{actionLabel(kind,action)} · {picked.length}건</h2>
            <p className="text-sm">{['browser','upload'].includes(kind)?'오류 진단의 검토 완료만 기록합니다. 학습·수료 기록과 제출 자료는 변경하거나 재전송하지 않습니다.':kind==='legacy-analysis'?'과거 미종료 분석의 검토 이력만 추가합니다. 원본 분석 기록과 수료 상태를 보존합니다.':action==='retry'?actionText:action==='received'?'실제로 메일을 받았는지 확인한 경우만 선택하세요.':action==='exclude'?'선택한 메일을 발송 대상에서 제외합니다.':'원본 재제출이 필요하다는 안내를 완료한 건을 기록합니다.'}</p>
            {action==='retry'&&kind!=='analysis'&&<p className="rounded bg-amber-50 p-2 text-sm text-amber-900">수신자에게 확인하여 기존 메일을 받지 않았음을 확인한 건만 재시도하세요.</p>}
            <label className="block text-sm font-medium">처리 사유·확인 근거<textarea value={note} maxLength={500} disabled={busy} onChange={event=>setNote(event.target.value)} className="mt-1 w-full rounded border p-2" rows={3} title="확인한 상황과 조치 근거를 간단히 입력하세요. 환자정보·비밀번호·인증값은 입력하지 마세요." placeholder="확인한 상황·조치 요약 (환자정보·비밀번호 제외)" /></label>
            <div className="flex justify-end gap-2"><button type="button" title="요청을 취소하고 장애 목록으로 돌아갑니다." disabled={busy} onClick={()=>setAction(null)} className="rounded border px-3 py-2 text-sm">취소</button><button type="button" title={['browser','upload'].includes(kind)?'선택한 진단의 검토 완료와 근거만 저장합니다. 학습 기록 변경이나 원본 재전송은 하지 않습니다.':kind==='result-mail'?'선택한 메일 조치와 근거를 저장합니다. 재시도 요청은 이후 자동 발송으로 이어질 수 있습니다.':kind==='legacy-analysis'?'과거 분석의 검토 이력만 저장하며 원본 분석·수료 기록은 보존합니다.':'선택한 분석 조치와 확인 근거를 저장합니다. 재처리는 원래 한도 안에서만 요청됩니다.'} disabled={busy||note.trim().length<2} onClick={()=>void apply()} className="rounded bg-blue-700 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">{busy?'처리 중…':'확인하고 처리'}</button></div>
        </div></div>}
    </section>;
}
