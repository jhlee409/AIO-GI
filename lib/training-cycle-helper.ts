import { exportCycleArchiveCsv, listCycleArchives, readCycleArchive, readArchiveAttachment } from './training-cycle-archive.ts';
import type { ArchiveKind } from './training-cycle-archive-types.ts';
import type { Auth } from 'firebase-admin/auth';
import { validateResetAccountPlan, purgeResetAccounts, type ResetAccountPlan } from './training-cycle-accounts.ts';
import { readVerifiedCycleSnapshot } from './training-cycle-backup.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Firestore } from 'firebase-admin/firestore';
import type { Bucket } from '@google-cloud/storage';
import path from 'node:path';
import { TRAINING_RESET_PRODUCTION_API_ORIGIN } from './training-cycle-config.ts';
import { claimResetWorker, hasResetWorker, requireOwnedReset, updateOwnedReset, type TrainingCycleState } from './training-cycle.ts';
import { deleteVerifiedCycleRecords, prepareCycleBackup, type CycleReport } from './training-cycle-backup.ts';

interface HelperOptions { auth?: Auth; db: Firestore; bucket: Bucket; appOrigin: string; apiOrigin?: string; destination: string; fetch?: typeof fetch;
    verifyRecovery?: (folder: string, manifestSha256: string, requireHistoricalInputs: boolean) => Promise<void> }
const wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));
const APPROVED_HOSTING_HOSTS = ['amcgi-bulletin.web.app', 'amcgi-bulletin.firebaseapp.com'];

function isLoopbackHttp(url: URL): boolean {
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
}

function isApprovedApiOrigin(url: URL, raw: string): boolean {
    if (url.origin !== raw) return false;
    if (isLoopbackHttp(url)) return true;
    return url.protocol === 'https:' && (APPROVED_HOSTING_HOSTS.includes(url.hostname) || url.origin === TRAINING_RESET_PRODUCTION_API_ORIGIN);
}

/** Loopback-only HTTP service. Each destructive run needs a fresh administrator ID token and explicit confirmation. */
export function createTrainingCycleHelper(options: HelperOptions) {
    const app = new URL(options.appOrigin);
    if (app.origin !== options.appOrigin || !((app.protocol === 'https:' && APPROVED_HOSTING_HOSTS.includes(app.hostname)) || isLoopbackHttp(app))) {
        throw new Error('Unapproved application origin');
    }
    const apiTargetRaw = options.apiOrigin ?? (isLoopbackHttp(app) ? app.origin : TRAINING_RESET_PRODUCTION_API_ORIGIN);
    const apiTarget = new URL(apiTargetRaw);
    if (!isApprovedApiOrigin(apiTarget, apiTargetRaw) || isLoopbackHttp(app) !== isLoopbackHttp(apiTarget)) {
        throw new Error('Unapproved API origin');
    }
    const destination = options.destination;
    if (!destination || !path.isAbsolute(destination) || path.parse(destination).root === path.resolve(destination)) throw new Error('PC별 백업 경로를 먼저 설정해 주세요.');
    const fetchRemote = options.fetch ?? fetch;
    let busy = false;
    let progress: { phase: string; message: string; backupPath?: string } = { phase: 'idle', message: '초기화 요청을 기다리고 있습니다.' };
    const api = async (token: string, body?: unknown) => {
        const response = await fetchRemote(apiTarget.origin + '/api/admin/training-cycle', {
            method: body ? 'POST' : 'GET', headers: { Authorization: token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
            ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(body ? 480000 : 30000), redirect: 'error',
        });
        const rawText = await response.text();
        let parsed: Record<string, unknown> = {};
        if (rawText) {
            try {
                parsed = JSON.parse(rawText) as Record<string, unknown>;
            } catch {
                if (!response.ok) {
                    const proxyHint = response.status === 504 ? ' (게이트웨이 60초 타임아웃 — --api-origin으로 Cloud Run SSR 직접 호출을 권장합니다.)' : '';
                    throw Object.assign(new Error(`관리자 서버 응답 오류 (HTTP ${response.status})${proxyHint}`), { status: response.status });
                }
                throw new Error('관리자 서버 응답을 해석할 수 없습니다.');
            }
        }
        if (!response.ok) throw Object.assign(new Error(String(parsed.error ?? '관리자 요청을 확인하지 못했습니다.')), { code: parsed.code, status: response.status });
        return parsed as { viewerUid?: string; state: TrainingCycleState & { resetId: string }; backupProtocolVersion?: number; report?: unknown; identities?: Parameters<typeof prepareCycleBackup>[5] };
    };
    const json = (response: ServerResponse, code: number, body: unknown) => {
        response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        response.end(JSON.stringify(body));
    };
    const run = async (token: string, label: string, initialStatus: Awaited<ReturnType<typeof api>>) => {
        let state = initialStatus.state;
        const ownerUid = String(initialStatus.viewerUid);
        let worker: Awaited<ReturnType<typeof claimResetWorker>> | undefined;
        try {
            if (state.phase === 'active') {
                state = (await api(token, { action: 'pause', label, confirmation: '교육주기 초기화' })).state;
            } else if (state.ownerUid !== ownerUid || state.phase === 'awaiting_roster') {
                throw new Error('다른 초기화 요청이 진행 중이거나 이미 완료되었습니다.');
            }
            worker = await claimResetWorker(options.db, state.resetId, ownerUid);
            const current = await requireOwnedReset(options.db, state.resetId, ownerUid, worker.id);
            let backup: { folder: string; manifestSha256: string };
            if (current.deletionStarted) {
                if (!current.backupPath || !current.backupSha256) throw new Error('최초 백업 정보가 없어 중단된 삭제를 재개할 수 없습니다.');
                if (path.dirname(path.resolve(current.backupPath)) !== path.resolve(destination)) throw new Error('이 PC의 지정 백업 폴더에서 최초 백업을 찾을 수 없습니다.');
                backup = { folder: current.backupPath, manifestSha256: current.backupSha256 };
                progress = { phase: 'deleting', message: '최초 백업과 남아 있는 기록을 대조하여 중단된 작업을 재개합니다.', backupPath: backup.folder };
            } else {
                progress = { phase: 'waiting', message: '새 학습 저장을 정지하고 진행 중인 저장·분석이 끝나기를 기다립니다.' };
                let prepared;
                const started = Date.now();
                while (!prepared) {
                    await requireOwnedReset(options.db, state.resetId, ownerUid, worker.id);
                    try { prepared = await api(token, { action: 'report', resetId: state.resetId }); }
                    catch (error) {
                        if ((error as { code?: string }).code !== 'ACTIVE_WRITERS' || Date.now() - started > 20 * 60 * 1000) throw error;
                        await wait(2000);
                    }
                }
                progress = { phase: 'backing_up', message: '전체 리포트와 원본 학습·수료 기록을 OneDrive 폴더에 저장하고 검증합니다.' };
                await updateOwnedReset(options.db, state.resetId, ownerUid, { phase: 'backing_up' }, worker.id);
                backup = await prepareCycleBackup(options.db, options.bucket, destination,
                    { cycleId: state.cycleId, resetId: state.resetId, label: state.label }, prepared.report as CycleReport, prepared.identities);
            }
            if (options.verifyRecovery) {
                progress = { phase: 'verifying', message: '백업 원본을 격리 환경에 복원하고 리포트를 다시 계산해 대조합니다.', backupPath: backup.folder };
                await options.verifyRecovery(backup.folder, backup.manifestSha256, !current.deletionStarted);
            }
            progress = { phase: 'deleting', message: '백업 검증 후 이수 기록·리포트를 삭제하고 남은 제출 영상은 백업 없이 삭제합니다. 강의·시범 영상은 보존합니다.', backupPath: backup.folder };
            const snapshot=await readVerifiedCycleSnapshot(backup.folder,backup.manifestSha256);
            const plan=(snapshot.identities as {resetAccounts?:ResetAccountPlan})?.resetAccounts;
            if(!current.deletionStarted&&(!plan||!options.auth))throw Error('최신 명단·계정 백업과 도우미가 필요합니다.');
            if(plan&&options.auth)await validateResetAccountPlan(options.db,options.auth,plan,()=>requireOwnedReset(options.db,state.resetId,ownerUid,worker!.id));
            const receipt = await deleteVerifiedCycleRecords(options.db, options.bucket, backup.folder, backup.manifestSha256, ownerUid, worker.id,
                plan ? async()=>{if(!options.auth)throw Error('인증 계정 연결이 필요합니다.');return purgeResetAccounts(options.db,options.auth,plan,()=>requireOwnedReset(options.db,state.resetId,ownerUid,worker!.id));} : undefined);
            progress = { phase: 'complete', message: `백업 검증 후 기록·평가서 ${receipt.deleted}건의 정리를 확인했습니다. 이번 실행의 제출 영상 삭제 ${receipt.videosDeleted}건${receipt.previouslyAbsentVideos?.length ? `, 재개 전 이미 없었던 영상 ${receipt.previouslyAbsentVideos.length}건` : ''}. 남은 제출 영상은 없고 강의·시범 영상은 보존했습니다. 제출 영상은 백업하지 않았습니다. 관리자 외 명단·계정 정리를 완료했습니다. 새 명단 등록이 성공한 기관부터 사전학습을 시작합니다.`, backupPath: backup.folder };
        } catch (error) {
            const message = error instanceof Error ? error.message : '초기화를 완료하지 못했습니다.';
            progress = { ...progress, phase: 'failed', message };
            if (state?.resetId && worker) {
                await updateOwnedReset(options.db, state.resetId, ownerUid, { phase: 'failed', message }, worker.id).catch(() => undefined);
            }
        } finally { await worker?.release(); busy = false; }
    };
    return createServer(async (request: IncomingMessage, response: ServerResponse) => {
        const origin = request.headers.origin;
        if (origin !== app.origin) { json(response, 403, { error: '허용되지 않은 요청 출처입니다.' }); return; }
        response.setHeader('Access-Control-Allow-Origin', app.origin);
        response.setHeader('Vary', 'Origin');
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        response.setHeader('Access-Control-Allow-Private-Network', 'true');
        if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
        if (request.url === '/health' && request.method === 'GET') {
            json(response, 200, { service: 'aio-gi-training-cycle', version: 2, backupProtocolVersion: 4, archiveCsvVersion: 1, archiveJoiningVersion:1, localSettingsVersion: 1, appOrigin: app.origin, apiOrigin: apiTarget.origin, destination, busy }); return;
        }
        const token = request.headers.authorization;
        if (!token || !/^Bearer\s+\S+$/i.test(token)) { json(response, 401, { error: '관리자 로그인이 필요합니다.' }); return; }
        try {
            const remote = await api(token);
            if (typeof remote.viewerUid !== 'string' || !remote.state || typeof remote.state.phase !== 'string') throw new Error('Invalid administrator status response'); // The deployed API is the authoritative administrator check.
            if (request.url === '/status' && request.method === 'GET') { json(response, 200, { busy: busy || hasResetWorker(remote.state), progress, state: remote.state }); return; }
            const url=new URL(request.url||'/', 'http://127.0.0.1');
            if(request.method==='GET'&&url.pathname==='/archives') {json(response,200,{archives:await listCycleArchives(destination)});return;}
            if(request.method==='GET'&&url.pathname==='/archive') {
                json(response,200,await readCycleArchive(destination,url.searchParams.get('archive')||'',url.searchParams.get('type') as ArchiveKind,
                    Number(url.searchParams.get('page')||0),url.searchParams.get('institution')||'',(url.searchParams.get('q')||'').slice(0,200)));return;
            }
            if(request.method==='GET'&&url.pathname==='/archive-export') {
                json(response,200,await exportCycleArchiveCsv(destination,url.searchParams.get('archive')||'',url.searchParams.get('type') as ArchiveKind,
                    (url.searchParams.get('institution')||'').slice(0,200),(url.searchParams.get('q')||'').slice(0,200),(url.searchParams.get('position')||'').slice(0,100),url.searchParams.get('year')||''));return;
            }
            if(request.method==='GET'&&url.pathname==='/archive-file') {
                const file=await readArchiveAttachment(destination,url.searchParams.get('archive')||'',url.searchParams.get('entry')||'');
                response.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment','Cache-Control':'no-store',
                    'X-Archive-Filename':encodeURIComponent(file.name),'Access-Control-Expose-Headers':'X-Archive-Filename'});response.end(file.body);return;
            }
            if (request.url !== '/reset' || request.method !== 'POST') { json(response, 404, { error: 'Not found' }); return; }
            if (busy) { json(response, 409, { error: '이미 초기화 작업이 진행 중입니다.' }); return; }
            const chunks: Buffer[] = []; let length = 0;
            for await (const chunk of request) {
                length += chunk.length;
                if (length > 8192) { json(response, 413, { error: '요청이 너무 큽니다.' }); return; }
                chunks.push(Buffer.from(chunk));
            }
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (body.confirmation !== '교육주기 초기화' || typeof body.label !== 'string' || !body.label.trim() || body.label.length > 60) {
                json(response, 400, { error: '교육주기 이름과 초기화 확인 문구를 입력해 주세요.' }); return;
            }
            if (remote.state.phase === 'awaiting_roster') { json(response, 409, { error: '이미 초기화가 완료됐습니다. 명단을 교체한 뒤 학습을 시작해 주세요.' }); return; }
            if (options.verifyRecovery && !remote.state.deletionStarted && remote.backupProtocolVersion !== 4) {
                json(response, 409, { error: '최신 백업 복구 기능이 웹 서버에 반영된 후 초기화할 수 있습니다. 현재 교육주기는 그대로 유지됩니다.' }); return;
            }
            if (remote.state.phase !== 'active' && (remote.state.ownerUid !== remote.viewerUid || hasResetWorker(remote.state))) {
                json(response, 409, { error: '초기화 요청 소유자 또는 다른 백업 도우미의 실행 상태를 확인해 주세요.' }); return;
            }
            // Request bodies can arrive concurrently; claim the process slot only after all awaits.
            if (busy) { json(response, 409, { error: '이미 초기화 작업이 진행 중입니다.' }); return; }
            busy = true;
            progress = { phase: 'starting', message: '관리자 요청을 확인하고 학습 저장을 정지합니다.' };
            json(response, 202, { accepted: true });
            void run(token, body.label, remote);
        } catch (error) {
            const code = (error as { status?: number }).status;
            json(response, code === 401 || code === 403 ? code : 503, { error: code === 401 || code === 403 ? '관리자 인증을 확인해 주세요.' : (request.method === 'GET' ? '백업 조회 실패: ' + (error instanceof Error ? error.message : '백업 경로·동기화를 확인해 주세요.') : '관리자 서버나 백업 도우미에 연결하지 못했습니다. 기록 삭제를 시작하지 않았습니다.') });
        }
    });
}
