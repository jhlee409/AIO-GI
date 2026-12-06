import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';
import { getPblF2Case, pblF2Cases } from '@/components/pbl/pbl-f2-cases';
import { preparePblLesson, type PblCase } from '@/components/pbl/pbl-case';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { pblCaseNumber } from '@/lib/pbl-f2-source';

type CaseVisibility = { active: boolean; title?: string; revision?: string; logTitle?: string };
export type PblCatalog = { generation: number; entries: Record<string, CaseVisibility> };
export type PblVersion = { stage: string; owner: string; lesson: PblCase };
type Publication = { number: string; revision: string; lesson: PblCase };
export type PblManagementAction = 'update' | 'remove' | 'register';
type PblChange = { action: 'remove'; numbers: string[] } |
    { action: 'register' | 'update'; releases: Publication[] };
type ImageMap = ReadonlyMap<string, Uint8Array>;

const catalogPath = (directory: string) => join(directory, 'catalog.json');
const versionPath = (number: string, revision: string) => 'PBL/published/' + number + '/' + revision;
const catalogCollection = 'pblF2Publication';
const revisionCollection = 'pblF2Revisions';
const empty: PblCatalog = { generation: 0, entries: {} };
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);
export const pblRevision = /^[a-f0-9-]{36}$/;
export const pblAsset = /^image-([1-9]|[12]\d|30)$/;
let writes: Promise<void> = Promise.resolve();

export class PblPublicationError extends Error {
    constructor(message: string, public status: number) { super(message); }
}

export function localPblDirectory(request?: NextRequest) {
    if (process.env.NODE_ENV !== 'development' || !process.env.PBL_F2_SOURCE_DIR) return undefined;
    if (request && (!loopback.has(request.nextUrl.hostname) || !loopback.has(request.headers.get('host')?.replace(/:\d+$/, '') ?? ''))) return undefined;
    return process.env.PBL_F2_STATE_DIR || join(tmpdir(), 'aio-gi-pbl-f2-dev');
}

async function readLocal<T>(path: string, fallback: T) {
    try { return JSON.parse(await readFile(path, 'utf8')) as T; }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
        throw error;
    }
}

export async function readPblCatalog(local?: string): Promise<PblCatalog> {
    if (local) return readLocal(catalogPath(local), empty);
    const snapshot = await getAdminDb().collection(catalogCollection).doc('current').get();
    return snapshot.exists ? snapshot.data() as PblCatalog : empty;
}

export function listPblCases(catalog: PblCatalog, manager: boolean) {
    const entries: Record<string, CaseVisibility> = Object.fromEntries(
        pblF2Cases.map(([number, lesson]) => [number, { title: lesson.title, active: true }]),
    );
    for (const [number, entry] of Object.entries(catalog.entries)) {
        entries[number] = { ...entries[number], ...entry };
    }
    return Object.entries(entries).sort(([left], [right]) => left.localeCompare(right))
        .filter(([, entry]) => manager || entry.active)
        .map(([number, entry]) => ({ number, title: entry.title ?? '', active: entry.active }));
}

export async function readPblVersion(number: string, revision: string, local?: string): Promise<PblVersion | null> {
    if (local) return readLocal(join(local, versionPath(number, revision), 'lesson.json'), null);
    const result = await getAdminDb().collection(revisionCollection).doc(number + '_' + revision).get();
    return result.exists ? result.data() as PblVersion : null;
}

export async function resolvePblCase(number: string, local?: string) {
    if (!pblCaseNumber.test(number)) return null;
    const base = getPblF2Case(number);
    const { entries } = await readPblCatalog(local);
    const entry = entries[number];
    if (entry?.active === false) return null;
    if (!entry?.revision) return base ? { lesson: preparePblLesson(base), revision: null } : null;
    const version = await readPblVersion(number, entry.revision, local);
    if (!version) throw new Error('Published PBL revision is missing');
    const lesson = preparePblLesson(version.lesson);
    return { lesson: { ...lesson, logTitle: base?.logTitle ?? entry.logTitle ?? lesson.title }, revision: entry.revision };
}

export function validatePblChange(catalog: PblCatalog, generation: number, action: PblManagementAction, numbers: string[]) {
    if (catalog.generation !== generation) {
        throw new PblPublicationError('증례 목록이 바뀌었습니다. 새로 불러온 뒤 다시 시도해 주세요.', 409);
    }
    for (const number of numbers) {
        const entry = catalog.entries[number];
        const registered = !!entry || !!getPblF2Case(number);
        if (action === 'register' && registered) {
            throw new PblPublicationError(number + '번은 이미 등록된 증례입니다. 갱신을 선택해 주세요.', 409);
        }
        if (action !== 'register' && !registered) {
            throw new PblPublicationError(number + '번은 아직 등록되지 않은 증례입니다.', 404);
        }
        if (action === 'remove' && entry?.active === false) {
            throw new PblPublicationError(number + '번은 이미 웹에서 삭제된 증례입니다.', 409);
        }
    }
}

export async function stagePblCase(
    number: string, lesson: PblCase, images: ImageMap, owner: string, local?: string,
): Promise<Publication> {
    const revision = randomUUID();
    const folder = versionPath(number, revision);
    const record: PblVersion = { stage: new Date().toISOString(), owner, lesson };
    if (local) {
        const dir = join(local, folder);
        await mkdir(dir, { recursive: true });
        for (const [id, bytes] of images) await writeFile(join(dir, id + '.png'), bytes, { flag: 'wx' });
        await writeFile(join(dir, 'lesson.json'), JSON.stringify(record), { flag: 'wx' });
    } else {
        const bucket = getAdminStorage().bucket();
        for (const [id, bytes] of images) {
            await bucket.file(folder + '/' + id + '.png').save(Buffer.from(bytes), {
                resumable: false, metadata: { contentType: 'image/png', cacheControl: 'private, max-age=300' },
                preconditionOpts: { ifGenerationMatch: 0 },
            });
        }
        await getAdminDb().collection(revisionCollection).doc(number + '_' + revision).create(record);
    }
    return { number, revision, lesson };
}

export async function publishPblChanges(expected: number, change: PblChange, local?: string) {
    const revise = (current: PblCatalog) => {
        const numbers = change.action === 'remove' ? change.numbers : change.releases.map(release => release.number);
        validatePblChange(current, expected, change.action, numbers);
        const entries = { ...current.entries };
        if (change.action === 'remove') {
            for (const number of numbers) entries[number] = { ...entries[number], active: false };
        } else {
            for (const { number, revision, lesson } of change.releases) {
                entries[number] = {
                    active: true, revision, title: lesson.title,
                    logTitle: getPblF2Case(number)?.logTitle ?? entries[number]?.logTitle ?? lesson.title,
                };
            }
        }
        return { generation: current.generation + 1, entries };
    };

    if (local) {
        const queued = writes.then(async () => {
            const target = catalogPath(local);
            const lock = target + '.lock';
            const temp = target + '.' + randomUUID() + '.tmp';
            await mkdir(dirname(target), { recursive: true });
            const handle = await open(lock, 'wx').catch(async error => {
                if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
                const time = await stat(lock).then(info => info.mtimeMs).catch(() => Date.now());
                if (Date.now() - time > 60000) {
                    await unlink(lock).catch(() => {});
                }
                throw new PblPublicationError('다른 갱신 작업이 끝난 뒤 증례 목록을 새로 불러와 주세요.', 409);
            });
            try {
                const state = revise(await readPblCatalog(local));
                await writeFile(temp, JSON.stringify(state), { flag: 'wx' });
                await rename(temp, target);
                return state;
            } finally {
                await handle.close();
                await unlink(temp).catch(() => {});
                await unlink(lock).catch(() => {});
            }
        });
        writes = queued.then(() => undefined, () => undefined);
        return queued;
    }
    const firestore = getAdminDb();
    const ref = firestore.collection(catalogCollection).doc('current');
    return firestore.runTransaction(async tx => {
        const snapshot = await tx.get(ref);
        const state = revise(snapshot.exists ? snapshot.data() as PblCatalog : empty);
        tx.set(ref, state);
        return state;
    });
}

export async function servePblPublishedImage(number: string, revision: string, id: string, local?: string) {
    const catalog = await readPblCatalog(local);
    const entry = catalog.entries[number];
    if (entry?.active !== true || entry.revision !== revision) return new Response(null, { status: 404 });
    const path = versionPath(number, revision) + '/' + id + '.png';
    if (local) {
        const content = await readFile(join(local, path));
        return new Response(new Uint8Array(content), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' } });
    }
    const [url] = await getAdminStorage().bucket().file(path).getSignedUrl({ action: 'read', expires: Date.now() + 15 * 60 * 1000 });
    return NextResponse.json({ url }, { headers: { 'Cache-Control': 'private, no-store' } });
}
