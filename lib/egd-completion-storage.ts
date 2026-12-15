import type { Bucket, File } from '@google-cloud/storage';
import baseline from './egd-legacy-photo-hashes.ts';
import { type EgdLevel, parseEgdCaseId } from './egd-completion.ts';
import { EGD_IMAGE_EXTENSIONS } from './egd-f1-pilot.ts';
import { getEgdImageHash } from './egd-selected-image.ts';

const legacyPhotos: Readonly<Partial<Record<string, string>>> = baseline;

export function legacyEgdImageHash(key: string): string | undefined {
    return Object.hasOwn(legacyPhotos, key) ? legacyPhotos[key] : undefined;
}

export async function findEgdImage(bucket: Bucket, level: EgdLevel, imageName: string): Promise<File | null> {
    const prefix = `EGD_Dx_training/${level}/images/${imageName}`;
    const check = async (extension: string) => {
        const file = bucket.file(prefix + extension);
        return (await file.exists())[0] ? file : null;
    };
    const first = await check(EGD_IMAGE_EXTENSIONS[0]);
    if (first) return first;
    return (await Promise.all(EGD_IMAGE_EXTENSIONS.slice(1).map(check))).find(file => file !== null) ?? null;
}

export function egdImageRevision(file: File): string {
    const generation = String(file.metadata?.generation ?? '');
    if (!/^\d{1,30}$/.test(generation)) throw new Error('Missing EGD image generation');
    return generation + ':' + file.name.split('/').pop();
}

export async function readCurrentEgdImageHashes(bucket: Bucket, keys: ReadonlySet<string>): Promise<Map<string, string>> {
    const levels: EgdLevel[] = ['F1', 'F2'];
    const candidates = new Map<string, { file: File; priority: number; ambiguous: boolean }>();
    await Promise.all(levels.map(async level => {
        if (![...keys].some(key => key.startsWith(level + '_'))) return;
        const prefix = `EGD_Dx_training/${level}/images/`;
        const [files] = await bucket.getFiles({ prefix });
        for (const file of files) {
            const name = file.name.slice(prefix.length);
            if (name.includes('/')) continue;
            const priority = EGD_IMAGE_EXTENSIONS.findIndex(extension => name.endsWith(extension));
            if (priority < 0) continue;
            const lesion = parseEgdCaseId(level, name);
            if (!lesion || !keys.has(lesion.key)) continue;
            const previous = candidates.get(lesion.key);
            if (!previous || previous.priority > priority) {
                candidates.set(lesion.key, { file, priority, ambiguous: false });
            } else if (previous.priority === priority && previous.file.name !== file.name) {
                previous.ambiguous = true;
            }
        }
    }));
    const entries = [...candidates].filter(([, choice]) => !choice.ambiguous);
    const hashes = new Map<string, string>();
    for (let offset = 0; offset < entries.length; offset += 8) {
        await Promise.all(entries.slice(offset, offset + 8).map(async ([key, { file }]) => {
            const generation = egdImageRevision(file).split(':', 1)[0];
            hashes.set(key, await getEgdImageHash(bucket, file.name, generation));
        }));
    }
    return hashes;
}
