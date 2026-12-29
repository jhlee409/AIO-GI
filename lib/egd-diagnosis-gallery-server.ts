import type { Bucket } from '@google-cloud/storage';
import type { ApiUser } from './api-auth.ts';
import type { EgdLevel } from './egd-completion.ts';
import { egdContext } from './egd-review-server.ts';
import { egdAccess, egdMonth } from './egd-review-policy.ts';
import { originalEgdName, publicationYear } from './egd-review-metadata.ts';
import { egdImageRevision, listPublishedEgdCatalogues } from './egd-completion-storage.ts';
import { galleryCaseFields, type EgdGalleryCase } from './egd-diagnosis-gallery.ts';

/** Read-only projection of existing permissions. Never changes roles or registers learning targets. */
export async function diagnosisGalleryCatalogue(user: ApiUser, bucket: Bucket, courseLevel: EgdLevel): Promise<EgdGalleryCase[] | null> {
    const context = await egdContext(user);
    if (!context || (context.viewer.level === 'F1' && courseLevel === 'F2')) return null;
    const levels: EgdLevel[] = courseLevel === 'F2' ? ['F2', 'F1'] : ['F1'];
    const catalogues = await listPublishedEgdCatalogues(bucket, levels);
    const cases: EgdGalleryCase[] = [];
    for (const catalogue of catalogues) {
        for (const entry of catalogue.cases) {
            const month = egdMonth(entry.stem);
            const year = publicationYear(entry.file.metadata);
            if (month === null || !egdAccess(context.viewer, context.period, catalogue.level, month, year)) continue;
            // The F1 course narrows senior reference access to the same own-course window.
            // The authenticated viewer and its privilege flag are never replaced or elevated.
            if (courseLevel === 'F1' && (year !== context.period.year || context.period.opening === 'waiting' || month > context.period.current)) continue;
            const originalName = originalEgdName(entry.file.metadata) ?? entry.stem + '.png';
            cases.push({ id: catalogue.level + ':' + entry.stem, code: entry.stem, level: catalogue.level, month,
                originalName, imageRevision: egdImageRevision(entry.file), ...galleryCaseFields(originalName) });
        }
    }
    return cases;
}
