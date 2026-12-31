'use client';
import {Suspense,useEffect,useState} from 'react';
import Link from 'next/link';
import {useRouter,useSearchParams} from 'next/navigation';
import {useAuth} from '@/components/AuthProvider';
import {authenticatedFetch} from '@/lib/client-authenticated-fetch';
interface VideoItem {id:string;fileName:string;hospital:string;name?:string;ownerEmail?:string;createdAt:string;size:number}
function SubmittedVideo() {
    const {user,loading}=useAuth(),params=useSearchParams(),router=useRouter(),id=params.get('video');
    const fromAdmin=params.get('from')==='admin',readOnly=params.get('readOnly')==='1';
    const [videos,setVideos]=useState<VideoItem[]>([]),[selected,setSelected]=useState<{url:string;fileName:string}|null>(null);
    const [error,setError]=useState(''),[busy,setBusy]=useState(false),[role,setRole]=useState('learner');
    const [institution,setInstitution]=useState(''),[name,setName]=useState(''),[hospitals,setHospitals]=useState<string[]>([]),[names,setNames]=useState<Array<{value:string;label:string}>>([]);
    const [ownHospital,setOwnHospital]=useState('');
    useEffect(()=>{
        if(!user)return;const controller=new AbortController();setBusy(true);setError('');setVideos([]);setSelected(null);
        const query=id?new URLSearchParams({video:id}):new URLSearchParams({hospital:institution,name});
        void authenticatedFetch('/api/submitted-video?'+query,{signal:controller.signal}).then(async response=>{
            const data=await response.json();if(!response.ok)throw Error(data.error||'제출 영상을 조회하지 못했습니다.');
            if(!controller.signal.aborted){if(id)setSelected(data);else {setVideos(data.videos);setRole(data.role);setHospitals(data.institutions||[]);setNames(data.names||[]);setOwnHospital(data.hospital||'');}}
        }).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});
        return()=>controller.abort();
    },[user,id,institution,name]);
    function viewHref(videoId?:string) {
        const query=new URLSearchParams();
        if(fromAdmin)query.set('from','admin');
        if(readOnly)query.set('readOnly','1');
        if(videoId)query.set('video',videoId);
        const suffix=query.toString();
        return '/submitted-video'+(suffix?'?'+suffix:'');
    }
    function closeView() {
        if(fromAdmin) {
            window.close();
            if(window.closed)return;
        }
        router.replace((fromAdmin?'/admin':'/')+(readOnly?'?readOnly=1':''));
    }
    async function refresh() {
        if(!id)return;setBusy(true);
        try {const response=await authenticatedFetch('/api/submitted-video?video='+encodeURIComponent(id));const data=await response.json();if(!response.ok)throw Error(data.error);setSelected(data);setError('');}
        catch(e){setError(e instanceof Error?e.message:'조회 실패');}finally{setBusy(false);}
    }
    return <section className="mx-auto max-w-5xl space-y-4 p-6 text-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-2xl font-bold">제출 영상 조회</h1>
            <button type="button" aria-label="제출 영상 조회 종결" title="제출 영상 조회 창을 닫거나 이전 화면으로 돌아갑니다." onClick={closeView} className="shrink-0 rounded border px-3 py-2 text-sm hover:bg-slate-50">종결 ✕</button>
        </div>
        {loading?<p>로그인 상태 확인 중…</p>:!user?<Link href={'/login?submittedVideo='+encodeURIComponent(id||'')} className="text-blue-800 underline">로그인 후 영상 확인</Link>:<>
            {!id&&<><p>{role==='admin'?'전체 기관의 제출 영상을 조회하고 센터·이름으로 선택할 수 있습니다.':role==='instructor'?ownHospital+' 교육기관의 제출 영상만 표시합니다.':'본인이 제출한 영상만 표시합니다.'}</p>
            {role==='admin'&&<div className="flex flex-wrap gap-3">
                <label>센터 <select aria-label="제출 영상 센터" value={institution} onChange={e=>{setInstitution(e.target.value);setName('');}} className="rounded border p-2"><option value="">전체 센터</option>{hospitals.map(x=><option key={x}>{x}</option>)}</select></label>
                <label>이름 <select aria-label="제출 영상 이름" value={name} onChange={e=>setName(e.target.value)} className="rounded border p-2"><option value="">전체 이름</option>{names.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
            </div>}</>}
            {error&&<p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
            {busy&&<p role="status">제출 영상을 불러오는 중…</p>}
            {id?<div className="space-y-3">{selected&&<><p className="font-semibold">{selected.fileName}</p><video key={selected.url} src={selected.url} controls preload="metadata" className="max-h-[65vh] w-full bg-black"/><a href={selected.url} target="_blank" rel="noopener noreferrer" className="text-blue-800 underline">영상 열기 / 다운로드</a></>}
                <div className="flex gap-4"><button disabled={busy} title="조회 권한을 다시 확인하고 만료된 영상 주소를 갱신합니다." onClick={()=>void refresh()} className="rounded border p-2">영상 주소 갱신</button><Link href={viewHref()} replace={fromAdmin} className="text-blue-800 underline">제출 영상 목록</Link></div>
            </div>:!busy&&!error&&<><p role="status">조회 영상 {videos.length}개</p><div className="divide-y rounded border">{videos.length?videos.map(video=><Link key={video.id} href={viewHref(video.id)} replace={fromAdmin} className="block p-3 hover:bg-blue-50">
                <p className="font-medium">{video.fileName}</p><p className="text-sm text-slate-600">{video.hospital} · {video.name||'이름 미확인'} · {video.createdAt?new Date(video.createdAt).toLocaleDateString('ko-KR'):''}</p></Link>):<p className="p-4">조회할 수 있는 제출 영상이 없습니다.</p>}</div></>}
        </>}
        <p className="text-sm text-slate-600">보관 기간이 지나 삭제된 영상은 조회할 수 없습니다. 조회 목록과 영상 재생 요청마다 서버에서 본인·교육기관·관리자 권한을 확인합니다.</p>
    </section>;
}
function Bound(){const {user}=useAuth();const id=useSearchParams().get('video')||'';return <SubmittedVideo key={(user?.uid||'anonymous')+':'+id}/>;}
export default function Page(){return <Suspense fallback={<p>제출 영상을 불러오는 중입니다.</p>}><Bound/></Suspense>;}