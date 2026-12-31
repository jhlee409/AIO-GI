'use client';
import {useEffect,useState} from 'react';
import {authenticatedFetch} from '@/lib/client-authenticated-fetch';
import type {EnrollmentSettings} from '@/lib/training-enrollment';
interface Preview {year:number;settings:EnrollmentSettings;institutions:Array<{name:string;registered:number;noLearners:boolean}>;missing:string[];dueAt:string;eligible:boolean;text:string;subject:string}
export default function EnrollmentStatusPanel() {
    const [preview,setPreview]=useState<Preview|null>(null),[settings,setSettings]=useState<EnrollmentSettings|null>(null),[institutions,setInstitutions]=useState(''),[message,setMessage]=useState('');
    async function load(){try {const r=await authenticatedFetch('/api/admin/training-enrollment');const data=await r.json();if(!r.ok)throw Error(data.error);setPreview(data);setSettings(data.settings);setInstitutions(data.settings.institutions.join(', '));}catch(e){setMessage(e instanceof Error?e.message:'등록 현황 조회 실패');}}
    useEffect(()=>{void load();},[]);
    async function save(){
        if(!settings)return;
        const names=[...new Set(institutions.split(',').map(x=>x.trim()).filter(Boolean))];
        if(settings.enabled&&!window.confirm('신규 명단 미등록 기관의 관리자 알림을 활성화하시겠습니까? 매일 오전 9시(한국 시간) 예약 점검에서 마감 이후 발송 조건을 확인하며, 지금은 설정만 저장합니다.'))return;
        try {const r=await authenticatedFetch('/api/admin/training-enrollment',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...settings,institutions:names,noLearners:settings.noLearners.filter(x=>names.includes(x))})});const data=await r.json();if(!r.ok)throw Error(data.error);setMessage('설정을 저장했습니다. 이 버튼은 메일을 발송하지 않습니다.');await load();}
        catch(e){setMessage(e instanceof Error?e.message:'설정 저장 실패');}
    }
    return <section className="space-y-3 rounded border p-4"><h2 className="text-lg font-bold">새 기수 기관별 명단 등록</h2>
        <p>등록과 Auth 반영이 완료된 기관부터 일반 학습을 시작합니다. 명단 마감은 2월20일 23:59, 미등록 기관 관리자 알림은 2월21일 오전9시(한국 시간)부터 기수별·관리자별 1회입니다.</p>
        {preview&&settings&&<><p>{preview.year} 기수 · {preview.eligible?'기관별 등록 진행':'새 기수 초기화 완료 후 적용'} · 알림 {settings.enabled?'활성':'비활성'}</p>
            <label className="block">참여 예정 기관(쉼표 구분) <input aria-label="참여 예정 기관" value={institutions} onChange={e=>setInstitutions(e.target.value)} className="w-full rounded border p-2"/></label>
            <table className="w-full text-sm"><thead><tr><th>기관</th><th>등록 완료 인원</th><th>올해 교육생 없음</th></tr></thead><tbody>{preview.institutions.map(row=><tr key={row.name}><td>{row.name}</td><td>{row.registered}</td><td className="text-center"><input aria-label={row.name+' 교육생 없음'} type="checkbox" checked={settings.noLearners.includes(row.name)} onChange={e=>setSettings({...settings,noLearners:e.target.checked?[...settings.noLearners,row.name]:settings.noLearners.filter(x=>x!==row.name)})}/></td></tr>)}</tbody></table>
            <label className="flex gap-2"><input type="checkbox" checked={settings.enabled} onChange={e=>setSettings({...settings,enabled:e.target.checked})}/>마감 알림 활성화</label>
            <button type="button" title="참여 기관과 알림 설정만 저장합니다. 메일은 발송하지 않습니다." onClick={()=>void save()} className="rounded border px-3 py-2">등록 기준·알림 설정 저장</button>
            <details><summary title="미등록 기관 안내 문안을 펼칩니다. 실제 메일은 발송하지 않습니다.">관리자 알림 문안 미리보기 — 발송하지 않음</summary><h3>{preview.subject}</h3><pre className="whitespace-pre-wrap">{preview.text}</pre></details>
        </>}
        {message&&<p role="status">{message}</p>}
        <p className="text-sm text-slate-600">운영 예약 작업은 매일 오전 9시(한국 시간)에 실행됩니다. 2월21일 이후 새 기수에서 알림이 활성화되고 미등록 기관이 남아 있는 경우 관리자별로 기수당 한 번 발송합니다. 이 화면을 열거나 설정을 저장하고 미리보기를 하는 것으로는 메일을 발송하지 않습니다.</p>
    </section>;
}