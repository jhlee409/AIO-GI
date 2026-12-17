'use client';

import { useEffect, useRef, useState } from 'react';
import { CalendarCheck, Eye, LoaderCircle, Mail } from 'lucide-react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { PREVIEW_MODES, AUTOMATIC_SCOPES, scopeLabel, type AutomaticScope, modeAudience, modeLabel, eligibleModules, moduleTiming, type AutomaticPlan, type AutomaticPreview, type PendingMailGroup, type EducationAudience, type PreviewMode, type dueEducationModes } from '@/lib/automatic-education';

const API = '/api/admin/automatic-education';
const labels: Record<EducationAudience, string> = { learner: '피교육자', educator: '교육자', administrator: '관리자' };
const dateLabel = (date: string) => new Date(date).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });

type ScopeSettings = Record<AutomaticScope, { enabled: boolean; revision: string }>;
export default function AutomaticEducationPanel({ scope, onScopeChange, initialSelection, onPendingChanged }: {
    scope: AutomaticScope; onScopeChange: (scope: AutomaticScope) => void;
    initialSelection?: PendingMailGroup | null; onPendingChanged?: () => void;
}) {
    const [settingsByScope, setSettingsByScope] = useState<ScopeSettings | null>(null);
    const [settings, setSettings] = useState<{ enabled: boolean; revision: string } | null>(null);
    const settingsRef = useRef<{ enabled: boolean; revision: string } | null>(null);
    const [changingSettings, setChangingSettings] = useState(false);
    const [sending, setSending] = useState(false);
    const [deliveryOnly, setDeliveryOnly] = useState(false);
    const [dueModes, setDueModes] = useState<ReturnType<typeof dueEducationModes>>([]);
    const [plan, setPlan] = useState<AutomaticPlan | null>(null);
    const [phase, setPhase] = useState('');
    const [periodId, setPeriodId] = useState(initialSelection?.periodId ?? '');
    const [mode, setMode] = useState<PreviewMode>(initialSelection?.mode ?? (scope === 'all-centers' ? 'summary' : 'reminder'));
    const [selected, setSelected] = useState<string[]>([]);
    const dueSelection = useRef<string[] | null>(initialSelection?.moduleIds ?? null);
    const [preview, setPreview] = useState<AutomaticPreview | null>(null);
    const [mailIndex, setMailIndex] = useState(0);
    const [loading, setLoading] = useState(true);
    const [generating, setGenerating] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const latest = useRef<{ plan: AutomaticPlan; revision: string; cycleId: string; phase: string } | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        let refreshing = false;
        async function load() {
            if (refreshing || controller.signal.aborted) return;
            refreshing = true;
            try {
                const response = await authenticatedFetch(`${API}?scope=${encodeURIComponent(scope)}`, { signal: controller.signal });
                const data = await response.json();
                if (controller.signal.aborted) return;
                if (data.settingsByScope) setSettingsByScope(data.settingsByScope);
                if (data.settings) {
                    if (settingsRef.current && settingsRef.current.revision !== data.settings.revision) setPreview(null);
                    settingsRef.current = data.settings; setSettings(data.settings);
                    setDueModes(data.dueModes ?? []);
                }
                if (!response.ok) throw new Error(data.error || '교육기관 일정을 불러오지 못했습니다.');
                const current: AutomaticPlan = data.plan;
                const previous = latest.current;
                const changed = !previous || previous.plan.year !== current.year || previous.plan.version !== current.version ||
                    previous.revision !== data.scheduleRevision || previous.cycleId !== data.cycleId;
                latest.current = { plan: current, revision: data.scheduleRevision, cycleId: data.cycleId, phase: data.phase };
                setPhase(data.phase);
                if (!changed) {
                    if (previous?.phase !== data.phase) setPreview(null);
                    return;
                }
                const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
                const next = current.periods.find(period => period.deadline >= today) ?? current.periods.at(-1)!;
                setPlan(current);
                setPeriodId(old => current.periods.some(period => period.id === old) ? old : next.id);
                setPreview(null); setError('');
                if (previous) setNotice('최신 일정표로 발송 예정일을 자동 갱신했습니다.');
            } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '일정을 불러오지 못했습니다.'); }
            finally { refreshing = false; if (!controller.signal.aborted) setLoading(false); }
        }
        void load();
        const refreshVisible = () => { if (document.visibilityState === 'visible') void load(); };
        const timer = window.setInterval(refreshVisible, 60000);
        window.addEventListener('focus', refreshVisible);
        document.addEventListener('visibilitychange', refreshVisible);
        return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus', refreshVisible);
            document.removeEventListener('visibilitychange', refreshVisible); };
    }, [attempt, scope]);

    useEffect(() => {
        const currentPeriod = plan?.periods.find(item => item.id === periodId);
        if (!plan || !currentPeriod) return;
        const ids = mode !== 'summary' ? eligibleModules(plan, currentPeriod, mode).map(module => module.id) : [];
        const preferred = dueSelection.current;
        dueSelection.current = null;
        setSelected(preferred ? ids.filter(id => preferred.includes(id)) : ids);
    }, [plan, periodId, mode]);

    const period = plan?.periods.find(item => item.id === periodId);
    const eligible = plan && period && mode !== 'summary' ? eligibleModules(plan, period, mode) : [];
    const eligibleIds = new Set(eligible.map(module => module.id));
    const visible = plan?.modules.filter(module => module.periodIds.includes(periodId)) ?? [];
    const allSelected = eligible.length > 0 && eligible.every(module => selected.includes(module.id));
    const busy = generating || sending;
    const delivery = preview?.delivery;
    const mails = (deliveryOnly ? delivery?.mails : preview?.mails) ?? [];
    const mail = mails[mailIndex];

    function changePeriod(value: string) {
        setPeriodId(value); setPreview(null); setError('');
    }
    function changeMode(value: PreviewMode) {
        setMode(value); setPreview(null); setError('');
    }
    async function generate() {
        const snapshot = latest.current;
        if (!plan || !snapshot || (mode !== 'summary' && !selected.length) || busy) return;
        setGenerating(true); setError(''); setPreview(null);
        try {
            const response = await authenticatedFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ scope, year: plan.year, version: plan.version, periodId, mode, moduleIds: selected, scheduleRevision: snapshot.revision }) });
            const data = await response.json();
            if (!response.ok) {
                if (response.status === 409) setAttempt(value => value + 1);
                throw new Error(data.error || '미리보기를 생성하지 못했습니다.');
            }
            if (latest.current?.revision !== snapshot.revision || latest.current?.cycleId !== snapshot.cycleId ||
                latest.current?.plan.version !== snapshot.plan.version || latest.current?.phase !== 'active') return;
            if (data.delivery && settingsRef.current?.revision !== data.delivery.settingsRevision) { setAttempt(value => value + 1); return; }
            setPreview(data); setDeliveryOnly(Boolean(data.delivery?.enabled && data.delivery.mails.length)); setMailIndex(0);
        } catch (err) { setError(err instanceof Error ? err.message : '미리보기 생성에 실패했습니다.'); }
        finally { setGenerating(false); }
    }

    async function toggleAutomatic(enabled: boolean, chosen: AutomaticScope | 'all' = scope) {
        if (changingSettings) return;
        setChangingSettings(true); setError(''); setNotice('');
        try {
            const response = await authenticatedFetch(API, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled, scope: chosen }) });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || '자동관리 상태를 저장하지 못했습니다.');
            setSettingsByScope(data.settingsByScope);
            const current = data.settingsByScope[scope];
            settingsRef.current = current; setSettings(current);
            setPreview(null); setDueModes([]); onPendingChanged?.();
            const target = chosen === 'all' ? '전체 교육기관 및 관리자 종합' : scopeLabel[chosen];
            setNotice(enabled ? `${target} 자동 관리가 활성화되었습니다. 실제 발송에는 관리자 확인이 필요합니다.` : `${target} 자동 관리가 비활성화되었습니다. 추가 발송이 중단됩니다.`);
        } catch (err) { setError(err instanceof Error ? err.message : '자동관리 상태를 저장하지 못했습니다.'); }
        finally { setChangingSettings(false); setAttempt(value => value + 1); }
    }

    async function decideApproved(action: 'send' | 'decline') {
        const snapshot = latest.current;
        if (!plan || !snapshot || !settings?.enabled || !delivery?.approvalDigest || !delivery.mails.length || busy) return;
        const dates = [...new Set(delivery.mails.map(mail => mail.plannedDate))].sort();
        const confirmation = action === 'send' ? `실제 메일 ${delivery.mails.length}통을 발송하시겠습니까?\n교육기관: ${scopeLabel[scope]}\n수신 유형: ${labels[modeAudience[mode]]}\n발송 예정일: ${dates.join(', ')}\n문안 확인 후 발송을 승인해 주세요.` : `메일 ${delivery.mails.length}통을 발송하지 않겠습니까?\n이 결정은 저장되며 해당 문안은 다시 발송 대상에 포함되지 않습니다.`;
        if (!window.confirm(confirmation)) return;
        setSending(true); setError(''); setNotice('');
        try {
            const response = await authenticatedFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ scope, year: plan.year, version: plan.version, periodId, mode, moduleIds: selected,
                    scheduleRevision: snapshot.revision, action, approvalDigest: delivery.approvalDigest }) });
            const data = await response.json();
            if (!response.ok) {
                setPreview(data.preview ?? null); setMailIndex(0);
                if (response.status === 409) setAttempt(value => value + 1);
                throw new Error(data.error || '메일 발송에 실패했습니다.');
            }
            setPreview(null);
            if (action === 'send') setNotice(`발송 결과 · 성공 ${data.result.sent}통 · 중단 또는 중복 ${data.result.skipped}통 · 발송 확인 필요 ${data.result.uncertain}통`);
            else setNotice('발송 제외 ' + data.result.declined + '통 · 중단 또는 중복 ' + data.result.skipped + '통');
            onPendingChanged?.();
        } catch (err) { setError(err instanceof Error ? err.message : '메일 발송 결과를 확인하지 못했습니다.'); }
        finally { setSending(false); setAttempt(value => value + 1); }
    }

    return <section className="min-w-0 space-y-4 text-slate-900" aria-label="자동 관리">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="flex items-center gap-2 text-lg font-bold"><CalendarCheck className="h-5 w-5 text-blue-700" /> 자동 관리</h1>
            <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">관리자 확인 후 발송</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <label className="flex items-center gap-2 font-medium">교육기관
                <select aria-label="자동관리 교육기관" value={scope} disabled={busy || changingSettings} onChange={event => onScopeChange(event.target.value as AutomaticScope)} className="rounded border bg-white px-2 py-1">
                    {AUTOMATIC_SCOPES.map(item => <option key={item} value={item}>{scopeLabel[item]}{settingsByScope ? ` · ${settingsByScope[item].enabled ? '활성화' : '비활성화'}` : ''}</option>)}
                </select>
            </label>
            <span className={`mr-2 font-semibold ${settings?.enabled ? 'text-emerald-700' : 'text-slate-600'}`}>{scopeLabel[scope]} {settings ? (settings.enabled ? '활성화' : '비활성화') : '상태 확인 중'}</span>
            <button type="button" title="자동관리를 활성화하여 발송 예정일을 안내하고 승인된 메일 발송을 허용합니다." disabled={!settings || settings.enabled || changingSettings} onClick={() => void toggleAutomatic(true)} className="rounded border border-emerald-600 bg-white px-3 py-1.5 font-medium text-emerald-800 disabled:opacity-40">활성화</button>
            <button type="button" title="자동관리 메일 발송을 중단합니다. 이미 발송을 시작한 메일은 완료될 수 있습니다." disabled={!settings || !settings.enabled || changingSettings} onClick={() => void toggleAutomatic(false)} className="rounded border border-red-600 bg-white px-3 py-1.5 font-medium text-red-800 disabled:opacity-40">비활성화</button>
            <div className="ml-auto flex flex-wrap gap-2">
                <button type="button" title="세 교육기관과 관리자 종합 자동관리를 모두 활성화합니다." disabled={!settingsByScope || AUTOMATIC_SCOPES.every(item => settingsByScope[item].enabled) || changingSettings}
                    onClick={() => void toggleAutomatic(true, 'all')} className="rounded border bg-white px-3 py-1.5 text-emerald-800 disabled:opacity-40">전체 활성화</button>
                <button type="button" title="모든 교육기관 및 관리자 종합의 추가 발송을 중단합니다." disabled={!settingsByScope || AUTOMATIC_SCOPES.every(item => !settingsByScope[item].enabled) || changingSettings}
                    onClick={() => void toggleAutomatic(false, 'all')} className="rounded border bg-white px-3 py-1.5 text-red-800 disabled:opacity-40">전체 비활성화</button>
            </div>
        </div>
        {settings?.enabled && dueModes.length > 0 && <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">
            <span className="font-semibold text-blue-800">오늘 발송 예정 일정</span>
            {dueModes.map(item => <button type="button" key={item.mode} title="오늘의 발송 대상과 문안을 확인합니다." disabled={busy}
                onClick={() => {
                    if (item.periodId !== periodId || item.mode !== mode) dueSelection.current = item.moduleIds;
                    changePeriod(item.periodId); changeMode(item.mode); setSelected(item.moduleIds);
                }}
                className="rounded border bg-white px-2 py-1 text-blue-800">{modeLabel[item.mode]}</button>)}
        </div>}
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error} <button title="자동관리 일정표를 다시 조회합니다." onClick={() => setAttempt(value => value + 1)} disabled={busy} className="ml-2 underline">일정 다시 조회</button></div>}
        {notice && <p role="status" className="rounded bg-blue-50 p-2 text-xs text-blue-800">{notice}</p>}
        {loading ? <p role="status" className="flex items-center gap-2 py-8 text-sm text-slate-600"><LoaderCircle className="h-4 w-4 animate-spin" /> {scopeLabel[scope]} 연간 일정을 읽는 중…</p> : plan && period && <>
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                    <span>{scopeLabel[scope]} · {plan.year}년도{scope !== 'all-centers' ? ` · 일정 v${plan.version}` : ' · 최신 등록 일정'}</span>
                    <label className="flex items-center gap-2 font-medium">교육기간<select aria-label="교육기간" value={periodId} disabled={busy} onChange={event => changePeriod(event.target.value)} className="rounded border bg-white px-2 py-1">
                        {plan.periods.map(item => <option key={item.id} value={item.id}>{item.label} ({item.deadline})</option>)}
                    </select></label>
                    <label className="flex items-center gap-2 font-medium">발송 유형<select aria-label="발송 유형" value={mode} disabled={busy} onChange={event => changeMode(event.target.value as PreviewMode)} className="rounded border bg-white px-2 py-1">
                        {PREVIEW_MODES.filter(item => (item === 'summary') === (scope === 'all-centers')).map(item => <option key={item} value={item}>{modeLabel[item]}</option>)}
                    </select></label>
                </div>
                <p className="text-xs text-slate-600">수신 대상 {labels[modeAudience[mode]]} · {mode === 'summary' ? `전 센터 종합 발송 예정일 ${period.deadline}` : '선택한 반월에 해당 발송 시점이 있는 모듈 선택'} · 현재 기록 기준 미리보기</p>
            </div>
            {mode === 'summary' ? <p className="rounded-lg border bg-slate-50 p-3 text-sm">현재 교육연도에 등록된 전체 교육기관의 해당 반월 일정을 조회하여 하나의 종합 메일을 생성합니다.</p> : <>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-sm"><thead className="bg-slate-100 text-left text-xs font-semibold text-slate-700"><tr>
                    <th className="p-2"><input aria-label="판정 가능한 모듈 전체 선택" type="checkbox" checked={allSelected} disabled={!eligible.length || busy} onChange={event => { setSelected(event.target.checked ? eligible.map(row => row.id) : []); setPreview(null); }} /></th>
                    <th className="p-2">대상</th><th className="p-2">교육 모듈</th><th className="p-2">기간</th><th className="p-2">시작</th><th className="p-2">중간 진도</th><th className="p-2">마감 전</th><th className="p-2">교육자 보고·마감</th><th className="p-2">판정 범위</th>
                </tr></thead><tbody>
                    {visible.map(module => {
                        const timing = moduleTiming(plan, module, periodId)!;
                        return <tr key={module.id} className="border-t border-slate-200"><td className="p-2"><input aria-label={module.name} type="checkbox" disabled={generating || !eligibleIds.has(module.id)} checked={selected.includes(module.id)} onChange={event => { setSelected(values => event.target.checked ? [...values, module.id] : values.filter(id => id !== module.id)); setPreview(null); }} /></td>
                            <td className="whitespace-nowrap p-2">{module.target || '미지정'}</td><td className="p-2">{module.name}</td>
                            <td className="whitespace-nowrap p-2">{timing.short ? '단기' : '장기'}</td>
                            {(['start', 'progress', 'reminder', 'final'] as const).map(event => <td key={event} className={`whitespace-nowrap p-2 ${mode === event && eligibleIds.has(module.id) ? 'bg-blue-50 font-semibold text-blue-800' : ''}`}>{timing[event] ?? '—'}</td>)}
                            <td className={`p-2 text-xs ${module.mapping ? 'text-slate-600' : 'text-amber-700'}`}>{module.note || '기존 리포트'}</td></tr>;
                    })}
                    {!visible.length && <tr><td colSpan={9} className="p-5 text-center text-slate-500">해당 반월의 교육 일정이 없습니다.</td></tr>}
                </tbody></table>
            </div></>}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-slate-600">{mode === 'summary' ? '모든 교육기관 종합' : `${visible.length}개 일정 · 자동 판정 선택 ${selected.length}개`}{phase !== 'active' && ' · 교육주기 교체 중'}</span>
                <button type="button" title="기존 리포트를 읽어 발송 예정 문안만 생성합니다." disabled={(mode !== 'summary' && !selected.length) || busy || phase !== 'active'} onClick={() => void generate()} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
                    {generating ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />}{generating ? '수료 기록 조회 중…' : '발송 예정 메일 미리보기'}
                </button>
            </div>
            {preview && <div className="space-y-3 rounded-lg border border-slate-300 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">수료 집계 및 메일 미리보기</h2><span className="text-xs text-slate-500">조회 {dateLabel(preview.asOf)} {scope !== 'all-centers' && ` · 일정 v${preview.planVersion}`}</span></div>
                <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-100 text-left text-xs"><tr><th className="p-2">기관</th><th className="p-2">모듈</th><th className="p-2">직위</th><th className="p-2">대상</th><th className="p-2">이수</th><th className="p-2">미이수</th><th className="p-2">확인 필요</th><th className="p-2">판정 범위</th></tr></thead><tbody>{preview.summaries.map(item => <tr key={item.institution + item.moduleId} className="border-t"><td className="p-2">{item.institution}</td><td className="p-2">{item.name}</td><td className="p-2">{item.target || '미지정'}</td><td className="p-2">{item.untracked && !item.eligible ? '확인 필요' : item.eligible}</td><td className="p-2 text-emerald-700">{item.untracked ? '—' : item.complete}</td><td className="p-2 text-red-700">{item.untracked ? '—' : item.incomplete}</td><td className="p-2 text-amber-700">{item.untracked ? '현장·대상 확인' : item.unknown}</td><td className="p-2 text-xs">{item.scope}</td></tr>)}</tbody></table></div>
                {preview.warnings.length > 0 && <ul className="space-y-1 rounded-md bg-amber-50 p-2 text-sm text-amber-800">{preview.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{labels[modeAudience[preview.mode]]} 메일 {mails.length}통</h3>
                    {delivery && <div className="flex flex-wrap items-center gap-2">
                        <button type="button" title="선택한 반월의 전체 예정 문안을 확인합니다." onClick={() => { setDeliveryOnly(false); setMailIndex(0); }} disabled={busy}
                            className={`rounded border px-3 py-1 text-sm ${!deliveryOnly ? 'bg-blue-50 text-blue-800' : ''}`}>전체 예정 {preview.mails.length}통</button>
                        <button type="button" title="예정일이 도래했고 아직 발송 기록이 없는 문안을 확인합니다." onClick={() => { setDeliveryOnly(true); setMailIndex(0); }} disabled={busy}
                            className={`rounded border px-3 py-1 text-sm ${deliveryOnly ? 'bg-blue-50 text-blue-800' : ''}`}>발송 승인 대상 {delivery.mails.length}통</button>
                        <button type="button" title="확인 창에서 승인한 후 발송합니다." disabled={busy || changingSettings || !settings?.enabled || !deliveryOnly || !delivery.approvalDigest || !delivery.mails.length}
                            onClick={() => void decideApproved('send')} className="rounded bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40">{sending ? '처리 중…' : '메일 발송'}</button>
                        <button type="button" title="확인 후 현재 승인 대상 메일을 발송에서 제외합니다." disabled={busy || changingSettings || !settings?.enabled || !deliveryOnly || !delivery.approvalDigest || !delivery.mails.length}
                            onClick={() => void decideApproved('decline')} className="rounded border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 disabled:opacity-40">발송하지 않음</button>
                    </div>}
                </div>
                {delivery && <p className="text-xs text-slate-600">예정일 도래 · 기존 처리 항목 {delivery.recordedCount}개{delivery.uncertainCount > 0 && ` (발송 여부 확인 필요 ${delivery.uncertainCount}개)`}{!settings?.enabled && ' · 자동 관리 비활성화 상태'}</p>}
                {mail ? <article className="rounded-lg border border-slate-300 p-3" aria-label="메일 문안"><label className="mb-3 flex flex-wrap items-center gap-2 text-sm font-medium">받는 사람<select aria-label="미리보기 수신자" value={mailIndex} onChange={event => setMailIndex(Number(event.target.value))} className="max-w-full rounded border px-2 py-1">{mails.map((message, index) => <option key={message.to + message.plannedDate} value={index}>{message.plannedDate} · {message.to}</option>)}</select></label>
                    <h3 className="flex items-center gap-2 text-base font-semibold"><Mail className="h-4 w-4" />{mail.subject}</h3><p className="my-2 text-sm">{mail.intro}</p>
                    <div className="max-h-[420px] overflow-auto"><table className="w-full text-sm"><thead className="sticky top-0 bg-slate-100 text-left text-xs"><tr>{mail.columns.map(column => <th key={column} className="border p-2">{column}</th>)}</tr></thead><tbody>{mail.rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column} className="border p-2 align-top">{value}</td>)}</tr>)}</tbody></table></div>
                    {!mail.rows.length && <p className="py-3 text-sm text-emerald-800">보고할 미이수 항목이 없습니다.</p>}
                    <p className="mt-3 whitespace-pre-line text-xs text-slate-600">{mail.note}</p>
                </article> : <p className="rounded-md bg-slate-50 p-4 text-sm text-slate-600">이 유형의 발송 예정 메일이 없습니다.</p>}
            </div>}
        </>}
    </section>;
}
