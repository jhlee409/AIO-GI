import { auth } from '@/lib/firebase-client';

let cachedIdToken: string | null = null;

export function setCachedIdToken(token: string | null) {
    cachedIdToken = token;
}

export function getCachedIdToken(): string | null {
    return cachedIdToken;
}

/** Attach the current Firebase ID token to requests handled by an Admin SDK route. */
export async function authenticatedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    // Explicit operator inspection mode: do not even send a write request.
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('readOnly') === '1') {
        const method = String(init.method ?? (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')).toUpperCase();
        const address = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.origin);
        const identityCheck = method === 'POST' && address.origin === window.location.origin && address.pathname === '/api/user/verify';
        if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !identityCheck) {
            return new Response(JSON.stringify({ error: '읽기 전용 권한 점검 중에는 기록을 저장하지 않습니다.' }), {
                status: 403, headers: { 'Content-Type': 'application/json' },
            });
        }
    }
    if (auth) await auth.authStateReady();
    const token = await auth?.currentUser?.getIdToken();
    if (token) setCachedIdToken(token);
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(input, { ...init, headers });
}
