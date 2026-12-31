/**
 * Auth Context Provider
 * Manages authentication state across the application
 */
'use client';

import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { User, onAuthStateChanged, onIdTokenChanged } from 'firebase/auth';
import { auth } from '@/lib/firebase-client';
import type { UserRole } from '@/types';
import { useAutoLogout } from '@/lib/hooks/useAutoLogout';
import { useSessionActivity } from '@/lib/hooks/useSessionActivity';
import { LearningLogoutHandler } from '@/components/LearningLogoutHandler';
import ClientOperationsMonitor from '@/components/ClientOperationsMonitor';
import { setLearningTokenProvider } from '@/lib/learning-session';
import { setCachedIdToken } from '@/lib/client-authenticated-fetch';

setLearningTokenProvider(async () => {
    if (auth) await auth.authStateReady();
    return auth?.currentUser?.getIdToken() ?? null;
});

interface AuthContextType {
    user: User | null;
    role: UserRole;
    loading: boolean;
    refreshRole: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    role: 'user',
    loading: true,
    refreshRole: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);
    const [role, setRole] = useState<UserRole>('user');
    const roleRequest = useRef(0);
    const establishedRole = useRef<UserRole>('user');
    const consecutiveRoleFailures = useRef(0);
    const refreshRole = useCallback(async () => {
        const current = auth?.currentUser;
        const requestId = ++roleRequest.current;
        let resolved: UserRole = 'user';
        let preserveExistingAdmin = false;
        if (current) {
            try {
                const response = await fetch('/api/user/admin-role', { headers: { Authorization: `Bearer ${await current.getIdToken()}` }, cache: 'no-store', signal: AbortSignal.timeout(10000) });
                if (response.ok) {
                    const data = await response.json();
                    resolved = data.role === 'admin' ? 'admin' : 'user';
                    consecutiveRoleFailures.current = 0;
                } else if (response.status === 401 || response.status === 403) {
                    consecutiveRoleFailures.current = 0;
                    resolved = 'user';
                } else if (establishedRole.current === 'admin' && ++consecutiveRoleFailures.current < 3) {
                    // Avoid evicting an active administrator on a single transient 5xx glitch.
                    preserveExistingAdmin = true;
                }
            } catch {
                // Fail closed on initial verification or repeated failures; tolerate brief transient network glitches.
                if (establishedRole.current === 'admin' && ++consecutiveRoleFailures.current < 3) {
                    preserveExistingAdmin = true;
                }
            }
        } else {
            consecutiveRoleFailures.current = 0;
        }
        if (roleRequest.current === requestId && auth?.currentUser?.uid === current?.uid) {
            if (!preserveExistingAdmin) {
                establishedRole.current = resolved;
                setRole(resolved);
            }
            setLoading(false);
        }
    }, []);
    const { showWarning } = useAutoLogout();
    
    // Track session activity for authenticated users
    useSessionActivity();

    useEffect(() => {
        const currentAuth = auth;
        if (!currentAuth) return;
        return onIdTokenChanged(currentAuth, async currentUser => {
            if (!currentUser) {
                setCachedIdToken(null);
                return;
            }
            const token = await currentUser.getIdToken();
            if (currentAuth.currentUser?.uid === currentUser.uid) setCachedIdToken(token);
        });
    }, []);

    useEffect(() => {
        if (!auth) {
            setLoading(false);
            return;
        }
        const unsubscribe = onAuthStateChanged(auth, async (user) => {
            establishedRole.current = 'user';
            consecutiveRoleFailures.current = 0;
            setUser(user);
            setRole('user');
            setLoading(true);
            void refreshRole();
            
            // Clean up session on logout
            if (!user && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('readOnly') !== '1') {
                const sessionId = localStorage.getItem('sessionId');
                const email = localStorage.getItem('userEmail');
                
                if (sessionId && email) {
                    try {
                        await fetch('/api/user/session', {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                            },
                            body: JSON.stringify({
                                email,
                                sessionId,
                                action: 'delete'
                            }),
                        });
                    } catch (error) {
                        console.error('Failed to delete session on logout:', error);
                    }
                    
                    localStorage.removeItem('sessionId');
                    localStorage.removeItem('userEmail');
                }
            }
        });

        return () => unsubscribe();
    }, [refreshRole]);

    useEffect(() => {
        if (!user) return;
        const check = () => { if (document.visibilityState === 'visible') void refreshRole(); };
        window.addEventListener('focus', check);
        document.addEventListener('visibilitychange', check);
        const timer = role === 'admin' ? window.setInterval(check, 30000) : undefined;
        return () => {
            window.removeEventListener('focus', check);
            document.removeEventListener('visibilitychange', check);
            window.clearInterval(timer);
        };
    }, [user, role, refreshRole]);

    return (
        <AuthContext.Provider value={{ user, role, loading, refreshRole }}>
            <ClientOperationsMonitor user={user} />
            <LearningLogoutHandler user={user} />
            {children}
            {/* Auto logout warning message */}
            {showWarning && user && (
                <div className="fixed top-4 right-4 bg-yellow-500 text-white px-6 py-3 rounded-lg shadow-lg z-50 flex items-center space-x-3 animate-pulse">
                    <div className="flex-shrink-0">
                        <svg
                            className="w-6 h-6"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                            />
                        </svg>
                    </div>
                    <div>
                        <p className="font-semibold">자동 로그아웃 경고</p>
                        <p className="text-sm">1분 후 자동으로 로그아웃됩니다. 활동을 계속하시려면 페이지를 클릭하세요.</p>
                    </div>
                </div>
            )}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
