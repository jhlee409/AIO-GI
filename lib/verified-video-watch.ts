import { createHash } from 'node:crypto';
import type { Bucket, File } from '@google-cloud/storage';
import { isCourseVideoPath } from './course-storage-access.ts';
import { GENERAL_VIDEO_REPORT_CATEGORY, HEMOSTASIS_CASE_VIDEO_TITLES, normalizeWatchTimeCategory, watchTimeTitlesMatch } from './report-watch-time.ts';
import { EGD_VARIATION_ITEMS } from './egd-variation.ts';
import { NVUGIB_OVERVIEW_LECTURES } from './nvugib-materials.ts';

const simulatorVideos: Record<string, { title: string; category: string }> = {
    'Simulator_training/Sim/simulation_center_orientation.mp4': { title: 'SIM Orientation', category: 'simulator basic course' },
    'Simulator_training/MT/MT_demo.mp4': { title: 'Memory Training Demo', category: 'simulator basic course' },
    'Simulator_training/SHT/SHT_orientation.mp4': { title: 'SHT Orientation', category: 'simulator basic course' },
    'Simulator_training/SHT/SHT_expert_demo.mp4': { title: 'SHT Expert Demo', category: 'simulator basic course' },
    'Simulator_training/EMT/EMT_orientation.mp4': { title: 'EMT Orientation', category: 'simulator basic course' },
    'Simulator_training/EMT/EMT_demo.mp4': { title: 'EMT Exemplary', category: 'simulator basic course' },
    'Simulator_training/EMT/EMT-L_demo.mp4': { title: 'EMT-L Exemplary', category: 'simulator basic course' },
    'Simulator_training/LHT/LHT_orientation.mp4': { title: 'LHT Orientation', category: 'simulator advanced course' },
    'Simulator_training/LHT/LHT_expert_demo.mp4': { title: 'LHT Expert Demo', category: 'simulator advanced course' },
    'Simulator_training/Hemoclip/hemoclip_orientation.mp4': { title: 'Hemoclip', category: 'simulator advanced course' },
    'Simulator_training/Injection/Injection_orientation.mp4': { title: 'Injection', category: 'simulator advanced course' },
    'Simulator_training/APC/APC_orientation.mp4': { title: 'APC', category: 'simulator advanced course' },
    'Simulator_training/NexPowder/Nexpowder 사용법과 cases.mp4': { title: 'NexPowder', category: 'simulator advanced course' },
    'Simulator_training/EVL/EVL_orientation.mp4': { title: 'EVL', category: 'simulator advanced course' },
    'Simulator_training/PEG/PEG_orientation.mp4': { title: 'PEG', category: 'advanced course for f1' },
    'Simulator_training/Stent/Stent_Eso_GEjunction_lecture.mp4': { title: 'Stent_Eso_GEjunction', category: 'simulator advanced course' },
};
const variationCodes = new Set(EGD_VARIATION_ITEMS.flatMap(item => item.codes));

export function storageVideoObject(url: string, bucket: string): string | null {
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return null;
        const path = decodeURIComponent(parsed.pathname);
        const prefix = parsed.hostname === 'storage.googleapis.com' ? '/' + bucket + '/'
            : parsed.hostname === bucket + '.storage.googleapis.com' ? '/'
            : parsed.hostname === 'firebasestorage.googleapis.com' ? '/v0/b/' + bucket + '/o/' : '';
        if (!prefix || !path.startsWith(prefix)) return null;
        const object = path.slice(prefix.length);
        if (!object || object.includes('\\') || object.split('/').some(part => !part || part === '.' || part === '..')) return null;
        return object;
    } catch { return null; }
}

export function courseWatchIdentity(path: string, title: string, category: string) {
    if (!isCourseVideoPath(path)) return null;
    const stem = path.split('/').pop()!.replace(/\.[^.]+$/, '');
    const normalized = normalizeWatchTimeCategory(category);
    let entry = simulatorVideos[path];
    if (!entry && path === 'Lectures/' + stem + '.mp4') {
        // The lecture list uses the actual file stem as its item key.
        if (/^(?:EMT(?:-L)?|MT|SHT|LHT|CPX_\d+|PBL_F2_\d+)$/.test(stem.toUpperCase())) return null;
        entry = { title: stem, category: /^EUS_(basic|SET|case)$/i.test(stem) ? 'advanced course for f2' : 'advanced course for f1' };
    }
    if (!entry && path === 'EGD_variation/' + stem + '.mp4' && variationCodes.has(stem))
        entry = { title: stem, category: 'egd variation' };
    if (!entry && path === 'EGD_Hemostasis_training/cases/' + stem + '.mp4' && HEMOSTASIS_CASE_VIDEO_TITLES.includes(stem))
        entry = { title: stem, category: 'advanced course for f1' };
    if (!entry && path === 'EGD_Hemostasis_training/lecture/' + stem + '.mp4') {
        const lecture = NVUGIB_OVERVIEW_LECTURES.find(item => item.id === stem);
        if (lecture) entry = { title: lecture.title, category: 'advanced course for f1' };
    }
    if (!entry || entry.category !== normalized || !watchTimeTitlesMatch(entry.title, title)) return null;
    return { title: entry.title, category };
}

export function watchAttemptDocumentId(uid: string, attemptId: string, path: string) {
    return 'verified_' + createHash('sha256').update(JSON.stringify([uid, attemptId, path])).digest('hex');
}

// Parse MP4/MOV movie headers via small, generation-pinned range reads. No
// download of the entire lecture and no browser-supplied duration as authority.
export type ReadRange = (start: number, length: number) => Promise<Buffer>;
async function atomAt(read: ReadRange, offset: number, end: number) {
    if (offset + 8 > end) return null;
    const data = await read(offset, Math.min(16, end - offset));
    if (data.length < 8) return null;
    const raw = data.readUInt32BE(0);
    const kind = data.toString('ascii', 4, 8);
    const header = raw === 1 ? 16 : 8;
    if (data.length < header) return null;
    const size = raw === 1 ? Number(data.readBigUInt64BE(8)) : raw === 0 ? end - offset : raw;
    if (!Number.isSafeInteger(size) || size < header || offset + size > end) return null;
    return { kind, offset: offset + header, end: offset + size };
}

export async function readMp4Duration(read: ReadRange, size: number): Promise<number | null> {
    if (!Number.isSafeInteger(size) || size < 16) return null;
    let position = 0;
    for (let i = 0; i < 64 && position < size; i++) {
        const atom = await atomAt(read, position, size);
        if (!atom) return null;
        if (atom.kind === 'moov') {
            let child = atom.offset;
            for (let j = 0; j < 64 && child < atom.end; j++) {
                const box = await atomAt(read, child, atom.end);
                if (!box) return null;
                if (box.kind === 'mvhd') {
                    const data = await read(box.offset, Math.min(40, box.end - box.offset));
                    const version = data[0];
                    if ((version === 0 && data.length < 20) || (version === 1 && data.length < 32) || (version !== 0 && version !== 1)) return null;
                    const scale = data.readUInt32BE(version === 1 ? 20 : 12);
                    const duration = version === 1 ? Number(data.readBigUInt64BE(24)) : data.readUInt32BE(16);
                    const seconds = duration / scale;
                    return Number.isFinite(seconds) && seconds > 0 && seconds <= 7 * 86400 ? seconds : null;
                }
                child = box.end;
            }
            return null;
        }
        position = atom.end;
    }
    return null;
}

const durationCache = new Map<string, number>();
export async function readTrustedVideoDuration(bucket: Bucket, path: string) {
    const [meta] = await bucket.file(path).getMetadata();
    const size = Number(meta.size);
    const generation = Number(meta.generation);
    if (!Number.isSafeInteger(size) || size <= 0 || !Number.isSafeInteger(generation) || generation <= 0) return null;
    const key = bucket.name + '/' + path + '#' + generation;
    const cached = durationCache.get(key);
    if (cached) return { duration: cached, generation };
    const file: File = bucket.file(path, { generation });
    const read: ReadRange = async (start, length) => (await file.download({ start, end: start + length - 1, validation: false }))[0];
    const duration = await readMp4Duration(read, size);
    if (!duration) return null;
    if (durationCache.size >= 128) durationCache.delete(durationCache.keys().next().value!);
    durationCache.set(key, duration);
    return { duration, generation };
}

export function acceptedWatchSeconds(duration: number, claimed: number, firstAt: number, now: number, previous = 0) {
    // The browser's elapsed-playback evidence must also fit the elapsed server clock.
    // A small initial allowance covers the first timeupdate and network transit.
    const available = Math.max(0, (now - firstAt) / 1000) + 2;
    return Math.min(duration, Math.max(previous, Math.min(claimed, available)));
}

export function isGeneralWatchCategory(category: string) { return category === GENERAL_VIDEO_REPORT_CATEGORY; }
