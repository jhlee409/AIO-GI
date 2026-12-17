/**
 * Admin Root Page
 * Default admin panel page with sidebar navigation
 */
'use client';

import { useEffect, useRef, useState } from 'react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { modeLabel, scopeLabel, type AutomaticScope, type PendingMailGroup } from '@/lib/automatic-education';
import { Users, FileUp, CalendarDays, CalendarCheck } from 'lucide-react';
import TrainingCyclePanel from '@/components/admin/TrainingCyclePanel';
import EducationSchedulePanel from '@/components/admin/EducationSchedulePanel';
import AutomaticEducationPanel from '@/components/admin/AutomaticEducationPanel';
import AdminUsersPage from './users/page';
import AdminContentsPage from './contents/page';

export default function AdminPage() {
    const [pendingGroups, setPendingGroups] = useState<PendingMailGroup[]>([]);
    const [pendingOpen, setPendingOpen] = useState(false);
    const [pendingError, setPendingError] = useState('');
    const [pendingRefresh, setPendingRefresh] = useState(0);
    const [initialSelection, setInitialSelection] = useState<PendingMailGroup | null>(null);
    const [selectionRevision, setSelectionRevision] = useState(0);
    const dialog = useRef<HTMLDialogElement>(null);
    const lastAlertDate = useRef('');
    const lastCheckDate = useRef('');
    const [automaticScope, setAutomaticScope] = useState<AutomaticScope>('AMC');
    const [selectedItem, setSelectedItem] = useState<string | null>('users');

    useEffect(() => {
        if (new URLSearchParams(window.location.search).get('view') === 'training-cycle') setSelectedItem('training-cycle');
    }, []);

    useEffect(() => {
        let checking = false;
        let lastCheckedAt = 0;
        const controller = new AbortController();
        const localDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        async function check() {
            if (checking || controller.signal.aborted || document.visibilityState !== 'visible') return;
            checking = true;
            try {
                const response = await authenticatedFetch('/api/admin/automatic-education?pendingOnly=1', { signal: controller.signal });
                const data = await response.json();
                if (controller.signal.aborted) return;
                if (!response.ok) throw new Error(data.error || '미발송 메일을 확인하지 못했습니다.');
                const groups: PendingMailGroup[] = data.groups ?? [];
                setPendingGroups(groups); setPendingError('');
                lastCheckDate.current = data.today;
                if (groups.length && lastAlertDate.current !== data.today) {
                    lastAlertDate.current = data.today;
                    setPendingOpen(true);
                }
                if (!groups.length) setPendingOpen(false);
            } catch (error) {
                if (!controller.signal.aborted) setPendingError(error instanceof Error ? error.message : '미발송 메일을 확인하지 못했습니다.');
            } finally { checking = false; lastCheckedAt = Date.now(); }
        }
        void check();
        const onFocus = () => { if (Date.now() - lastCheckedAt >= 60000) void check(); };
        const timer = window.setInterval(() => { if (lastCheckDate.current !== localDate()) void check(); }, 60000);
        window.addEventListener('focus', onFocus);
        document.addEventListener('visibilitychange', onFocus);
        return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
    }, [pendingRefresh]);

    useEffect(() => {
        const element = dialog.current;
        if (pendingOpen && !element?.open) element?.showModal();
        else if (!pendingOpen && element?.open) element.close();
    }, [pendingOpen]);

    function reviewGroup(group: PendingMailGroup) {
        setPendingOpen(false);
        setInitialSelection(group);
        setSelectionRevision(value => value + 1);
        setAutomaticScope(group.scope);
        setSelectedItem('automatic-education');
    }

    function changeAutomaticScope(scope: AutomaticScope) {
        setAutomaticScope(scope);
        setInitialSelection(null);
    }

    const adminItems = [
        { id: 'training-cycle', title: '교육주기 초기화', description: '전체 리포트와 학습 기록을 백업·검증한 뒤 삭제하고 남은 제출 영상을 정리합니다.', icon: FileUp },
        {
            id: 'users',
            title: '사용자 관리',
            description: '교육생 명단 추가·수정·삭제, Firebase Auth 미러링 및 선택 기록 정리를 합니다.',
            icon: Users,
        },
        {
            id: 'education-schedule',
            title: '각 교육기관 연간 일정',
            description: '연도와 교육기관별 최신 연간 일정을 조회하고 새 버전의 일정표를 등록합니다.',
            icon: CalendarDays,
        },
        {
            id: 'automatic-education',
            title: '자동 관리',
            description: '교육기관별 연간 일정으로 예정된 메일을 확인하고 관리자 승인 후 발송합니다.',
            icon: CalendarCheck,
        },
        {
            id: 'contents',
            title: 'Lecture List 관리',
            description: '강의 목록 엑셀을 올리고 등록된 강의 정보를 관리합니다.',
            icon: FileUp,
        },
    ];

    return (
        <div className="min-h-screen bg-gray-50">
            <dialog ref={dialog} aria-labelledby="pending-mail-title"
                onCancel={event => { event.preventDefault(); setPendingOpen(false); }}
                className="m-auto max-h-[85vh] w-[min(94vw,840px)] overflow-y-auto rounded-xl border border-slate-300 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-black/50">
                <h2 id="pending-mail-title" className="text-lg font-bold">미발송 교육관리 메일</h2>
                <p className="my-2 text-sm text-slate-600">오늘 또는 이전 예정일의 미발송 메일입니다. 문안을 확인하고 발송하거나 발송하지 않도록 결정할 수 있습니다.</p>
                <div className="max-h-[55vh] overflow-auto rounded border">
                    <table className="w-full text-left text-sm">
                        <thead className="sticky top-0 bg-slate-100"><tr><th className="p-2">예정일</th><th className="p-2">교육기관</th><th className="p-2">교육기간·유형</th><th className="p-2">메일</th><th className="p-2">선택</th></tr></thead>
                        <tbody>{pendingGroups.map(group => <tr key={group.scope + group.periodId + group.mode} className="border-t">
                            <td className="p-2 whitespace-nowrap">{group.dates.join(', ')}</td>
                            <td className="p-2">{scopeLabel[group.scope]}</td><td className="p-2">{group.periodLabel} · {modeLabel[group.mode]}</td>
                            <td className="p-2 whitespace-nowrap">{group.count}통</td><td className="p-2"><button type="button" title="선택한 일정의 현재 메일 문안을 확인하고 발송 여부를 결정합니다." onClick={() => reviewGroup(group)} className="whitespace-nowrap rounded border border-blue-500 px-2 py-1 text-blue-800">발송 여부 검토</button></td>
                        </tr>)}</tbody>
                    </table>
                </div>
                <div className="mt-4 flex justify-end"><button type="button" title="결정을 보류하고 다음 관리자 접속 때 다시 확인합니다." onClick={() => setPendingOpen(false)} className="rounded border px-4 py-2 text-sm">나중에 확인</button></div>
            </dialog>
            {/* Main Content */}
            <div className="w-full">
                <div className="flex gap-4 h-[calc(100vh-64px)]">
                    {/* Left Sidebar - 14% */}
                    <aside className="w-[14%] flex-shrink-0">
                        <div className="bg-white rounded-lg shadow-lg p-6 h-full overflow-y-auto">
                            <h2 className="text-2xl font-bold text-gray-900 mb-4">
                                관리자 패널
                            </h2>
                            <div className="mb-4"></div>
                            <nav className="space-y-1">
                                {adminItems.map((item) => {
                                    const Icon = item.icon;
                                    return (
                                        <button title={item.description}
                                            key={item.id}
                                            onClick={() => { setInitialSelection(null); setSelectedItem(item.id); }}
                                            className={`w-full text-left py-3 rounded-lg transition ${selectedItem === item.id
                                                ? 'bg-blue-600 text-white'
                                                : 'text-gray-700 hover:bg-gray-100'
                                                }`}
                                        >
                                            <div className="ml-3 flex items-center space-x-2">
                                                <Icon className="w-5 h-5" />
                                                <span>{item.title}</span>{item.id === "automatic-education" && pendingGroups.length > 0 && <span title="확인할 미발송 메일 있음" aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />}
                                            </div>
                                        </button>
                                    );
                                })}

                                {/* 초기 화면으로 이동 버튼 */}
                                <div className="mt-6 pt-4 border-t border-gray-200">
                                    <button title="관리자 패널의 초기 화면으로 이동합니다."
                                        onClick={() => setSelectedItem(null)}
                                        className={`w-full text-left py-3 rounded-lg transition ${selectedItem === null
                                            ? 'bg-gray-200 text-gray-800 font-semibold'
                                            : 'text-gray-600 hover:bg-gray-100'
                                            }`}
                                    >
                                        <div className="ml-3">
                                            초기 화면으로
                                        </div>
                                    </button>
                                </div>
                            </nav>
                        </div>
                    </aside>

                    {/* Right Content Area - 8/10 (80%) */}
                    <div className={`min-w-0 flex-1 bg-white rounded-lg shadow-lg overflow-y-auto ${selectedItem === 'education-schedule' ? 'px-4 py-1' : 'p-6'}`}>
                        {pendingGroups.length > 0 && <div role="status" className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                            <span>발송 예정일이 도래한 미발송 메일 {pendingGroups.reduce((sum, group) => sum + group.count, 0)}통</span>
                            <button type="button" title="예정일이 도래한 미발송 메일 목록을 엽니다." onClick={() => setPendingOpen(true)} className="rounded border bg-white px-3 py-1 font-medium text-blue-800">미발송 메일 확인</button>
                            <button type="button" title="최신 일정과 수료·발송 기록으로 미발송 메일을 다시 확인합니다." onClick={() => setPendingRefresh(value => value + 1)} className="text-blue-800 underline">다시 조회</button>
                        </div>}
                        {pendingError && <div role="alert" className="mb-3 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{pendingError} <button type="button" title="최신 일정과 수료·발송 기록으로 미발송 메일을 다시 확인합니다." onClick={() => setPendingRefresh(value => value + 1)} className="underline">다시 조회</button></div>}
                        {selectedItem === null ? (
                            <div className="flex flex-col h-full">
                                <div className="mb-6">
                                    <h1 className="text-3xl font-bold text-gray-900 mb-2">
                                        관리자 패널
                                    </h1>
                                    <p className="text-lg text-gray-700">
                                        관리할 항목을 선택해 주세요. 사용자 관리에서 명단을 추가하거나 수정하고 Firebase Auth에 미러링할 수 있습니다. 전체 교육주기 종료 시에는 교육주기 초기화를 이용하세요.
                                    </p>
                                </div>
                                <div className="border-t border-gray-300 mb-6"></div>

                                {/* Admin Items Grid */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                                    {adminItems.map((item) => {
                                        return (
                                            <button title={item.description}
                                                type="button"
                                                key={item.id}
                                                onClick={() => { setInitialSelection(null); setSelectedItem(item.id); }}
                                                className="bg-blue-500 border border-blue-600 rounded-lg shadow-sm p-6 hover:bg-blue-400 hover:shadow-md transition-all duration-300 ease-in-out cursor-pointer text-white text-left"
                                            >
                                                <span className="block text-xl font-semibold text-white mb-3">
                                                    {item.title}
                                                </span>
                                                <span className="block text-white text-sm mb-4">
                                                    {item.description}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        ) : selectedItem === 'users' ? (
                            <AdminUsersPage />
                        ) : selectedItem === 'training-cycle' ? (
                            <TrainingCyclePanel />
                        ) : selectedItem === 'education-schedule' ? (
                            <EducationSchedulePanel />
                        ) : selectedItem === 'automatic-education' ? (
                            <AutomaticEducationPanel key={automaticScope + selectionRevision + (initialSelection ? initialSelection.periodId + initialSelection.mode : '')} scope={automaticScope} onScopeChange={changeAutomaticScope} initialSelection={initialSelection} onPendingChanged={() => setPendingRefresh(value => value + 1)} />
                        ) : selectedItem === 'contents' ? (
                            <AdminContentsPage />
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
}
