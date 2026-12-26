import { execFile } from 'node:child_process';

// Local developer credentials must never be sent to another configured host.
const analysisAudience = 'https://emt-video-analysis-481900880726.asia-northeast3.run.app';
let cached: { token: string; expiresAt: number } | undefined;
let pending: Promise<string> | undefined;

function readGoogleIdentityToken(): Promise<string> {
    const windows = process.platform === 'win32';
    const application = windows ? (process.env.ComSpec || 'cmd.exe') : 'gcloud';
    const args = windows
        ? ['/d', '/s', '/c', 'gcloud.cmd auth print-identity-token --quiet']
        : ['auth', 'print-identity-token', '--quiet'];

    return new Promise((resolve, reject) => {
        execFile(application, args, { encoding: 'utf8', windowsHide: true, timeout: 25000, maxBuffer: 64 * 1024 },
            (error, stdout) => {
                // Never expose command output or credential material in logs/errors.
                if (error) {
                    reject(new Error('로컬 분석 서버 인증을 갱신하지 못했습니다. Google Cloud CLI에서 gcloud auth login을 실행한 뒤 다시 시도해주세요.'));
                    return;
                }
                const token = stdout.trim();
                if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
                    reject(new Error('Google Cloud CLI에서 유효한 분석 인증 토큰을 받지 못했습니다.'));
                    return;
                }
                resolve(token);
            });
    });
}

/** Use the authorized local gcloud login only for the fixed private EMT service. */
export async function getLocalAnalysisIdentityToken(audience: string): Promise<string> {
    if (audience !== analysisAudience) throw new Error('허용되지 않은 분석 서버 주소입니다.');
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
    if (!pending) {
        pending = readGoogleIdentityToken().then(token => {
            let expiration: number;
            try {
                const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
                expiration = Number(claims.exp) * 1000;
            } catch {
                throw new Error('Google Cloud 분석 인증 토큰의 만료 시간을 확인하지 못했습니다.');
            }
            if (!Number.isFinite(expiration) || expiration <= Date.now()) {
                throw new Error('Google Cloud 분석 인증 토큰이 만료되었습니다. gcloud auth login을 실행해주세요.');
            }
            cached = { token, expiresAt: expiration };
            return token;
        }).finally(() => { pending = undefined; });
    }
    return pending;
}
