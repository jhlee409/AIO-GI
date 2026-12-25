import { createHash } from 'node:crypto';
import type { Bucket } from '@google-cloud/storage';
import JSZip from 'jszip';
import { egdStoragePath, f1ImageFileName, readPilotGeometry, type PilotGeometry } from './egd-f1-pilot.ts';

export const SELECTED_IMAGE_ANNOTATION_PART = 'customXml/selected-image-annotations.json';
export interface SelectedImageAnnotation extends PilotGeometry {
    schemaVersion: 1;
    imageSha256: string;
}

export function readSelectedImageAnnotation(value: unknown): SelectedImageAnnotation | null {
    if (!value || typeof value !== 'object') return null;
    const record = value as Partial<SelectedImageAnnotation>;
    const geometry = readPilotGeometry(value);
    if (!Array.isArray(record.shapes) || record.schemaVersion !== 1 || typeof record.imageSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(record.imageSha256) || !geometry) return null;
    return { schemaVersion: 1, imageSha256: record.imageSha256, ...geometry };
}

export async function extractSelectedImageAnnotation(docx: Buffer): Promise<{ annotation: SelectedImageAnnotation | null; warning?: string }> {
    const zip = await JSZip.loadAsync(docx);
    const part = zip.file(SELECTED_IMAGE_ANNOTATION_PART);
    if (!part) return { annotation: null };
    try {
        const text = await part.async('string');
        if (text.length > 300000) throw new Error('Annotation is too large');
        const annotation = readSelectedImageAnnotation(JSON.parse(text));
        if (!annotation) throw new Error('Invalid annotation');
        return { annotation };
    } catch {
        return { annotation: null, warning: '편집기 마커 형식을 확인하지 못해 마커를 불러오지 않았습니다.' };
    }
}

const hashes = new Map<string, Promise<string>>();
/** Bind the imported geometry to the exact image generation displayed by the client. */
export async function verifySelectedImageAnnotation(bucket: Bucket, version: 'F1' | 'F2', imageName: string,
    imageRevision: string | null, annotation: SelectedImageAnnotation): Promise<boolean> {
    const filename = f1ImageFileName(imageName, imageRevision);
    if (!filename || !imageRevision) return false;
    const generation = imageRevision.slice(0, imageRevision.indexOf(':'));
    const path = egdStoragePath(version, 'images', filename);
    if (!path) return false;
    return await getEgdImageHash(bucket, path, generation) === annotation.imageSha256;
}

/** Hash the exact immutable bytes once per Storage generation across all EGD readers. */
export async function getEgdImageHash(bucket: Bucket, path: string, generation: string): Promise<string> {
    const key = JSON.stringify([bucket.name, path, generation]);
    let pending = hashes.get(key);
    if (!pending) {
        pending = (async () => {
            const hash = createHash('sha256');
            for await (const chunk of bucket.file(path, { generation }).createReadStream()) hash.update(chunk);
            return hash.digest('hex');
        })();
        hashes.set(key, pending);
        if (hashes.size > 512) hashes.delete(hashes.keys().next().value!);
    }
    try { return await pending; }
    catch (error) {
        if (hashes.get(key) === pending) hashes.delete(key);
        throw error;
    }
}
