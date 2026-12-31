import type { EgdLevel } from './egd-completion.ts';

export const GALLERY_ORGANS: Record<string, string> = { duo: '십이지장', eso: '식도', sto: '위', lxn: '후두', phx: '인두' };
export const GALLERY_SORTS = ['교육 순서', '난이도 오름차순', '난이도 내림차순'] as const;
export type GallerySort = typeof GALLERY_SORTS[number];
export interface EgdGalleryCase {
    id: string; code: string; level: EgdLevel; month: number; mode: 'current' | 'review';
    /** Display-safe filename: current cases contain the educational code only. */
    originalName: string;
    imageRevision: string; organ: string; diagnosis: string; detail: string; difficulty: string;
}
export interface GalleryFilters { organ: string; diagnosis: string; detail: string; query: string; sort: GallerySort }
export const emptyGalleryFilters = (): GalleryFilters => ({ organ: '', diagnosis: '', detail: '', query: '', sort: '교육 순서' });
const normal = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase('ko');
export const normalizeGalleryDetail = (value: string) => normal(value).replace(/^_+|_+$/gu, '').replaceAll(',', '-');

/** Same selected PNG naming contract as the manager's filename_schema.py. No patient data. */
export function galleryCaseFields(originalName: string): Pick<EgdGalleryCase, 'organ' | 'diagnosis' | 'detail' | 'difficulty'> {
    const found = /^([a-z]{3})_([^_]+)_([0-9]{2,4})(?:_([^_]+))?_(L[0-3])\.png$/iu.exec(originalName);
    if (!found || !GALLERY_ORGANS[found[1].toLowerCase()] || Number(found[3]) === 0)
        return { organ: '', diagnosis: '', detail: '', difficulty: '' };
    return { organ: found[1].toLowerCase(), diagnosis: found[2],
        detail: normal(found[4] ?? '') === 'nc' ? '' : found[4] ?? '', difficulty: found[5].toUpperCase() };
}

/** A current case may expose its coded organ, never original diagnosis, detail or difficulty. */
export function galleryCodeFields(code: string): Pick<EgdGalleryCase, 'organ' | 'diagnosis' | 'detail' | 'difficulty'> {
    const organ = /^\d{2}\s*월[_\s-]+([a-z]{3})(?:[_\s-]|$)/iu.exec(code)?.[1].toLowerCase() ?? '';
    return { organ: Object.hasOwn(GALLERY_ORGANS, organ) ? organ : '', diagnosis: '', detail: '', difficulty: '' };
}

export function galleryDetailMatches(actual: string, wanted: string): boolean {
    if (!wanted) return true;
    const value = normalizeGalleryDetail(actual);
    if (wanted === '__none__') return !value || value === 'nc';
    const selected = normalizeGalleryDetail(wanted);
    return value === selected || ('-' + value + '-').includes('-' + selected + '-');
}
const order = new Intl.Collator('ko', { numeric: true });
export function filterGalleryCases(cases: readonly EgdGalleryCase[], filters: GalleryFilters): EgdGalleryCase[] {
    const terms = normal(filters.query).split(/\s+/u).filter(Boolean);
    const result = cases.filter(entry => (!filters.organ || entry.organ === filters.organ)
        && (!filters.diagnosis || (entry.mode !== 'current' && entry.diagnosis === filters.diagnosis))
        && (!filters.detail || (entry.mode !== 'current' && galleryDetailMatches(entry.detail, filters.detail)))
        && terms.every(term => normal([entry.originalName, entry.code, entry.diagnosis.replaceAll('-', ' '), entry.detail.replaceAll('-', ' '),
            GALLERY_ORGANS[entry.organ] ?? '', entry.level, entry.difficulty, String(entry.month).padStart(2, '0') + '월'].join(' ')).includes(term)));
    return result.sort((left, right) => {
        if (filters.sort !== '교육 순서') {
            const rank = (entry: EgdGalleryCase) => /^L[0-3]$/.test(entry.difficulty) ? Number(entry.difficulty[1]) : 4;
            const a = rank(left), b = rank(right);
            const difference = a === 4 || b === 4 || filters.sort === '난이도 오름차순' ? a - b : b - a;
            if (difference) return difference;
        }
        return order.compare(left.level, right.level) || left.month - right.month || order.compare(left.code, right.code);
    });
}

export function galleryChoices(cases: readonly EgdGalleryCase[], filters: GalleryFilters) {
    const scoped = cases.filter(entry => entry.mode !== 'current' && (!filters.organ || entry.organ === filters.organ));
    const detailed = scoped.filter(entry => !filters.diagnosis || entry.diagnosis === filters.diagnosis);
    const unique = (values: string[]) => [...new Set(values.filter(Boolean))].sort(order.compare);
    return { diagnoses: unique(scoped.map(entry => entry.diagnosis)), details: unique(detailed.map(entry => entry.detail)),
        hasEmptyDetail: detailed.some(entry => !entry.detail) };
}
