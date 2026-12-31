'use client';
import {useEffect} from 'react';
import Link from 'next/link';
import {reportClientFailure} from '@/lib/client-operations-reporter';
export default function ErrorPage({error,reset}:{error:Error&{digest?:string};reset:()=>void}) {
    useEffect(()=>{reportClientFailure(error,{source:'react'});},[error]);
    return <main className="mx-auto max-w-xl space-y-4 p-8 text-gray-900"><h1 className="text-xl font-bold">화면을 표시하지 못했습니다.</h1><p>잠시 후 다시 시도해 주세요. 로그인 상태에서 수집된 최소 진단정보는 연결이 가능한 경우 관리자에게 전송을 시도합니다.</p><button type="button" title="현재 화면을 다시 표시합니다. 실패한 파일을 자동으로 다시 제출하지 않습니다." onClick={reset} className="rounded bg-blue-700 px-4 py-2 text-white">다시 시도</button><Link href="/" title="홈 화면으로 돌아갑니다." className="ml-4 text-blue-800 underline">홈으로</Link></main>;
}
