/**
 * Admin Root Page
 * Default admin panel page with sidebar navigation
 */
'use client';

import { useEffect, useState } from 'react';
import { Users, FileUp, CalendarDays, AlertTriangle } from 'lucide-react';
import TrainingCyclePanel from '@/components/admin/TrainingCyclePanel';
import EducationSchedulePanel from '@/components/admin/EducationSchedulePanel';
import SimulatorResultMailPanel from '@/components/admin/SimulatorResultMailPanel';
import OperationsIncidentsPanel from '@/components/admin/OperationsIncidentsPanel';
import AdminUsersPage from './users/page';
import AdminContentsPage from './contents/page';

export default function AdminPage() {
    const [selectedItem, setSelectedItem] = useState<string | null>('users');

    useEffect(() => {
        if (new URLSearchParams(window.location.search).get('view') === 'training-cycle') setSelectedItem('training-cycle');
    }, []);

    const adminItems = [
        { id: 'training-cycle', title: '교육주기 초기화', description: '기수 종료 시 전체 기록·명단을 PC 백업·검증하고 관리자 외 계정과 기존 기록·제출 영상을 정리합니다. 새 기수 기관별 등록과 사전학습을 준비합니다.', icon: FileUp },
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
        { id: 'operations-incidents', title: '운영장애 관리', description: '로그인한 모든 사용자의 분석·메일 장애와 브라우저·업로드 진단을 확인합니다. 사용자 진단의 검토 완료는 성적이나 제출 자료를 변경하지 않습니다.', icon: AlertTriangle },
        {
            id: 'contents',
            title: 'Lecture List 관리',
            description: '강의 목록 엑셀을 올리고 등록된 강의 정보를 관리합니다.',
            icon: FileUp,
        },
    ];

    return (
        <div className="min-h-screen bg-gray-50">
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
                                            onClick={() => setSelectedItem(item.id)}
                                            className={`w-full text-left py-3 rounded-lg transition ${selectedItem === item.id
                                                ? 'bg-blue-600 text-white'
                                                : 'text-gray-700 hover:bg-gray-100'
                                                }`}
                                        >
                                            <div className="ml-3 flex items-center space-x-2">
                                                <Icon className="w-5 h-5" />
                                                <span>{item.title}</span>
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
                                                onClick={() => setSelectedItem(item.id)}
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
                        ) : selectedItem === 'operations-incidents' ? (
                            <>
                                <SimulatorResultMailPanel />
                                <OperationsIncidentsPanel />
                            </>
                        ) : selectedItem === 'contents' ? (
                            <AdminContentsPage />
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
}
