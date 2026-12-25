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

/** Pad the visible month without changing Storage names or historical completion keys. */
export function displayEgdMonthCode(name: string): string {
    return name.replace(/^(F[12][_ -]+)?([1-9])(?=\s*월(?:[_\s-]|$))/i,
        (_, fellow: string | undefined, month: string) => (fellow ?? '') + '0' + month);
}

/** The old and new month spellings identify one case; retain literal filenames for file access. */
export function alternateEgdMonthCode(name: string): string {
    return /^0[4-9]월[_\s-]/u.test(name) ? name.slice(1) : displayEgdMonthCode(name);
}

export function filterEgdCaseNames(cases: string[], query: string): string[] {
    const terms = query.normalize('NFC').toLowerCase().trim().split(/\s+/u).filter(Boolean);
    return terms.length ? cases.filter(name => {
        const key = name.normalize('NFC').toLowerCase();
        const display = displayEgdMonthCode(key);
        return terms.every(term => key.includes(term) || display.includes(term));
    }) : cases;
}

export function getEgdReportPeriod(category: string, title: string): string | null {
    const level = /egd\s+lesion\s+dx\s+(F[12])\b/i.exec(category)?.[1]?.toUpperCase() as EgdLevel | undefined;
    const month = /^(?:(F[12])[\s_-]+)?(\d{1,2})\s*월$/i.exec(title.trim());
    if (!level || !month || !Number(month[2]) || (month[1] && month[1].toUpperCase() !== level)) return null;
    return level + '_' + Number(month[2]) + '월';
}

export function getEgdCompletionPath(uid: string, lesion: EgdCaseId, imageSha256?: string, year?: number): string {
    if (year !== undefined && (!Number.isInteger(year) || year < 1970 || year > 9999)) throw new RangeError('Invalid EGD completion year');
    const base = EGD_LOG_PREFIX + 'account-' + encodeURIComponent(uid).replace(/_/g, '%5F') + '__' +
        (year === undefined ? '' : year + '__') + lesion.key;
    return imageSha256 ? base + '__sha256_' + imageSha256 : base;
}

export interface EgdCompletionFile {
    lesion: EgdCaseId;
    uid?: string;
    imageSha256?: string;
    year?: number;
}

export function readEgdCompletionFile(path: string): EgdCompletionFile | null {
    const name = path.split('/').pop() || '';
    const current = /^account-([^_]+)__(?:(\d{4})__)?([Ff][12])_(.+)$/.exec(name);
    if (current) {
        try {
            const uid = decodeURIComponent(current[1]);
            const year = current[2] === undefined ? undefined : Number(current[2]);
            if (year !== undefined && year < 1970) return null;
            const imageSha256 = PHOTO_SUFFIX.exec(current[4])?.[1];
            const lesion = parseEgdCaseId(current[3].toUpperCase() as EgdLevel, current[4].replace(PHOTO_SUFFIX, ''));
            return uid && lesion ? { uid, lesion, imageSha256, ...(year === undefined ? {} : { year }) } : null;
        } catch {
            return null;
        }
    }

    const legacy = /(?:^|-)(F[12])[\s_-]+(\d{1,2}\s*월[\s_-]+.+)$/i.exec(name);
    if (!legacy) return null;
    const lesion = parseEgdCaseId(legacy[1].toUpperCase() as EgdLevel, legacy[2]);
    return lesion ? { lesion } : null;
}
