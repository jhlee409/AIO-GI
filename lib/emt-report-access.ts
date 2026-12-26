import { createHash } from 'node:crypto';
import type { Bucket } from '@google-cloud/storage';
import { isInstitutionHospital } from './automatic-education.ts';

export const EMT_REPORT_PREFIX = 'Simulator_training/EMT/EMT_result/';
export const isEmtReportPath = (path: string) => path.startsWith(EMT_REPORT_PREFIX) &&
    /^[^/\x00-\x1f]+-EMT(?:-L)?_result\.txt$/i.test(path.slice(EMT_REPORT_PREFIX.length));
export const emtReportId = (path: string) => createHash('sha256').update(path).digest('hex');

export function emtReportLink(path: string) {
    if (!isEmtReportPath(path)) throw new Error('Invalid EMT report path');
    return 'https://amcgi-bulletin.web.app/emt-report?report=' + emtReportId(path);
}

export interface EmReportViewer { email: string; isAdmin: boolean; isInstructor: boolean; hospital: string }
export function extractEmtReportIdentity(text: string) {
    const field = (names: string) => new RegExp('^(?:' + names + '):[ \\t]*([^\\r\\n]+)', 'im').exec(text)?.[1]?.trim() ?? '';
    return { email: field('이메일|Email'), hospital: field('병원|Hospital'), name: field('이름|Name'), position: field('직위|Position') };
}
export function canReadEmtReport(viewer: EmReportViewer, identity: ReturnType<typeof extractEmtReportIdentity>) {
    return viewer.isAdmin || Boolean(identity.email && identity.email.toLowerCase() === viewer.email.toLowerCase()) ||
        Boolean(viewer.isInstructor && viewer.hospital && identity.hospital && isInstitutionHospital(viewer.hospital, identity.hospital));
}

/** Metadata-only listing and bounded plaintext read. No signed or public URLs are returned. */
export async function readEmtReports(bucket: Bucket, viewer: EmReportViewer, reportId?: string) {
    const [files] = await bucket.getFiles({ prefix: EMT_REPORT_PREFIX });
    const allowed = [];
    for (const file of files) {
        if (!isEmtReportPath(file.name) || (reportId && emtReportId(file.name) !== reportId)) continue;
        const [metadata] = await file.getMetadata();
        const size = Number(metadata.size);
        if (!Number.isSafeInteger(size) || size <= 0 || size > 256 * 1024 || !metadata.generation) continue;
        const pinned = bucket.file(file.name, { generation: Number(metadata.generation) });
        const [buffer] = await pinned.download();
        if (buffer.length !== size || buffer.length > 256 * 1024) continue;
        const identity = extractEmtReportIdentity(buffer.toString('utf8').replace(/^\uFEFF/, ''));
        if (!canReadEmtReport(viewer, identity)) continue;
        allowed.push({ id: emtReportId(file.name), fileName: file.name.slice(EMT_REPORT_PREFIX.length),
            name: identity.name, position: identity.position, hospital: identity.hospital,
            updated: metadata.updated ?? '', buffer });
    }
    return allowed;
}
