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
    return permission && { ...permission, deadline: egdMonthBounds(context.period.year, month).end };
}

export async function reviewCatalogue(user: ApiUser, bucket: Parameters<typeof listPublishedEgdCatalogues>[0], requestedLevel?: EgdLevel): Promise<EgdCatalogue | null> {
    const context = await egdContext(user);
    if (!context) return null;
    const { period, cycle } = context;
    let viewer = context.viewer;
    if (requestedLevel && requestedLevel !== viewer.level) {
        // Senior viewers can inspect the F1 course with its own current-cycle rules.
        // F1 learners cannot select the F2 course or gain F2 completion rights.
        if (requestedLevel !== 'F1') return null;
        viewer = { level: 'F1', privileged: true };
    }
    const ownAccess = egdAccess(viewer, period, viewer.level, period.current, period.year);
    const ownId = ownAccess ? egdGroupId(viewer.level, period.current) : '';
    const groups = new Map<string, EgdGroup>();
    // Before March 31 no own-cycle month is offered; F1 reference groups below remain accessible.
    if (ownAccess) {
        groups.set(ownId, { id:ownId, level:viewer.level, month:period.current, mode:'current', cases:[] });
        // Every elapsed month in the learner's current cycle is selectable, including an unpublished empty month.
        for (let month = 4; month < period.current; month++) {
            const id = egdGroupId(viewer.level, month);
            groups.set(id, { id, level:viewer.level, month, mode:'review', cases:[] });
        }
    }
    if (viewer.level === 'F2') {
        // F1 reference is an independent year-round library; unpublished months stay empty.
        for (let month = 4; month <= 14; month++) {
            const id = egdGroupId('F1', month);
            groups.set(id, { id, level:'F1', month, mode:'review', cases:[] });
        }
    }
    const levels: EgdLevel[] = viewer.level === 'F2' ? ['F2','F1'] : ['F1'];
    const catalogues = await listPublishedEgdCatalogues(bucket, levels);
    for (const { level, cases: published } of catalogues) {
        if (level === viewer.level && period.active && period.opening === 'in-session') {
            await monthlyEgdTargets(getAdminDb(), cycle, [{ level, cases: published }], { onlyCurrent: true });
        }
        for (const entry of published) {
            const month = egdMonth(entry.stem);
            if (month === null) continue;
            const permission = egdAccess(viewer, period, level, month, publicationYear(entry.file.metadata));
            if (!permission) continue;
            const id = egdGroupId(level, month);
            const group = groups.get(id) ?? { id, level, month, mode: permission.mode, cases:[] };
            group.cases.push({ code:entry.stem, originalName: permission.mode === 'review' ? originalEgdName(entry.file.metadata) : null });
            groups.set(id, group);
        }
    }
    return { courseLevel:viewer.level, defaultGroup:ownId, opening:period.opening, canComplete:ownAccess?.canComplete ?? false, groups:[...groups.values()].sort((left,right) =>
        Number(right.id === ownId) - Number(left.id === ownId) || Number(right.level === viewer.level) - Number(left.level === viewer.level) ||
        (left.level === viewer.level ? right.month-left.month : left.month-right.month)) };
}
