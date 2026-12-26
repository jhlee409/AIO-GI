'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';

interface VideoItem { id:string;fileName:string;hospital:string;createdAt:string;size:number }
function SubmittedVideo(){
    const {user,loading}=useAuth(),params=useSearchParams(),id=params.get('video');
    const [videos,setVideos]=useState<VideoItem[]>([]);
    const [selected,setSelected]=useState<{url:string;fileName:string}|null>(null);
    const [error,setError]=useState('');
    const [busy,setBusy]=useState(false);
    useEffect(()=>{
        if(!user)return;
        let current=true;
        authenticatedFetch('/api/submitted-video'+(id?'?video='+encodeURIComponent(id):''))
            .then(async response=>{
                const data=await response.json();
                if(!response.ok)throw new Error(data.error||'제출 영상을 조회하지 못했습니다.');
                if(current){if(id)setSelected(data);else setVideos(data.videos||[]);}
            }).catch(e=>{if(current)setError(e.message);}).finally(()=>{if(current)setBusy(false);});
        return()=>{current=false;};
    },[user,id]);
    async function refresh(){
        if(!id)return;
        setBusy(true);
        try{
            const response=await authenticatedFetch('/api/submitted-video?video='+encodeURIComponent(id));
            const data=await response.json();
            if(!response.ok)throw new Error(data.error);
            setSelected(data);setError('');
        }catch(e){setError(e instanceof Error?e.message:'영상을 조회하지 못했습니다.');}
        finally{setBusy(false);}
    }
    return <section className="mx-auto max-w-4xl p-6 space-y-4">
        <h1 className="text-xl font-semibold">제출 동영상 조회</h1>
        {loading?<p>로그인 상태 확인 중...</p>:!user?
            <Link href={'/login?submittedVideo='+encodeURIComponent(id||'')} className="rounded bg-blue-700 px-4 py-2 text-white">로그인 후 영상 확인</Link>:
            <>
                {error&&<p className="rounded bg-red-50 p-3 text-red-700" role="alert">{error}</p>}
                {id?<div className="space-y-3">
                    {selected&&<><p className="font-semibold">{selected.fileName}</p><video key={selected.url} src={selected.url} controls preload="metadata" className="w-full max-h-[65vh] bg-black"/>
                    <a className="text-blue-700 underline" href={selected.url} target="_blank" rel="noopener noreferrer">동영상 열기 / 다운로드</a></>}
                    <div className="flex gap-4"><button disabled={busy} onClick={()=>void refresh()} className="rounded border px-3 py-2 text-blue-700">영상 주소 갱신</button><Link href="/submitted-video" className="text-blue-700 underline">제출 영상 목록</Link></div>
                </div>:<div className="divide-y rounded border">{videos.length?videos.map(video=><Link key={video.id} href={'/submitted-video?video='+video.id} className="block p-3 hover:bg-blue-50">
                    <p className="font-medium">{video.fileName}</p><p className="text-sm text-slate-500">{video.hospital} {video.createdAt?new Date(video.createdAt).toLocaleDateString('ko-KR'):''}</p></Link>):<p className="p-4">조회할 수 있는 제출 영상이 없습니다.</p>}</div>}
            </>}
    </section>;
}
function SessionBoundSubmittedVideo(){
    const {user}=useAuth();
    const id=useSearchParams().get('video')||'';
    // Discard the previous user's signed URL and results on account or video changes.
    return <SubmittedVideo key={(user?.uid||'anonymous')+':'+id}/>;
}
export default function SubmittedVideoPage(){return <Suspense fallback={<p>제출 영상을 불러오는 중입니다.</p>}><SessionBoundSubmittedVideo/></Suspense>;}
