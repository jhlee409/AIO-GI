import type { Bucket } from '@google-cloud/storage';
import type { ApiUser } from './api-auth.ts';
import { displayEgdMonthCode, type EgdLevel } from './egd-completion.ts';
import { egdContext } from './egd-review-server.ts';
import { egdAccess, egdCourseDisplayMode, egdMonth } from './egd-review-policy.ts';
import { originalEgdName, publicationYear } from './egd-review-metadata.ts';
import { egdImageRevision, listPublishedEgdCatalogues } from './egd-completion-storage.ts';
import { galleryCaseFields, galleryCodeFields, type EgdGalleryCase } from './egd-diagnosis-gallery.ts';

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
            const mode = egdCourseDisplayMode(context.viewer, context.period, courseLevel, catalogue.level, month);
            const originalName = mode === 'current' ? displayEgdMonthCode(entry.stem)
                : originalEgdName(entry.file.metadata) ?? entry.stem + '.png';
            const fields = mode === 'current' ? galleryCodeFields(originalName) : galleryCaseFields(originalName);
            cases.push({ id: catalogue.level + ':' + entry.stem, code: entry.stem, level: catalogue.level, month, mode,
                originalName, imageRevision: egdImageRevision(entry.file), ...fields });
        }
    }
    return cases;
}
