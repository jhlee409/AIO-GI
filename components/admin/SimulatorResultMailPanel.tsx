'use client';

import { useEffect, useState } from 'react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import type { ResultMailStatus } from '@/lib/simulator-result-mail';

interface ResultStatus {
    summary:{queued:number;sent:number;needs_review:number;submissionPending:number};
    items:Array<{id:string;module:string;name:string;hospital:string;createdAt:number;status:ResultMailStatus;recipients:Array<{email:string;state:string;reason:string}>}>;
}
const reasons:Record<string,string>={acceptance_unknown:'수신 여부 확인 필요',delivery_needs_review:'전송 확인 필요',smtp_failed:'발송 실패',smtp_retry:'자동 재시도 대기',recipient_lookup_retry:'수신자 조회 재시도',no_authorized_recipient:'지정 수신자 없음',recipient_removed:'수신 지정 해제'};

export default function SimulatorResultMailPanel(){
    const [data,setData]=useState<ResultStatus|null>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[loading,setLoading]=useState(true);
    useEffect(()=>{
        const controller=new AbortController();
        const load=async()=>{
            try{setLoading(true);const response=await authenticatedFetch('/api/admin/simulator-result-mail',{signal:controller.signal});
                if(!response.ok)throw new Error('발송 상태 조회 실패');const result=await response.json() as ResultStatus;
                if(!controller.signal.aborted){setData(result);setError('');}}
            catch{if(!controller.signal.aborted)setError('수행 결과 메일 상태를 불러오지 못했습니다.');}
            finally{if(!controller.signal.aborted)setLoading(false);}
        };void load();return()=>controller.abort();
    },[refresh]);
    return <section className="mb-4 rounded-lg border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-gray-800">수행 결과 메일 발송 상태</h2><button type="button" title="수행 결과 메일 발송 상태를 다시 조회합니다." disabled={loading} onClick={()=>setRefresh(value=>value+1)} className="rounded border border-gray-300 px-3 py-1 text-sm disabled:opacity-50">새로고침</button></div>
        {error&&<p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
        {data&&<><div className="mt-3 flex flex-wrap gap-5 text-sm"><span>제출 처리 대기 <strong>{data.summary.submissionPending}</strong></span><span>발송 대기 <strong>{data.summary.queued}</strong></span><span>발송 완료 <strong>{data.summary.sent}</strong></span><span className={data.summary.needs_review?'text-red-700':'text-gray-600'}>확인 필요 <strong>{data.summary.needs_review}</strong></span></div>
        {data.items.length>0&&<div className="mt-3 max-h-56 overflow-auto"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-gray-50"><tr><th className="p-2">제출</th><th className="p-2">상태</th><th className="p-2">미완료 수신자</th></tr></thead><tbody>{data.items.map(item=><tr key={item.id} className="border-t"><td className="p-2">{item.module} · {item.name} · {item.hospital}</td><td className="p-2">{item.status.state==='needs_review'?'확인 필요':'대기'}{item.status.reason?` · ${reasons[item.status.reason]||'처리 중'}`:''}</td><td className="p-2">{item.recipients.map(r=><div key={r.email}>{r.email} {reasons[r.reason]||r.state}</div>)}</td></tr>)}</tbody></table></div>}
        {data.summary.needs_review>0&&<p className="mt-2 text-xs text-gray-600">메일 서버 수신 여부가 불명확한 건은 중복을 방지하기 위해 자동 재발송하지 않습니다.</p>}</>}
        {!data&&!error&&<p className="mt-2 text-sm text-gray-500">발송 상태 조회 중…</p>}
    </section>;
}
