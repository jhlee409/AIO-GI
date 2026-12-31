'use client';
import EnrollmentStatusPanel from '@/components/admin/EnrollmentStatusPanel';
import { useCallback, useEffect, useState } from 'react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { isTrainingCycleHelperHealth, TRAINING_RESET_LOCAL_ORIGIN } from '@/lib/training-cycle-config';
interface Status { phase: string; label: string; rosterYear?: number; backupPath?: string; message?: string; deletionStarted?: boolean; enrollmentMode?: 'per-institution' }
const phases: Record<string,string> = { active:'학습 중', pausing:'진행 중 저장 대기', backing_up:'백업·검증 중', deleting:'검증된 기록 삭제 중',
    failed:'중단됨 — 백업과 원본 상태 확인 필요', awaiting_roster:'초기화 완료 — 명단 교체 대기' };
export default function TrainingCyclePanel() {
    const [state,setState] = useState<Status | null>(null);
    const [connected,setConnected] = useState(false);
    const [busy,setBusy] = useState(false);
    const [label,setLabel] = useState('현재 교육주기');
    const [confirmation,setConfirmation] = useState('');
    const [message,setMessage] = useState('');
    const [destination,setDestination] = useState('');
    const refresh = useCallback(async () => {
        try {
            const response = await authenticatedFetch('/api/admin/training-cycle');
            if (!response.ok) throw new Error('교육주기 상태를 불러오지 못했습니다.');
            const data = await response.json(); setState(data.state);
            try {
                const health = await fetch(TRAINING_RESET_LOCAL_ORIGIN + '/health', { signal: AbortSignal.timeout(3000) });
                const helper = await health.json();
                const valid = health.ok && isTrainingCycleHelperHealth(helper, window.location.origin);
                setConnected(valid); setDestination(valid ? helper.destination : '');
                setBusy(Boolean(helper.busy));
                const status = await authenticatedFetch(TRAINING_RESET_LOCAL_ORIGIN + '/status');
                if (status.ok) {
                    const current = await status.json();
                    setState(current.state); setBusy(Boolean(current.busy));
                    if (current.state.phase !== 'active' && current.progress.phase !== 'idle') setMessage(current.progress.message);
                    else if (current.state.message) setMessage(current.state.message);
                }
            } catch { setConnected(false); setBusy(false); setDestination(''); }
        } catch (error) { setMessage(error instanceof Error ? error.message : '상태 확인에 실패했습니다.'); }
    },[]);
    useEffect(() => { void refresh(); const timer = setInterval(() => { void refresh(); }, 3000); return () => clearInterval(timer); },[refresh]);
    const continuing = Boolean(state && state.phase !== 'active' && state.phase !== 'awaiting_roster');
    const effectiveLabel = continuing && state ? state.label : label === '현재 교육주기' && state?.rosterYear ? `${state.rosterYear}.3 - ${state.rosterYear + 1}.2` : label;
    const reset = async () => {
        if (!connected || busy || !effectiveLabel.trim() || confirmation !== '교육주기 초기화') return;
        const confirmed = window.confirm(continuing ?
            `[경고] 중단된 ${effectiveLabel.trim()} 초기화를 재개하시겠습니까?\n\n` +
            (state?.deletionStarted ? '최초 검증 백업을 다시 확인하고 아직 남은 원본 기록만 조건부 삭제합니다. 제출 영상은 복구할 수 없습니다.' : '학습 저장이 중지된 상태에서 전체 백업부터 안전하게 다시 진행합니다.') +
            '\n\n확인을 누르면 이 교육주기의 중단된 작업을 재개합니다.' :
            `[경고] ${effectiveLabel.trim()}를 초기화하시겠습니까?\n\n` +
            '해당 교육연도의 사용자 명단과 추가·삭제 이력을 Firebase에 보관합니다. 관리자를 제외한 명단·Authentication 계정(교육자 포함)도 백업 검증 후 삭제됩니다. 전체 교육생의 학습 기록 저장이 일시 중지되며, 리포트·수료 로그·시청 기록·분석 결과는 백업 및 검증 후 삭제됩니다.\n' +
            '남아 있는 제출 동영상과 분석 시각화 영상은 백업 없이 삭제되므로 복구할 수 없습니다.\n' +
            'EGD 증례 PNG·DOCX는 Firebase에서 보존합니다. 화면을 새 교육주기로 전환하여 본인 과정의 이전 월 목록을 비웁니다. 새 04월 증례는 3월31일부터 열고 당일 완료도 04월 실적으로 기록합니다. F2·교육자·관리자의 F1 복습 자료는 유지합니다.\n\n' +
            '확인을 누르면 교육주기 초기화를 시작합니다. 취소를 누르면 이번 초기화 요청은 실행되지 않습니다.'
        );
        if (!confirmed) {
            setConfirmation('');
            return;
        }
        setBusy(true); setMessage('초기화 요청을 확인하고 있습니다.');
        try {
            const response = await authenticatedFetch(TRAINING_RESET_LOCAL_ORIGIN + '/reset', { method:'POST', headers:{'Content-Type':'application/json'},
                body:JSON.stringify({ label: effectiveLabel,confirmation }) });
            const data = await response.json(); if (!response.ok) throw new Error(data.error || '초기화를 시작하지 못했습니다.');
            setConfirmation(''); setMessage('진행 중인 저장을 기다린 뒤 백업·검증을 진행합니다. 이 PC의 백업 도우미를 종료하지 마세요.');
        } catch (error) { setBusy(false); setMessage(error instanceof Error ? error.message : '도우미 연결을 확인해 주세요.'); }
    };
    const control = async (action: 'resume'|'cancel') => {
        setBusy(true);
        try {
            const response = await authenticatedFetch('/api/admin/training-cycle', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action}) });
            const data = await response.json(); if (!response.ok) throw new Error(data.error || '상태 변경에 실패했습니다.');
            setState(data.state); setMessage(action === 'resume' ? '새 교육주기의 학습을 시작합니다.' : '삭제 없이 초기화를 취소했습니다.');
        } catch (error) { setMessage(error instanceof Error ? error.message : '상태 변경에 실패했습니다.'); }
        finally { setBusy(false); }
    };
    return <section className="max-w-4xl space-y-5">
        <h1 className="text-2xl font-bold">교육주기 초기화</h1>
        <p>관리자가 교육 종료 시점(예: 2월15일)에 초기화를 실행하고 새 기수를 준비합니다. 13월·14월 학습 실적도 같은 주기에 누적되며, 1월 1일에는 초기화되지 않습니다.</p>
        <p className="font-medium" role="status">상태: {state ? phases[state.phase] || state.phase : '확인 중'} · 백업 도우미: {connected ? '연결됨' : '연결되지 않음'}</p>
        <div className="rounded-lg bg-slate-50 p-4 text-sm break-all">백업 위치: {destination || '이 PC의 백업 도우미에 연결하면 표시됩니다.'}</div>
        <p>전체 리포트(Excel·CSV·JSON), 모든 이수·완료 로그, 시청 기록과 EMT·EMT-L 분석 결과·평가서를 백업하고 다시 읽어 검증한 뒤 운영 기록·리포트를 삭제합니다. 남아 있는 피교육자 제출 영상과 분석 시각화 영상은 백업 없이 삭제합니다. 강의·시범 영상, 교육 콘텐츠, 기준 자료와 모든 관리자 계정은 보존합니다. 관리자 외 사용자 명단·Authentication 계정(교육자 포함)은 백업 검증 후 삭제합니다. EGD 증례는 Firebase에 보존하고 본인 과정의 이전 월 열람 범위를 초기화합니다. 새 기수 일반 모듈은 명단·Auth 등록이 완료된 기관부터 학습하고 이수는 yes로 반영합니다. EGD는 3월31일부터 열고 04월 실적으로 기록합니다. F2·교육자·관리자의 F1 복습은 유지됩니다.</p>
        {!connected && <p className="text-amber-800">이 PC의 백업 도우미를 실행하고, 브라우저에서 로컬 네트워크 접근을 요청하면 허용해 주세요. 도우미 연결과 검증 없이 기록은 삭제되지 않습니다.</p>}
        {state?.backupPath && <p className="break-all text-sm">완료 백업: {state.backupPath}</p>}
        {state?.phase === 'awaiting_roster' ? <div className="rounded border border-blue-200 p-4 space-y-3">
            <p>초기화 후에는 관리자만 이용합니다. 새 명단과 Auth 등록이 완료된 기관부터 새 기수 사전학습을 시작합니다. 기관별 등록 마감 현황은 아래에서 확인하세요.</p>
            {state.enrollmentMode!=='per-institution'&&<button title="기존 방식으로 완료한 초기화의 학습을 수동 재개합니다." type="button" disabled={busy} onClick={() => control('resume')} className="rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-50">명단 교체 후 새 교육주기 학습 시작</button>}
        </div> : <div className="space-y-3 rounded border border-red-200 p-4">
            {continuing && !busy && <p className="text-amber-800">초기화가 중단되었습니다. 최초 작업을 계속하려면 확인 문구를 입력하고 재개를 선택하세요. 삭제가 시작된 경우 최초 검증 백업을 사용합니다.</p>}
            <label className="block">종료할 교육주기 이름 <input value={effectiveLabel} readOnly={continuing} maxLength={60} onChange={event => setLabel(event.target.value)} className="ml-2 rounded border px-3 py-2" placeholder="예: 2026.3 - 2027.2" /></label>
            <label className="block">확인 문구 <input value={confirmation} onChange={event => setConfirmation(event.target.value)} className="ml-2 rounded border px-3 py-2" placeholder="교육주기 초기화" /></label>
            <button title="교육연도 명단 보관, 학습 기록 PC 백업·검증 후 삭제, 제출 영상 삭제, EGD 본인 과정 이전 월 화면 초기화. 관리자 외 명단·Auth 정리. 등록 기관부터 사전학습, 3월31일부터 EGD 04월 실적. Firebase EGD 증례와 권한별 F1 복습 자료 유지." type="button" onClick={reset} disabled={!connected || busy || !effectiveLabel.trim() || confirmation !== '교육주기 초기화'}
                className="rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50">{busy ? '백업·초기화 진행 중…' : continuing ? '중단된 초기화 재개' : '교육주기 초기화'}</button>
            {state && state.phase !== 'active' && !state.deletionStarted && !busy && <button title="실제 삭제가 시작되기 전에 초기화를 취소하고 현재 교육주기로 돌아갑니다." type="button" onClick={() => control('cancel')} className="ml-3 rounded border px-4 py-2">삭제 전 취소</button>}
        </div>}
        <EnrollmentStatusPanel/>
        {(message || state?.message) && <p role="status" className="whitespace-pre-wrap text-blue-900">{message || state?.message}</p>}
    </section>;
}
