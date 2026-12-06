import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, requireUser } from '@/lib/api-auth';
import { importLocalPblCase, importUploadedPblCase, localPblSourceFolders } from '@/lib/pbl-f2-import';
import { pblCaseNumber } from '@/lib/pbl-f2-source';
import {
    listPblCases, localPblDirectory, PblPublicationError, pblAsset, pblRevision,
    publishPblChanges, readPblCatalog, readPblVersion, resolvePblCase, servePblPublishedImage, stagePblCase,
    validatePblChange, type PblManagementAction,
} from '@/lib/pbl-f2-publication';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
const inputError = (message: string) => new PblPublicationError(message, 400);
const unavailable = () => json({ error: '이 증례는 현재 공개되어 있지 않습니다.' }, 404);
const localOwner = 'local-pbl-management';

function caseNumber(value: unknown) {
    if (typeof value !== 'string' || !pblCaseNumber.test(value)) throw inputError('증례 번호를 확인해 주세요.');
    return value;
}

function selectedCases(value: unknown) {
    if (!Array.isArray(value) || value.length < 1 || value.length > 99) throw inputError('증례를 한 개 이상 선택해 주세요.');
    const numbers = value.map(caseNumber);
    if (new Set(numbers).size !== numbers.length) throw inputError('같은 증례를 중복 선택했습니다.');
    return numbers;
}

function generationNumber(value: unknown) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw inputError('목록을 먼저 불러와 주세요.');
    return value;
}

function revisionKey(value: unknown) {
    if (typeof value !== 'string' || !pblRevision.test(value)) throw inputError('검증된 증례 번호와 파일을 확인해 주세요.');
    return value;
}

function responseError(error: unknown) {
    if (error instanceof PblPublicationError) return json({ error: error.message }, error.status);
    console.error('F2 PBL publication failed:', error);
    return json({ error: '증례를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 500);
}

export async function GET(request: NextRequest) {
    try {
        const local = localPblDirectory(request);
        const params = request.nextUrl.searchParams;
        const manager = params.get('manage') === '1';
        if (!local) {
            const access = manager ? await requireAdmin(request) : await requireUser(request);
            if (access instanceof NextResponse) return access;
        }
        const number = params.get('case');
        if (!number) {
            const catalog = await readPblCatalog(local);
            const source = local && manager && params.get('sources') === '1' ? process.env.PBL_F2_SOURCE_DIR : undefined;
            const candidates = source ? await localPblSourceFolders(source).catch(() => {
                throw inputError('원자료 폴더를 열 수 없습니다. 폴더 위치와 연결을 확인해 주세요.');
            }) : undefined;
            return json({ cases: listPblCases(catalog, manager), generation: catalog.generation, local: !!local, candidates });
        }
        caseNumber(number);
        const asset = params.get('image');
        if (asset) {
            if (!pblAsset.test(asset)) return unavailable();
            return await servePblPublishedImage(number, revisionKey(params.get('revision')), asset, local);
        }
        const result = await resolvePblCase(number, local);
        return result ? json({ ...result, local: !!local }) : unavailable();
    } catch (error) {
        return responseError(error);
    }
}

export async function POST(request: NextRequest) {
    try {
        if (request.headers.get('sec-fetch-site') === 'cross-site') return json({ error: '허용되지 않은 요청입니다.' }, 403);
        const local = localPblDirectory(request);
        const origin = request.headers.get('origin');
        if (local && origin && origin !== 'http://' + request.headers.get('host')) return json({ error: '허용되지 않은 요청입니다.' }, 403);
        const access = local ? { uid: localOwner } : await requireAdmin(request);
        if (access instanceof NextResponse) return access;

        if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
            const size = Number(request.headers.get('content-length'));
            if (size > 26 * 1024 * 1024) return json({ error: '증례 파일 용량을 확인해 주세요.' }, 413);
            const form = await request.formData();
            const number = caseNumber(form.get('case'));
            const action = form.get('action') ?? 'update';
            if (action !== 'update' && action !== 'register') throw inputError('증례 관리 작업을 선택해 주세요.');
            const current = await readPblCatalog(local);
            const requested = form.get('generation');
            const generation = requested === null ? current.generation : generationNumber(Number(requested));
            validatePblChange(current, generation, action, [number]);
            const imported = await importUploadedPblCase(number, form).catch(error => {
                throw inputError(number + '번 ' + (error as Error).message);
            });
            const staged = await stagePblCase(number, imported.lesson, imported.images, access.uid, local);
            return json({ number, revision: staged.revision });
        }

        const body = await request.json().catch(() => { throw inputError('요청 형식을 확인해 주세요.'); });
        const generation = generationNumber(body?.generation);
        const numbers = selectedCases(body.cases);
        const useLocal = body.action === 'updateLocal' || body.action === 'registerLocal';
        const setting = body.action;
        if (!['remove', 'updateLocal', 'registerLocal', 'publish', 'register'].includes(setting)) {
            throw inputError('증례 관리 작업을 선택해 주세요.');
        }
        const action: PblManagementAction = setting === 'remove' ? 'remove'
            : setting === 'register' || setting === 'registerLocal' ? 'register' : 'update';
        if (action === 'register' && numbers.length !== 1) throw inputError('등록할 새 증례 한 개를 선택해 주세요.');
        const current = await readPblCatalog(local);
        validatePblChange(current, generation, action, numbers);
        if (action === 'remove') {
            const result = await publishPblChanges(generation, { action, numbers }, local);
            return json({ cases: listPblCases(result, true), generation: result.generation, local: !!local });
        }
        if (useLocal && local && process.env.PBL_F2_SOURCE_DIR) {
            const releases = [];
            for (const number of numbers) {
                const imported = await importLocalPblCase(number, process.env.PBL_F2_SOURCE_DIR).catch(error => {
                    const detail = (error as NodeJS.ErrnoException).code
                        ? '원자료를 읽을 수 없습니다. 폴더와 파일이 열려 있는지 확인해 주세요.'
                        : (error as Error).message;
                    throw inputError(number + '번 ' + detail);
                });
                releases.push(await stagePblCase(number, imported.lesson, imported.images, access.uid, local));
            }
            const result = await publishPblChanges(generation, { action, releases }, local);
            return json({ cases: listPblCases(result, true), generation: result.generation, local: true });
        }
        if (!useLocal) {
            if (!body.revisions || typeof body.revisions !== 'object' || Object.keys(body.revisions).length !== numbers.length) {
                throw inputError('선택한 증례의 자료를 모두 먼저 검증해 주세요.');
            }
            const releases = await Promise.all(numbers.map(async number => {
                const revision = revisionKey(body.revisions[number]);
                const stored = await readPblVersion(number, revision, local);
                if (!stored || stored.owner !== access.uid || stored.lesson.id !== 'PBL_F2_' + number) {
                    throw inputError('현재 사용자가 검증한 자료만 게시할 수 있습니다.');
                }
                return { number, revision, lesson: stored.lesson };
            }));
            const result = await publishPblChanges(generation, { action, releases }, local);
            return json({ cases: listPblCases(result, true), generation: result.generation, local: !!local });
        }
        return json({ error: '이 환경에서는 로컬 원자료를 직접 읽을 수 없습니다. 브라우저에서 원자료 폴더를 선택해 주세요.' }, 400);
    } catch (error) {
        return responseError(error);
    }
}
