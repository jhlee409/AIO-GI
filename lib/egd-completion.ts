export const EGD_LOG_PREFIX = 'log_EGD_Lesion_Dx/';
const PHOTO_SUFFIX = /__sha256_([a-f0-9]{64})$/;
export const EGD_IMAGE_SHA256 = /^[a-f0-9]{64}$/;
export type EgdLevel = 'F1' | 'F2';

export interface EgdCaseId {
    level: EgdLevel;
    period: string;
    key: string;
}

export function parseEgdCaseId(level: EgdLevel, imageName: string): EgdCaseId | null {
    if (imageName.length > 180 || /[\\/\x00-\x1f]/.test(imageName) || imageName.includes('..')) return null;
    const base = imageName.normalize('NFC').trim()
        .replace(/\.(png|jpe?g|webp|bmp|gif|avif|tiff?|docx|txt|log)$/i, '');
    const matched = /^(?:(F[12])[\s_-]+)?(\d{1,2})\s*월[\s_-]+(.+)$/i.exec(base);
    if (!matched || PHOTO_SUFFIX.test(base.toLowerCase()) || (matched[1] && matched[1].toUpperCase() !== level) || !Number(matched[2])) return null;
    const period = level + '_' + Number(matched[2]) + '월';
    return { level, period, key: period + '_' + matched[3].trim().toLowerCase() };
}

export function filterEgdCaseNames(cases: string[], query: string): string[] {
    const terms = query.normalize('NFC').toLowerCase().trim().split(/\s+/u).filter(Boolean);
    return terms.length ? cases.filter(name => {
        const key = name.normalize('NFC').toLowerCase();
        return terms.every(term => key.includes(term));
    }) : cases;
}

export function getEgdReportPeriod(category: string, title: string): string | null {
    const level = /egd\s+lesion\s+dx\s+(F[12])\b/i.exec(category)?.[1]?.toUpperCase() as EgdLevel | undefined;
    const month = /^(?:(F[12])[\s_-]+)?(\d{1,2})\s*월$/i.exec(title.trim());
    if (!level || !month || !Number(month[2]) || (month[1] && month[1].toUpperCase() !== level)) return null;
    return level + '_' + Number(month[2]) + '월';
}

export function getEgdCompletionPath(uid: string, lesion: EgdCaseId, imageSha256?: string): string {
    const base = EGD_LOG_PREFIX + 'account-' + encodeURIComponent(uid).replace(/_/g, '%5F') + '__' + lesion.key;
    return imageSha256 ? base + '__sha256_' + imageSha256 : base;
}

export function readEgdCompletionFile(path: string): { lesion: EgdCaseId; uid?: string; imageSha256?: string } | null {
    const name = path.split('/').pop() || '';
    const current = /^account-([^_]+)__([Ff][12])_(.+)$/.exec(name);
    if (current) {
        try {
            const uid = decodeURIComponent(current[1]);
            const imageSha256 = PHOTO_SUFFIX.exec(current[3])?.[1];
            const lesion = parseEgdCaseId(current[2].toUpperCase() as EgdLevel, current[3].replace(PHOTO_SUFFIX, ''));
            return uid && lesion ? { uid, lesion, imageSha256 } : null;
        } catch {
            return null;
        }
    }

    const legacy = /(?:^|-)(F[12])[\s_-]+(\d{1,2}\s*월[\s_-]+.+)$/i.exec(name);
    if (!legacy) return null;
    const lesion = parseEgdCaseId(legacy[1].toUpperCase() as EgdLevel, legacy[2]);
    return lesion ? { lesion } : null;
}
