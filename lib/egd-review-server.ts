import type { File } from '@google-cloud/storage';
import { getAdminDb } from '@/lib/firebase-admin';
import { isAdminEmail } from '@/lib/auth-server';
import { readTrainingCycle } from './training-cycle.ts';
import { egdAccess, egdCalendar, egdGroupId, egdMonth, egdViewerFor, type EgdCatalogue, type EgdGroup } from './egd-review-policy.ts';
import { listPublishedEgdCatalogues } from './egd-completion-storage.ts';
import type { ApiUser } from '@/lib/api-auth';
import type { EgdLevel } from './egd-completion.ts';

import { publicationYear, originalEgdName } from './egd-review-metadata.ts';
import { monthlyEgdTargets, egdMonthBounds } from './egd-monthly-targets.ts';

const INACTIVE_STATUS_VALUES = new Set(['no', 'inactive', 'false', '0', '비활성', '아니오']);

function isInactiveEgdRosterRow(data: Record<string, unknown>): boolean {
    const raw = data['활성상태'] ?? data.active ?? data.Active ?? data.ACTIVE;
    return INACTIVE_STATUS_VALUES.has(String(raw ?? '').trim().toLowerCase());
}

function getRosterRowEmail(data: Record<string, unknown>): string {
    for (const field of ['이메일', 'email', 'Email', 'EMAIL']) {
        const email = String(data[field] ?? '').trim();
        if (email) return email;
    }
    return '';
}

function egdViewerFromRosterRow(data: Record<string, unknown>) {
    if (isInactiveEgdRosterRow(data)) return null;
    const position = String(data['직위'] || data['직책'] || data.position || '').trim();
    const isInstructor = String(data['교육자'] ?? data.instructor ?? '').trim().toLowerCase() === 'yes';
    return egdViewerFor(position, isInstructor);
}

export async function egdContext(user: ApiUser) {
    const db = getAdminDb();
    const [administrator, cycle] = await Promise.all([isAdminEmail(user.email), readTrainingCycle(db)]);
    if (administrator) return { viewer: egdViewerFor('', true)!, period: egdCalendar(cycle), cycle };
    if (user.profile) {
        const viewer = egdViewerFor(user.profile.position, user.profile.isInstructor === true);
        return viewer ? { viewer, period: egdCalendar(cycle), cycle } : null;
    }
    const trimmed = user.email.trim();
    const normalized = trimmed.toLowerCase();
    const emails = [...new Set([trimmed, normalized])];
    for (const collection of ['users', 'patients']) {
        const ref = db.collection(collection);
        for (const field of ['이메일', 'email', 'Email', 'EMAIL']) {
            for (const email of emails) {
                const snapshot = await ref.where(field, '==', email).limit(1).get();
                if (snapshot.empty) continue;
                const viewer = egdViewerFromRosterRow(snapshot.docs[0].data());
                return viewer ? { viewer, period: egdCalendar(cycle), cycle } : null;
            }
        }
        // Preserve mixed-case legacy Excel email spellings consistently with lookupRosterMembership.
        if (typeof ref.get === 'function') {
            const legacy = (await ref.get()).docs.filter(doc => getRosterRowEmail(doc.data()).toLowerCase() === normalized);
            if (legacy.length > 1) return null;
            if (legacy.length === 1) {
                const viewer = egdViewerFromRosterRow(legacy[0].data());
                return viewer ? { viewer, period: egdCalendar(cycle), cycle } : null;
            }
        }
    }
    return null;
}
export async function checkEgdFile(user: ApiUser, level: EgdLevel, code: string, file: File) {
    const month = egdMonth(code);
    if (month === null) return null;
    const [context, [metadata]] = await Promise.all([egdContext(user), file.getMetadata()]);
    if (!context) return null;
    const permission = egdAccess(context.viewer, context.period, level, month, publicationYear(metadata));
    return permission && { ...permission, deadline: egdMonthBounds(context.period.year, month).end, serverTime: context.period.now, refreshAt: context.period.refreshAt };
}

export async function reviewCatalogue(user: ApiUser, bucket: Parameters<typeof listPublishedEgdCatalogues>[0], requestedLevel?: EgdLevel, options: { readOnly?: boolean } = {}): Promise<EgdCatalogue | null> {
    const context = await egdContext(user);
    if (!context) return null;
    const { period, cycle } = context;
    const viewer = context.viewer;
    const courseLevel = requestedLevel ?? viewer.level;
    if (courseLevel === 'F2' && viewer.level === 'F1' && !viewer.privileged) return null;
    const ownAccess = egdAccess(viewer, period, courseLevel, period.current, period.year);
    // Staff enter the selected course at its calendar month while retaining all-month access.
    const defaultId = viewer.privileged || ownAccess?.mode === 'current' ? egdGroupId(courseLevel, period.current) : '';
    const groups = new Map<string, EgdGroup>();
    const levels: EgdLevel[] = courseLevel === 'F2' ? ['F2', 'F1'] : ['F1'];
    for (const level of levels) for (let month = 4; month <= 14; month++) {
        const permission = egdAccess(viewer, period, level, month, period.year);
        if (permission) {
            const id = egdGroupId(level, month);
            groups.set(id, { id, level, month, mode: permission.mode, cases: [] });
        }
    }
    const catalogues = await listPublishedEgdCatalogues(bucket, levels);
    for (const { level, cases: published } of catalogues) {
        if (!options.readOnly && level === viewer.level && ownAccess?.canComplete && !viewer.privileged) {
            await monthlyEgdTargets(getAdminDb(), cycle, [{ level, cases: published }], { onlyCurrent: true });
        }
        for (const entry of published) {
            const month = egdMonth(entry.stem);
            if (month === null) continue;
            const permission = egdAccess(viewer, period, level, month, publicationYear(entry.file.metadata));
            if (!permission) continue;
            const id = egdGroupId(level, month);
            const group = groups.get(id) ?? { id, level, month, mode: permission.mode, cases: [] };
            if (permission.mode === 'review') group.mode = 'review';
            group.cases.push({ code: entry.stem, originalName: permission.mode === 'review' ? originalEgdName(entry.file.metadata) : null });
            groups.set(id, group);
        }
    }
    const ordered = [...groups.values()].sort((left, right) =>
        Number(right.id === defaultId) - Number(left.id === defaultId) || Number(right.level === courseLevel) - Number(left.level === courseLevel) ||
        (left.level === courseLevel ? right.month - left.month : left.month - right.month));
    return { courseLevel, defaultGroup: defaultId || ordered[0]?.id || '', opening: period.opening,
        canComplete: !options.readOnly && (ownAccess?.canComplete ?? false), canBrowseAll: viewer.privileged,
        policyKey: [period.year, period.current, period.opening, period.active, cycle.cycleId, viewer.level, viewer.privileged].join(':'),
        serverTime: period.now, refreshAt: period.refreshAt, groups: ordered };
}
