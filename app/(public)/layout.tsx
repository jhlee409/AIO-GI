/**
 * Public Layout
 * Layout for general users with dynamic navigation based on auth state
 */
'use client';

import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { authenticatedFetch, getCachedIdToken } from '@/lib/client-authenticated-fetch';
import { fetchSharedUserInfo } from '@/lib/client-user-info';
import { Home, BookOpen, LogIn, LogOut, Settings, GraduationCap } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

export default function PublicLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const { user, role, loading: authLoading } = useAuth();
    const router = useRouter();
    const [isInstructor, setIsInstructor] = useState(false);
    const [checkingInstructor, setCheckingInstructor] = useState(false);
    const [userPosition, setUserPosition] = useState<string>('');

    // 브라우저를 닫거나 탭을 닫을 때 진행 중인 시청 시간 저장
    useEffect(() => {
        if (!user?.email) return;

        const saveWatchTime = () => {
            if (new URLSearchParams(window.location.search).get('readOnly') === '1') return;
            const email = user.email;
            if (!email) return;

            // navigator.sendBeacon을 사용하여 더 확실하게 전송 (브라우저 종료 시에도 작동)
            const formData = new FormData();
            formData.append('email', email);
            const idToken = getCachedIdToken();
            if (idToken) formData.append('idToken', idToken);

            // sendBeacon이 실패하면 fetch with keepalive 사용
            if (!navigator.sendBeacon('/api/video/watch-time/save-on-logout', formData)) {
                // sendBeacon이 지원되지 않거나 실패한 경우 fetch with keepalive 사용
                fetch('/api/video/watch-time/save-on-logout', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
                    },
                    body: JSON.stringify({ email }),
                    keepalive: true, // 페이지 언로드 후에도 요청이 완료되도록 보장
                }).catch(() => {
                    // 에러는 무시 (브라우저가 닫히는 중이므로)
                });
            }
        };

        // beforeunload 이벤트: 브라우저를 닫거나 새로고침할 때
        const handleBeforeUnload = () => {
            saveWatchTime();
        };

        // pagehide 이벤트: 페이지가 숨겨질 때 (beforeunload보다 더 안정적)
        const handlePageHide = (e: PageTransitionEvent) => {
            // persisted가 false이면 브라우저를 닫거나 탭을 닫는 것
            if (!e.persisted) {
                saveWatchTime();
            }
        };

        // visibilitychange 이벤트: 탭이 숨겨질 때도 저장
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden' && new URLSearchParams(window.location.search).get('readOnly') !== '1') {
                // 탭이 숨겨질 때 진행 중인 시청 세션 저장
                fetch('/api/video/watch-time/save-on-logout', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...(getCachedIdToken() ? { Authorization: `Bearer ${getCachedIdToken()}` } : {}),
                    },
                    body: JSON.stringify({ email: user.email }),
                    keepalive: true,
                }).catch(() => {
                    // 에러는 무시
                });
            }
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        window.addEventListener('pagehide', handlePageHide);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            window.removeEventListener('pagehide', handlePageHide);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [user?.email]);

    // Check instructor status and position when user is logged in
    useEffect(() => {
        const checkUserInfo = async () => {
            if (!user?.email || authLoading) {
                setIsInstructor(false);
                setUserPosition('');
                return;
            }

            setCheckingInstructor(true);
            try {
                // Check instructor status
                const encodedEmail = encodeURIComponent(user.email);
                const [instructorResponse, profileResponse] = await Promise.all([
                    fetchSharedUserInfo(`/api/user/instructor-status?email=${encodedEmail}`),
                    fetchSharedUserInfo(`/api/user/profile?email=${encodedEmail}`),
                ]);
                if (instructorResponse.ok) {
                    const contentType = instructorResponse.headers.get('content-type');
                    if (contentType && contentType.includes('application/json')) {
                        const instructorData = await instructorResponse.json();
                        setIsInstructor(instructorData.isInstructor || false);
                    } else {
                        console.error('Expected JSON but got:', contentType);
                    }
                }

                // Get user position
                if (profileResponse.ok) {
                    const contentType = profileResponse.headers.get('content-type');
                    if (contentType && contentType.includes('application/json')) {
                        const profileData = await profileResponse.json();
                        setUserPosition(profileData.position || '');
                    } else {
                        console.error('Expected JSON but got:', contentType);
                    }
                }
            } catch (error) {
                console.error('Error checking user info:', error);
                setIsInstructor(false);
                setUserPosition('');
            } finally {
                setCheckingInstructor(false);
            }
        };

        checkUserInfo();
    }, [user?.email, authLoading]);

    // 시청 시간 저장 함수 (홈 버튼과 로그아웃에서 공통 사용)
    const saveWatchTimeBeforeNavigation = async () => {
        if (user?.email) {
            try {
                await authenticatedFetch('/api/video/watch-time/save-on-logout', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        email: user.email
                    }),
                    keepalive: true, // 요청이 완료되도록 보장
                });
            } catch (error) {
                console.error('Error saving watch time:', error);
            }
        }
    };

    const handleLogout = async () => {
        window.dispatchEvent(new Event('requestVerifiedLogout'));
    };

    // 홈 버튼 클릭 핸들러
    const handleHeaderNavigation = async (e: React.MouseEvent<HTMLAnchorElement>, destination: string) => {
        e.preventDefault();

        const canLeave = await new Promise<boolean>(resolve => {
            const detail = { handled: false, resolve };
            window.dispatchEvent(new CustomEvent('requestLearningExit', { detail }));
            if (!detail.handled) resolve(true);
        });
        if (!canLeave) return;

        // 홈으로 이동하기 전에 진행 중인 시청 시간 저장
        // 1. 먼저 커스텀 이벤트를 발생시켜 course page의 saveCurrentVideoWatchTime이 호출되도록 함
        //    (이렇게 하면 동영상 플레이어의 최신 시청 시간이 저장됨)
        const saveEvent = new CustomEvent('saveVideoWatchTime', { bubbles: true });
        window.dispatchEvent(saveEvent);

        // 이벤트 처리 시간을 주기 위해 짧은 대기
        await new Promise(resolve => setTimeout(resolve, 200));

        // 2. 그 다음 save-on-logout API를 호출하여 'checking' 세션을 'final'로 변환
        await saveWatchTimeBeforeNavigation();

        router.push(destination);
    };

    return (
        <div className="min-h-screen flex flex-col [&:has([data-course-expanded])>header]:hidden">
            {/* Header */}
            <header id="public-banner" className="bg-gradient-to-r from-blue-600 to-blue-800 text-white shadow-lg">
                <div className="container mx-auto px-4 py-4">
                    <div className="flex items-center justify-between">
                        <Link href="/" onClick={(e) => { void handleHeaderNavigation(e, '/'); }} className="flex items-center space-x-2 hover:opacity-80 transition">
                            <BookOpen className="w-8 h-8" />
                            <span className="text-xl font-bold">AIO-GI (GI Training Program)</span>
                        </Link>

                        <nav className="flex items-center space-x-4 ml-auto">
                            {/* Show different options based on auth state */}
                            {user ? (
                                <>
                                    {/* Show Instructor Panel link for instructors (not for R3, F1, F2) */}
                                    {/* Also show for admins */}
                                    {!checkingInstructor &&
                                        (role === 'admin' || (isInstructor &&
                                            userPosition !== 'R3' && userPosition !== 'F1' &&
                                            !['F2', 'F2C', 'F2D', 'FCD'].includes(userPosition || ''))) && (
                                            <Link
                                                href="/instructor"
                                                onClick={(e) => { void handleHeaderNavigation(e, '/instructor'); }}
                                                className="flex items-center space-x-1 bg-purple-500 text-white px-4 py-2 rounded-lg hover:bg-purple-600 transition"
                                            >
                                                <GraduationCap className="w-5 h-5" />
                                                <span>교육자 패널</span>
                                            </Link>
                                        )}

                                    {/* Show Admin Panel link only for admins (not for R3, F1, F2) */}
                                    <Link href="/submitted-video" target="_blank" rel="noopener noreferrer" className="text-white hover:text-blue-100 text-sm font-medium" title="본인 또는 교육 담당 기관의 제출 동영상을 조회합니다.">제출 영상</Link>
                                    {role === 'admin' && (
                                            <Link
                                                href="/admin"
                                                onClick={(e) => { void handleHeaderNavigation(e, '/admin'); }}
                                                className="flex items-center space-x-1 bg-yellow-500 text-white px-4 py-2 rounded-lg hover:bg-yellow-600 transition"
                                            >
                                                <Settings className="w-5 h-5" />
                                                <span>관리자 패널</span>
                                            </Link>
                                        )}

                                    {/* Home button */}
                                    <Link
                                        href="/"
                                        prefetch={false}
                                        onClick={(e) => { void handleHeaderNavigation(e, '/'); }}
                                        className="flex items-center space-x-1 bg-white text-blue-600 px-4 py-2 rounded-lg hover:bg-blue-50 transition cursor-pointer"
                                    >
                                        <Home className="w-5 h-5" />
                                        <span>홈</span>
                                    </Link>

                                    {/* Logout button for logged-in users */}
                                    <button
                                        onClick={handleLogout}
                                        className="flex items-center space-x-1 bg-white text-blue-600 px-4 py-2 rounded-lg hover:bg-blue-50 transition"
                                    >
                                        <LogOut className="w-5 h-5" />
                                        <span>로그아웃</span>
                                    </button>
                                </>
                            ) : (
                                /* Login button for non-logged-in users */
                                <Link
                                    href="/login"
                                    className="flex items-center space-x-1 bg-white text-blue-600 px-4 py-2 rounded-lg hover:bg-blue-50 transition"
                                >
                                    <LogIn className="w-5 h-5" />
                                    <span>로그인</span>
                                </Link>
                            )}
                        </nav>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-1 bg-gray-50">
                {children}
            </main>

            {/* Footer */}
            <footer className="bg-gray-800 text-white py-6">
                <div className="container mx-auto px-4 text-center">
                    <p className="text-sm">© 2026 by Gin Hyug Lee. All rights reserved.</p>
                </div>
            </footer>
        </div>
    );
}
