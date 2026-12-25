import type { Bucket, File } from '@google-cloud/storage';
import baseline from './egd-legacy-photo-hashes.ts';
import { type EgdLevel, alternateEgdMonthCode, parseEgdCaseId } from './egd-completion.ts';
import { EGD_IMAGE_EXTENSIONS, EGD_STORAGE_ROOT, egdStoragePath } from './egd-f1-pilot.ts';
import { getEgdImageHash } from './egd-selected-image.ts';

const legacyPhotos: Readonly<Partial<Record<string, string>>> = baseline;

export function legacyEgdImageHash(key: string): string | undefined {
    return Object.hasOwn(legacyPhotos, key) ? legacyPhotos[key] : undefined;
}

export async function findEgdImage(bucket: Bucket, level: EgdLevel, imageName: string): Promise<File | null> {
    const candidates = [...new Set([imageName, alternateEgdMonthCode(imageName)])];
    for (const candidate of candidates) {
        const prefix = egdStoragePath(level, 'images', candidate);
        if (!prefix) continue;
        const check = async (extension: string) => {
            const file = bucket.file(prefix + extension);
            return (await file.exists())[0] ? file : null;
        };
        const first = await check(EGD_IMAGE_EXTENSIONS[0]);
        if (first) return first;
        const fallback = (await Promise.all(EGD_IMAGE_EXTENSIONS.slice(1).map(check))).find(file => file !== null);
        if (fallback) return fallback;
    }
    return null;
}

export function egdImageRevision(file: File): string {
    const generation = String(file.metadata?.generation ?? '');
    if (!/^\d{1,30}$/.test(generation)) throw new Error('Missing EGD image generation');
    return generation + ':' + file.name.split('/').pop();
}

const caseOrder = new Intl.Collator('ko', { numeric: true });

interface PublishedEgdCase {
    key: string;
    stem: string;
    file: File;
    priority: number;
    ambiguous: boolean;
}

function publishedCasesForLevel(published: readonly File[], level: EgdLevel): PublishedEgdCase[] {
    const images: File[] = [];
    const names = new Set<string>();
    for (const file of published) {
        const [root, , fellow, kind, filename, ...nested] = file.name.split('/');
        if (root !== EGD_STORAGE_ROOT || fellow !== level || nested.length || !filename
            || (kind !== 'images' && kind !== 'instructions')
            || egdStoragePath(level, kind, filename) !== file.name) continue;
        if (kind === 'images') images.push(file);
        else names.add(file.name);
    }
    const cases = new Map<string, PublishedEgdCase>();
    for (const file of images) {
        const name = file.name.split('/').pop()!;
        const priority = EGD_IMAGE_EXTENSIONS.findIndex(extension => name.endsWith(extension));
        if (priority < 0 || name.includes('/')) continue;
        const stem = name.slice(0, -EGD_IMAGE_EXTENSIONS[priority].length);
        const lesion = parseEgdCaseId(level, stem);
        if (!lesion || !names.has(egdStoragePath(level, 'instructions', stem + '_1.docx')!)
            || !names.has(egdStoragePath(level, 'instructions', stem + '_2.docx')!)) continue;
        const previous = cases.get(lesion.key);
        if (previous && previous.stem !== stem) {
            previous.ambiguous = true;
        } else if (!previous || priority < previous.priority) {
            cases.set(lesion.key, { key: lesion.key, stem, file, priority, ambiguous: previous?.ambiguous ?? false });
        }
    }
    return [...cases.values()].filter(entry => !entry.ambiguous)
        .sort((left, right) => caseOrder.compare(left.key, right.key));
}

/** One consistent Storage listing for all requested year groups in a request. */
export async function listPublishedEgdCatalogues(bucket: Bucket, levels: Iterable<EgdLevel>) {
    const requested = [...new Set(levels)];
    if (!requested.length) return [];
    const [published] = await bucket.getFiles({ prefix: EGD_STORAGE_ROOT + '/' });
    return requested.map(level => ({ level, cases: publishedCasesForLevel(published, level) }));
}

export async function listPublishedEgdCases(bucket: Bucket, level: EgdLevel): Promise<PublishedEgdCase[]> {
    return (await listPublishedEgdCatalogues(bucket, [level]))[0].cases;
}

export async function readCurrentEgdImageHashes(bucket: Bucket, keys: ReadonlySet<string>): Promise<Map<string, string>> {
    const levels = new Set([...keys].map(key => key.startsWith('F1_') ? 'F1' as const : 'F2' as const));
    const catalogues = await listPublishedEgdCatalogues(bucket, levels);
    const entries = catalogues.flatMap(catalogue => catalogue.cases).filter(entry => keys.has(entry.key));
    const hashes = new Map<string, string>();
    for (let offset = 0; offset < entries.length; offset += 8) {
        await Promise.all(entries.slice(offset, offset + 8).map(async ({ key, file }) => {
            const generation = egdImageRevision(file).split(':', 1)[0];
            hashes.set(key, await getEgdImageHash(bucket, file.name, generation));
        }));
    }
    return hashes;
}
