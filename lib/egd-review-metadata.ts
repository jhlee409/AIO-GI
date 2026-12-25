import type { File } from '@google-cloud/storage';
import { egdCalendar } from './egd-review-policy.ts';

export function publicationYear(metadata: File['metadata']): number | null {
    const value = metadata?.metadata?.egd_academic_year;
    if (typeof value === 'string' && /^(20\d{2})$/.test(value)) return Number(value);
    // Legacy postings can be read in their original academic year until a verified republish adds metadata.
    const created = metadata?.timeCreated;
    if (typeof created !== 'string' || !Number.isFinite(Date.parse(created))) return null;
    return egdCalendar({ phase: 'active' }, new Date(created)).year;
}
export function originalEgdName(metadata: File['metadata']): string | null {
    const encoded = metadata?.metadata?.egd_original_name_b64;
    if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/=]{1,1024}$/.test(encoded)) return null;
    const name = Buffer.from(encoded, 'base64').toString('utf8').normalize('NFC');
    if (!name || name.length > 180 || /[\\/\x00-\x1f\uFFFD]/u.test(name) || name.includes('..') || !/\.png$/i.test(name)) return null;
    return name;
}

