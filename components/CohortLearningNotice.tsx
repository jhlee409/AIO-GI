'use client';
import {useEffect,useState} from 'react';
import {useAuth} from '@/components/AuthProvider';
import {authenticatedFetch} from '@/lib/client-authenticated-fetch';
export default function CohortLearningNotice({onLabel}:{onLabel?:(label:string)=>void}={}) {
    const {user}=useAuth();const [period,setPeriod]=useState<{year:number;preLearning:boolean;label:string}|null>(null);
    useEffect(()=>{setPeriod(null);if(!user)return;const controller=new AbortController();
        void authenticatedFetch('/api/learning/period',{signal:controller.signal}).then(async r=>{if(r.ok){const data=await r.json();if(!controller.signal.aborted)setPeriod(data.period);}}).catch(()=>{});
        return()=>controller.abort();
    },[user]);
    useEffect(()=>{onLabel?.(period?.preLearning?String(period.year)+' 기수 사전학습':'');},[period,onLabel]);
    return period?.preLearning?<p role="status" className="mx-auto my-4 max-w-4xl rounded border border-blue-200 bg-blue-50 p-3 text-blue-950">
        {period.year} 기수 사전학습 기간 · 일반 모듈의 이수는 기존처럼 yes로 반영합니다. EGD lesion Dx는 3월31일부터 열리며 04월 실적으로 기록합니다. F2의 F1 전체 참고자료는 계속 열람할 수 있습니다.
    </p>:null;
}