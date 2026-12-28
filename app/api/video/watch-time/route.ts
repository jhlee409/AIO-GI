import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import {
    clampWatchedSegmentsToBudget,
    ELAPSED_PLAYBACK_TRACKING_METHOD,
    getWatchTimeCompletionLogItem,
    hasMetVideoWatchThreshold,
    mergeWatchedSegments,
    normalizeWatchedSegments,
    resolveResumePosition,
    sumWatchedSegments,
    type WatchedSegment,
} from '@/lib/report-watch-time';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { getVerifiedUserProfile } from '@/lib/verified-user-profile';
import { isAdminEmail } from '@/lib/auth-server';
import { acceptedWatchSeconds, courseWatchIdentity, isGeneralWatchCategory, readTrustedVideoDuration, storageVideoObject, watchAttemptDocumentId } from '@/lib/verified-video-watch';

import { writeOwnedLearningLog } from '@/lib/owned-learning-log';

const safePart = (value: string) => value.replace(/[\\/\x00-\x1f]/g, '_').trim();
const line = (value: string) => value.replace(/[\r\n\x00-\x1f]/g, ' ').trim();

function timestampToMs(value: unknown): number {
    if (value instanceof Date) return value.getTime();
    if (typeof (value as { toDate?: () => Date } | null)?.toDate === 'function') {
        return (value as { toDate: () => Date }).toDate().getTime();
    }
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
}

async function readCrossSessionVideoState(
    db: ReturnType<typeof getAdminDb>,
    email: string,
    videoPath: string,
    videoTitle: string,
    category: string,
    trustedDuration?: number
): Promise<{
    mergedSegments: WatchedSegment[];
    uniqueWatchedTime: number;
    legacyMaxPercentage: number;
    duration: number;
    resumePosition: number;
    alreadyCompleted: boolean;
}> {
    const watchCol = db.collection('video_watch_times');
    if (typeof watchCol.where !== 'function') {
        return {
            mergedSegments: [],
            uniqueWatchedTime: 0,
            legacyMaxPercentage: 0,
            duration: trustedDuration ?? 0,
            resumePosition: 0,
            alreadyCompleted: false,
        };
    }

    const emailCandidates = [...new Set([email.trim(), email.trim().toLowerCase()].filter(Boolean))];
    const snapshots = await Promise.all(
        emailCandidates.map(candidate => watchCol.where('email', '==', candidate).get())
    );
    const seen = new Set<string>();
    const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    for (const snap of snapshots) {
        for (const doc of snap.docs) {
            if (seen.has(doc.id)) continue;
            seen.add(doc.id);
            docs.push(doc);
        }
    }

    let duration = trustedDuration && trustedDuration > 0 ? trustedDuration : 0;
    let mergedSegments: WatchedSegment[] = [];
    let legacyMaxPercentage = 0;
    let latestPosTime = -1;
    let latestPosition = 0;

    for (const doc of docs) {
        const data = doc.data();
        const sessionType = data.sessionType || 'final';
        const eligible = sessionType === 'final' ||
            (sessionType === 'checking' && data.trackingMethod === ELAPSED_PLAYBACK_TRACKING_METHOD);
        if (!eligible) continue;

        const matchesPath = typeof data.videoPath === 'string' && data.videoPath === videoPath;
        const matchesTitle = typeof data.videoTitle === 'string' &&
            data.videoTitle === videoTitle &&
            (!data.category || data.category === category);
        if (!matchesPath && !matchesTitle) continue;

        const docDuration = Number(data.duration) || 0;
        if (docDuration <= 0) continue;
        if (duration <= 0) duration = docDuration;
        const refDuration = duration > 0 ? duration : docDuration;

        const docWatched = Number(data.watchedTime) || 0;
        if (docWatched > 0) {
            const pct = Math.min(100, (docWatched * 100) / docDuration);
            if (pct > legacyMaxPercentage) legacyMaxPercentage = pct;
        }
        if (Array.isArray(data.watchedSegments) && data.watchedSegments.length > 0) {
            mergedSegments = mergeWatchedSegments(mergedSegments, data.watchedSegments, refDuration);
        }
        const pos = Number(data.lastPosition);
        const updatedMs = timestampToMs(data.lastUpdated);
        if (Number.isFinite(pos) && pos >= 0 && (docWatched > 0 || pos > 0) && updatedMs >= latestPosTime) {
            latestPosTime = updatedMs;
            latestPosition = pos;
        }
    }

    const uniqueWatchedTime = duration > 0 ? sumWatchedSegments(mergedSegments) : 0;
    const unionPercentage = duration > 0 ? Math.min(100, (uniqueWatchedTime * 100) / duration) : 0;
    const effectivePercentage = Math.max(legacyMaxPercentage, unionPercentage);
    return {
        mergedSegments,
        uniqueWatchedTime,
        legacyMaxPercentage,
        duration,
        resumePosition: resolveResumePosition(latestPosition, duration),
        alreadyCompleted: effectivePercentage >= 80,
    };
}

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;

    try {
        const { searchParams } = new URL(request.url);
        const videoUrl = searchParams.get('videoUrl') || '';
        const videoTitle = searchParams.get('videoTitle') || '';
        const category = searchParams.get('category') || '';
        if (!videoUrl || videoUrl.length > 4096 || !videoTitle || videoTitle.length > 300 || !category || category.length > 300) {
            return NextResponse.json({ error: '동영상 조회 정보를 확인해주세요.' }, { status: 400 });
        }

        const db = getAdminDb();
        const bucket = getAdminStorage().bucket();
        const path = storageVideoObject(videoUrl, bucket.name);
        if (!path) return NextResponse.json({ error: '등록된 교육 동영상 주소를 확인해주세요.' }, { status: 403 });
        let identity = courseWatchIdentity(path, videoTitle, category);
        if (!identity && isGeneralWatchCategory(category) && /^[A-Za-z0-9_-]{1,150}$/.test(videoTitle) && path.startsWith('contents/video/')) {
            const content = (await db.collection('contents').doc(videoTitle).get()).data();
            if (content?.type === 'video' && content.storagePath === path) identity = { title: videoTitle, category };
        }
        if (!identity) return NextResponse.json({ error: '동영상과 교육 모듈이 일치하지 않습니다.' }, { status: 403 });

        const state = await readCrossSessionVideoState(db, access.email, path, identity.title, category);
        const uniquePercentage = state.duration > 0
            ? Math.min(100, Math.max(state.legacyMaxPercentage, (state.uniqueWatchedTime * 100) / state.duration))
            : state.legacyMaxPercentage;

        return NextResponse.json({
            success: true,
            resumePosition: state.resumePosition,
            watchedSegments: state.mergedSegments,
            uniqueWatchedTime: state.uniqueWatchedTime,
            duration: state.duration,
            uniquePercentage,
            alreadyCompleted: state.alreadyCompleted,
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Error reading video resume progress:', error instanceof Error ? error.name : 'Unknown');
        return NextResponse.json({ error: '이전 시청 위치를 불러오지 못했습니다.' }, { status: 500 });
    }
}

export async function POST(request: NextRequest) {
    const now = Date.now();
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    return withTrainingCycleWrite(async () => {
        try {
            const { email, videoUrl, videoTitle, category, duration, watchedTime, attemptId, action, watchedSegments, lastPosition } = await request.json();
            if (typeof email !== 'string' || email.toLowerCase() !== access.email.toLowerCase())
                return NextResponse.json({ error: 'Watch time identity does not match the signed-in user' }, { status: 403 });
            if (typeof videoUrl !== 'string' || videoUrl.length > 4096 || typeof videoTitle !== 'string' || !videoTitle || videoTitle.length > 300 ||
                typeof category !== 'string' || !category || category.length > 300 || typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 ||
                typeof watchedTime !== 'number' || !Number.isFinite(watchedTime) || watchedTime < 0 ||
                typeof attemptId !== 'string' || !/^[A-Za-z0-9-]{8,128}$/.test(attemptId) || !['check','update'].includes(action))
                return NextResponse.json({ error: '시청 기록과 재생 정보를 확인해주세요.' }, { status: 400 });

            const profile = access.profile ?? await getVerifiedUserProfile(access.email);
            if (!profile?.position || !profile.name) {
                if (!await isAdminEmail(access.email)) return NextResponse.json({ error: 'User profile is incomplete or inactive' }, { status: 403 });
                // Administrators without an active training profile can review every lesson.
                return NextResponse.json({ success: true, watchedTime: 0, duration, percentage: 0, thresholdReached: false, reviewOnly: true });
            }

            const db = getAdminDb();
            const bucket = getAdminStorage().bucket();
            const path = storageVideoObject(videoUrl, bucket.name);
            if (!path) return NextResponse.json({ error: '등록된 교육 동영상 주소를 확인해주세요.' }, { status: 403 });
            let identity = courseWatchIdentity(path, videoTitle, category);
            if (!identity && isGeneralWatchCategory(category) && /^[A-Za-z0-9_-]{1,150}$/.test(videoTitle) && path.startsWith('contents/video/')) {
                const content = (await db.collection('contents').doc(videoTitle).get()).data();
                if (content?.type === 'video' && content.storagePath === path) identity = { title: videoTitle, category };
            }
            if (!identity) return NextResponse.json({ error: '동영상과 교육 모듈이 일치하지 않습니다.' }, { status: 403 });

            const hasSegmentPayload = Array.isArray(watchedSegments);
            const ref = db.collection('video_watch_times').doc(watchAttemptDocumentId(access.uid, attemptId, path));
            // Existing attempts need only the transaction read. On a first checkpoint,
            // obtain Storage duration outside the transaction and recheck before writing.
            const saveCheckpoint = (initialEvidence?: { duration: number; generation: number }) => db.runTransaction(async tx => {
                const previous = (await tx.get(ref)).data();
                const verified = previous?.evidenceVersion === 1
                    ? { duration: Number(previous.duration), generation: Number(previous.generation) }
                    : initialEvidence;
                if (!verified) return { status: 'needs-duration' as const };
                if (!Number.isFinite(verified.duration) || verified.duration <= 0)
                    return { status: 'invalid-duration' as const };
                const firstAt = previous?.evidenceVersion === 1 && Number.isFinite(previous.firstAt) ? Number(previous.firstAt) : now;
                const elapsed = acceptedWatchSeconds(verified.duration, watchedTime, firstAt, now, Number(previous?.watchedTime) || 0);
                const acceptedSegments = hasSegmentPayload
                    ? clampWatchedSegmentsToBudget(previous?.watchedSegments, watchedSegments, verified.duration, elapsed)
                    : normalizeWatchedSegments(previous?.watchedSegments, verified.duration);
                const sanitizedLastPosition = typeof lastPosition === 'number' && Number.isFinite(lastPosition)
                    ? Math.max(0, Math.min(verified.duration, Math.round(lastPosition * 10) / 10))
                    : (typeof previous?.lastPosition === 'number' && Number.isFinite(previous.lastPosition) ? previous.lastPosition : undefined);
                const record = {
                    evidenceVersion: 1, uid: access.uid, email: access.email, position: profile.position,
                    name: profile.name, hospital: profile.hospital, videoUrl, videoPath: path,
                    videoTitle: identity.title, category, duration: verified.duration, watchedTime: elapsed,
                    generation: verified.generation, firstAt, lastUpdated: new Date(now),
                    trackingMethod: ELAPSED_PLAYBACK_TRACKING_METHOD, attemptId,
                    sessionType: action === 'update' ? 'final' : 'checking',
                    logCreated: previous?.logCreated === true,
                    ...(acceptedSegments.length > 0 ? { watchedSegments: acceptedSegments } : {}),
                    ...(sanitizedLastPosition !== undefined ? { lastPosition: sanitizedLastPosition } : {}),
                };
                tx.set(ref, record);
                return { status: 'saved' as const, record };
            });
            let saved = await saveCheckpoint();
            if (saved.status === 'needs-duration') {
                const verified = await readTrustedVideoDuration(bucket, path);
                if (verified) saved = await saveCheckpoint(verified);
            }
            if (saved.status !== 'saved')
                return NextResponse.json({ error: '서버에서 동영상 재생 길이를 확인하지 못했습니다.' }, { status: 503 });
            const data = saved.record;
            let effectiveWatchedTime = data.watchedTime;
            let thresholdReached = hasMetVideoWatchThreshold(effectiveWatchedTime, data.duration);
            let mergedSegments: WatchedSegment[] = Array.isArray(data.watchedSegments) ? data.watchedSegments : [];

            // When segment coverage is tracked and a single session is below 80%, compute the
            // non-overlapping union across all prior sessions of this video (split watching).
            if (!thresholdReached && hasSegmentPayload && mergedSegments.length > 0) {
                const crossSession = await readCrossSessionVideoState(
                    db, access.email, path, identity.title, category, data.duration
                );
                mergedSegments = mergeWatchedSegments(crossSession.mergedSegments, mergedSegments, data.duration);
                const unionSeconds = sumWatchedSegments(mergedSegments);
                if (unionSeconds > effectiveWatchedTime) {
                    effectiveWatchedTime = unionSeconds;
                    thresholdReached = hasMetVideoWatchThreshold(effectiveWatchedTime, data.duration);
                }
            }

            if (thresholdReached && !data.logCreated && !isGeneralWatchCategory(category)) {
                const item = identity.category === 'EGD variation' ? identity.title :
                    getWatchTimeCompletionLogItem(identity.title);
                const variation = category === 'EGD variation';
                const fileName = safePart(profile.position) + '-' + safePart(profile.name) + '-' + safePart(item || identity.title) + (item || variation ? '-Completed' : '');
                const content = [
                    'Position: ' + line(profile.position), 'Name: ' + line(profile.name), 'Hospital: ' + line(profile.hospital), 'Email: ' + line(access.email),
                    'Category: ' + line(category), 'Video Title: ' + line(identity.title), 'Evidence Type: video-watch',
                    'Duration: ' + data.duration + ' seconds', 'Watched Time: ' + effectiveWatchedTime + ' seconds',
                    'Tracking Method: ' + ELAPSED_PLAYBACK_TRACKING_METHOD, 'Action: Video 80% Completed', 'Timestamp: ' + new Date(now).toISOString(),
                ].join('\n');
                await writeOwnedLearningLog(bucket, fileName, safePart(profile.position) + '-' + safePart(profile.name) + '-', access.email,
                    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(content)]));
                await ref.update({ logCreated: true });
            }
            return NextResponse.json({
                success: true,
                watchedTime: data.watchedTime,
                uniqueWatchedTime: effectiveWatchedTime,
                duration: data.duration,
                percentage: Math.min(100, (effectiveWatchedTime / data.duration) * 100),
                thresholdReached,
                ...(mergedSegments.length > 0 ? { watchedSegments: mergedSegments } : {}),
            });
        } catch (error) {
            console.error('Error tracking verified watch time:', error instanceof Error ? error.name : 'Unknown');
            return NextResponse.json({ error: '시청 기록을 저장하지 못했습니다. 다시 확인해주세요.' }, { status: 500 });
        }
    });
}
