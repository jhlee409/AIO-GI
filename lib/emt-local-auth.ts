import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { win32 } from 'node:path';

// Local developer credentials must never be sent to another configured host.
const analysisAudience = 'https://emt-video-analysis-481900880726.asia-northeast3.run.app';
let cached: { token: string; expiresAt: number } | undefined;
let pending: Promise<string> | undefined;

/** Windows editors can retain an older PATH for the whole lifetime of a dev server. */
export function googleCloudCliEnvironment(base: NodeJS.ProcessEnv, platform = process.platform): NodeJS.ProcessEnv {
    if (platform !== 'win32') return base;
    const home = base.USERPROFILE || homedir();
    const localAppData = base.LOCALAPPDATA || win32.join(home, 'AppData', 'Local');
    const candidates = [
        base.EMT_GCLOUD_BIN_DIR,
        win32.join(localAppData, 'Google', 'Cloud SDK', 'google-cloud-sdk', 'bin'),
        win32.join(base.ProgramFiles || 'C:\\Program Files', 'Google', 'Cloud SDK', 'google-cloud-sdk', 'bin'),
        win32.join(base['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Cloud SDK', 'google-cloud-sdk', 'bin'),
        win32.join(home, 'google-cloud-sdk', 'bin'),
    ];
    const installed = candidates.filter((dir): dir is string => Boolean(dir && win32.isAbsolute(dir) &&
        existsSync(win32.join(dir, 'gcloud.cmd'))));
    const inheritedPath = Object.entries(base).find(([key]) => key.toLowerCase() === 'path')?.[1] || '';
    const env = { ...base };
    // On Windows Node may select the first of two differently cased PATH keys.
    for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key];
    env.PATH = [...new Set(installed), inheritedPath].filter(Boolean).join(';');
    return env;
}

function readGoogleIdentityToken(): Promise<string> {
    const windows = process.platform === 'win32';
    const application = windows ? (process.env.ComSpec || 'cmd.exe') : 'gcloud';
    const args = windows
        ? ['/d', '/s', '/c', 'gcloud.cmd auth print-identity-token --quiet']
        : ['auth', 'print-identity-token', '--quiet'];
    const env = googleCloudCliEnvironment(process.env);

    return new Promise((resolve, reject) => {
        execFile(application, args, { env, encoding: 'utf8', windowsHide: true, timeout: 40_000, maxBuffer: 64 * 1024 },
            (error, stdout, stderr) => {
                // Classify the problem without printing command output or credentials.
                if (error) {
                    const diagnostic = String(stderr || '');
                    let message: string;
                    if (error.code === 'ENOENT' || error.code === 9009 ||
                        /not recognized|command not found|내부 또는 외부 명령|찾을 수 없|인식되지/i.test(diagnostic)) {
                        message = 'Google Cloud CLI 실행 파일을 찾지 못했습니다. SDK 설치 경로 또는 EMT_GCLOUD_BIN_DIR 설정을 확인해주세요.';
                    } else if (error.killed || error.code === 'ETIMEDOUT') {
                        message = 'Google Cloud 인증 토큰 발급 시간이 초과되었습니다. 잠시 후 다시 시도해주세요.';
                    } else if (/no active account|re[a-]?uthenticat|invalid_grant|gcloud auth login|credentials.*expired/i.test(diagnostic)) {
                        message = 'Google Cloud CLI 로그인 세션이 만료되었거나 활성 계정이 없습니다. gcloud auth login을 실행해주세요.';
                    } else {
                        message = 'Google Cloud CLI 인증 명령을 실행하지 못했습니다. CLI 실행 환경을 확인해주세요.';
                    }
                    reject(new Error(message));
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
