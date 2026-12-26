import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import type { LearningAttempt } from '@/lib/learning-session';
import { evaluateVideoAttempt } from '@/lib/learning-review-status';
import { legacyEgdImageHash } from '@/lib/egd-completion-storage';
import { EGD_LOG_PREFIX, getEgdCompletionPath, readEgdCompletionFile } from '@/lib/egd-completion';

type ReviewState = 'complete' | 'incomplete' | 'failed' | 'unknown';

export async function POST(request: NextRequest) {
    try {
        const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
        if (!token) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
        let identity: Awaited<ReturnType<ReturnType<typeof getAdminAuth>['verifyIdToken']>>;
        try {
            identity = await getAdminAuth().verifyIdToken(token, true);
        } catch {
            return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
        }
        const email = identity.email?.toLowerCase();
        if (!email) return NextResponse.json({ error: 'Email required' }, { status: 401 });

        const { attempts } = await request.json() as { attempts?: LearningAttempt[] };
        if (!Array.isArray(attempts) || attempts.length > 500) {
            return NextResponse.json({ error: 'Invalid learning attempts' }, { status: 400 });
        }
        const ownAttempts = attempts.filter(item =>
            item && typeof item.key === 'string' && typeof item.label === 'string' &&
            item.email?.toLowerCase() === email && (item.kind === 'log' || item.kind === 'video')
        );
        const videoRecords = ownAttempts.some(item => item.kind === 'video')
            ? await getAdminDb().collection('video_watch_times').where('email', '==', identity.email).get()
            : null;
        const bucket = ownAttempts.some(item => item.kind === 'log') ? getAdminStorage().bucket() : null;

        const results = await Promise.all(ownAttempts.map(async item => {
            let state: ReviewState = 'unknown';
            try {
                if (item.kind === 'video') {
                    state = evaluateVideoAttempt(item, videoRecords?.docs.map(doc => doc.data()) || []);
                } else if (/^(log\/|log_EGD_Lesion_Dx\/)[^/]+$/.test(item.key) && bucket) {
                    const egd = item.key.startsWith(EGD_LOG_PREFIX) ? readEgdCompletionFile(item.key) : null;
                    if (item.key.startsWith(EGD_LOG_PREFIX)) {
                        state = item.completedLocally ? 'failed' : 'incomplete';
                        if (egd?.uid === identity.uid && egd.imageSha256) {
                            const [completed] = await bucket.file(getEgdCompletionPath(identity.uid, egd.lesion, egd.imageSha256, egd.year)).exists();
                            const legacyMatchesPhoto = legacyEgdImageHash(egd.lesion.key) === egd.imageSha256;
                            if (completed || (legacyMatchesPhoto && (await bucket.file(getEgdCompletionPath(identity.uid, egd.lesion)).exists())[0])) {
                                state = 'complete';
                            }
                        }
                    } else {
                        const emtKey = /^(log\/[^/]+-EMT)(?:-L)?$/.exec(item.key);
                        const paths = emtKey ? [emtKey[1], emtKey[1] + '-L'] : [item.key];
                        state = item.completedLocally ? 'failed' : 'incomplete';
                        for (const path of paths) {
                            const file = bucket.file(path);
                            const [exists] = await file.exists();
                            if (!exists) continue;
                            const [content] = await file.download();
                            const text = content.toString('utf8').replace(/^\uFEFF/, '');
                            const storedEmail = /^Email:[ \t]*([^\r\n]+)/im.exec(text)?.[1]?.trim().toLowerCase();
                            const result = /^Result:[ \t]*([^\r\n]+)/im.exec(text)?.[1]?.trim().toLowerCase();
                            if (storedEmail === email && (!emtKey || !result || result === 'pass')) {
                                state = 'complete';
                                break;
                            }
                        }
                    }
                }
            } catch (error) {
                console.error('Could not verify learning record', item.kind, item.key, error);
            }
            return { kind: item.kind, key: item.key, label: item.label, state };
        }));
        return NextResponse.json({ results });
    } catch (error) {
        console.error('Learning logout review failed', error);
        return NextResponse.json({ error: 'Could not review learning records' }, { status: 500 });
    }
}
