import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { getWatchTimeCompletionLogItem, hasMetVideoWatchThreshold, ELAPSED_PLAYBACK_TRACKING_METHOD } from '@/lib/report-watch-time';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { getVerifiedUserProfile } from '@/lib/verified-user-profile';
import { isAdminEmail } from '@/lib/auth-server';
import { acceptedWatchSeconds, courseWatchIdentity, isGeneralWatchCategory, readTrustedVideoDuration, storageVideoObject, watchAttemptDocumentId } from '@/lib/verified-video-watch';

import { writeOwnedLearningLog } from '@/lib/owned-learning-log';

const safePart = (value: string) => value.replace(/[\\/\x00-\x1f]/g, '_').trim();
const line = (value: string) => value.replace(/[\r\n\x00-\x1f]/g, ' ').trim();

export async function POST(request: NextRequest) {
    const now = Date.now();
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    return withTrainingCycleWrite(async () => {
        try {
            const { email, videoUrl, videoTitle, category, duration, watchedTime, attemptId, action } = await request.json();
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
                const record = {
                    evidenceVersion: 1, uid: access.uid, email: access.email, position: profile.position,
                    name: profile.name, hospital: profile.hospital, videoUrl, videoPath: path,
                    videoTitle: identity.title, category, duration: verified.duration, watchedTime: elapsed,
                    generation: verified.generation, firstAt, lastUpdated: new Date(now),
                    trackingMethod: ELAPSED_PLAYBACK_TRACKING_METHOD, attemptId,
                    sessionType: action === 'update' ? 'final' : 'checking',
                    logCreated: previous?.logCreated === true,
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
            const thresholdReached = hasMetVideoWatchThreshold(data.watchedTime, data.duration);
            if (thresholdReached && !data.logCreated && !isGeneralWatchCategory(category)) {
                const item = identity.category === 'EGD variation' ? identity.title :
                    getWatchTimeCompletionLogItem(identity.title);
                const variation = category === 'EGD variation';
                const fileName = safePart(profile.position) + '-' + safePart(profile.name) + '-' + safePart(item || identity.title) + (item || variation ? '-Completed' : '');
                const content = [
                    'Position: ' + line(profile.position), 'Name: ' + line(profile.name), 'Hospital: ' + line(profile.hospital), 'Email: ' + line(access.email),
                    'Category: ' + line(category), 'Video Title: ' + line(identity.title), 'Evidence Type: video-watch',
                    'Duration: ' + data.duration + ' seconds', 'Watched Time: ' + data.watchedTime + ' seconds',
                    'Tracking Method: ' + ELAPSED_PLAYBACK_TRACKING_METHOD, 'Action: Video 80% Completed', 'Timestamp: ' + new Date(now).toISOString(),
                ].join('\n');
                await writeOwnedLearningLog(bucket, fileName, safePart(profile.position) + '-' + safePart(profile.name) + '-', access.email,
                    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(content)]));
                await ref.update({ logCreated: true });
            }
            return NextResponse.json({ success: true, watchedTime: data.watchedTime, duration: data.duration,
                percentage: data.watchedTime / data.duration * 100, thresholdReached });
        } catch (error) {
            console.error('Error tracking verified watch time:', error instanceof Error ? error.name : 'Unknown');
            return NextResponse.json({ error: '시청 기록을 저장하지 못했습니다. 다시 확인해주세요.' }, { status: 500 });
        }
    });
}
