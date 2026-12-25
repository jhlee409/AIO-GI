import { createHmac } from 'node:crypto';

interface VerifiedLogin {
    email?: string;
    auth_time?: number;
    firebase?: { sign_in_provider?: string };
}

interface Dependencies {
    verifyToken: (token: string) => Promise<VerifiedLogin>;
    isAdministrator: (email: string) => Promise<boolean>;
    readSecret: () => string | undefined;
    now?: () => number;
}

function response(body: object, status = 200) {
    return Response.json(body, { status, headers: { 'Cache-Control': 'no-store, max-age=0' } });
}

// The server receives only a random vault identifier. No patient data or private key is uploaded.
export async function patientVaultKey(request: Request, deps: Dependencies): Promise<Response> {
    const token = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return response({ error: 'Authentication required' }, 401);
    let login: VerifiedLogin;
    try {
        login = await deps.verifyToken(token);
    } catch {
        return response({ error: 'Authentication required' }, 401);
    }
    const now = (deps.now ?? (() => Math.floor(Date.now() / 1000)))();
    if (!login.email || login.firebase?.sign_in_provider !== 'password' || !Number.isSafeInteger(login.auth_time)
        || now - Number(login.auth_time) > 180 || Number(login.auth_time) > now + 10) {
        return response({ error: 'Fresh password authentication required' }, 401);
    }
    try {
        if (!await deps.isAdministrator(login.email)) return response({ error: 'Insufficient permissions' }, 403);
        const text = await request.text();
        if (text.length > 128) return response({ error: 'Invalid vault identifier' }, 400);
        let body: unknown;
        try { body = JSON.parse(text); } catch { return response({ error: 'Invalid vault identifier' }, 400); }
        if (!body || typeof body !== 'object' || Object.keys(body).length !== 1 || !('vaultId' in body)
            || typeof body.vaultId !== 'string' || !/^[a-f0-9]{32}$/.test(body.vaultId)) {
            return response({ error: 'Invalid vault identifier' }, 400);
        }
        const secret = deps.readSecret()?.trim();
        if (!secret || !/^[A-Za-z0-9+/]{43}=$/.test(secret)) return response({ error: 'Vault key unavailable' }, 503);
        const master = Buffer.from(secret, 'base64');
        if (master.length !== 32) return response({ error: 'Vault key unavailable' }, 503);
        const key = createHmac('sha256', master).update('REA EGD patient vault wrapping v2\0').update(body.vaultId).digest('base64');
        return response({ vaultId: body.vaultId, wrappingKey: key });
    } catch {
        return response({ error: 'Vault key unavailable' }, 503);
    }
}
