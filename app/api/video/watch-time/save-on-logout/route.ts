/**
 * API Route: Save Video Watch Time on Logout
 * Converts all 'checking' sessions to 'final' sessions when user logs out
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { getErrorDetails } from '@/lib/error-handler';

export async function POST(request: NextRequest) {
    try {
        let email: string | null = null;
        let idToken: string | null = null;

        // JSON 또는 FormData 형식 모두 지원
        const contentType = request.headers.get('content-type') || '';
        
        if (contentType.includes('application/json')) {
            const body = await request.json();
            email = body.email;
            idToken = body.idToken;
        } else if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('multipart/form-data')) {
            const formData = await request.formData();
            email = formData.get('email') as string;
            idToken = formData.get('idToken') as string;
        } else {
            // 기본적으로 JSON으로 시도
            try {
                const body = await request.json();
                email = body.email;
                idToken = body.idToken;
            } catch {
                // JSON 파싱 실패 시 FormData로 시도
                const formData = await request.formData();
                email = formData.get('email') as string;
                idToken = formData.get('idToken') as string;
            }
        }

        if (!email) {
            return NextResponse.json(
                { error: 'Email is required' },
                { status: 400 }
            );
        }
        const access = await requireUser(request, idToken);
        if (access instanceof NextResponse) return access;
        if (email.toLowerCase() !== access.email.toLowerCase()) {
            return NextResponse.json({ error: 'Watch time identity does not match the signed-in user' }, { status: 403 });
        }

        return await withTrainingCycleWrite(async () => {
        const adminDb = getAdminDb();
        const watchTimeRef = adminDb.collection('video_watch_times');

        // Find all 'checking' sessions for this user across case variants
        const emailCandidates = [...new Set([email.trim(), access.email, access.email.toLowerCase()].filter(Boolean))];
        const docMap = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
        for (const candidate of emailCandidates) {
            const snap = await watchTimeRef
                .where('email', '==', candidate)
                .where('sessionType', '==', 'checking')
                .get();
            for (const doc of snap.docs) {
                docMap.set(doc.id, doc);
            }
        }

        const checkingDocs = Array.from(docMap.values());
        if (checkingDocs.length === 0) {
            return NextResponse.json({
                success: true,
                message: 'No active sessions to save',
                savedCount: 0
            });
        }

        // Convert each 'checking' session to a deterministic 'final' document ID (prevents duplicate 'final' rows
        // when visibilitychange/beforeunload/pagehide fire concurrently) and chunk commits <= 400 writes/batch.
        const MAX_DOCS_PER_BATCH = 200; // <= 400 ops (set + delete) < Firestore 500 write limit
        let savedCount = 0;

        for (let i = 0; i < checkingDocs.length; i += MAX_DOCS_PER_BATCH) {
            const slice = checkingDocs.slice(i, i + MAX_DOCS_PER_BATCH);
            const batch = adminDb.batch();

            for (const doc of slice) {
                const data = doc.data();
                if (data.evidenceVersion === 1) {
                    batch.update(doc.ref, { sessionType: 'final', lastUpdated: new Date() });
                    savedCount++;
                    continue;
                }
                const watchedTime = Number(data.watchedTime) || 0;
                const duration = Number(data.duration) || 0;

                if (watchedTime > 0 && duration > 0) {
                    const deterministicFinalRef = watchTimeRef.doc(`final_${doc.id}`);
                    batch.set(deterministicFinalRef, {
                        ...(data.evidenceVersion !== undefined ? { evidenceVersion: data.evidenceVersion } : {}),
                        ...(typeof data.uid === 'string' ? { uid: data.uid } : {}),
                        email: data.email,
                        position: data.position || '',
                        name: data.name || '',
                        hospital: data.hospital || '',
                        videoUrl: data.videoUrl || '',
                        ...(typeof data.videoPath === 'string' ? { videoPath: data.videoPath } : {}),
                        videoTitle: data.videoTitle || '',
                        category: data.category || '',
                        duration: duration,
                        watchedTime: watchedTime,
                        ...(typeof data.generation === 'number' ? { generation: data.generation } : {}),
                        ...(typeof data.firstAt === 'number' ? { firstAt: data.firstAt } : {}),
                        ...(Array.isArray(data.watchedSegments) ? { watchedSegments: data.watchedSegments } : {}),
                        ...(typeof data.lastPosition === 'number' ? { lastPosition: data.lastPosition } : {}),
                        trackingMethod: data.trackingMethod || 'current-time-v1',
                        attemptId: data.attemptId || '',
                        lastUpdated: new Date(),
                        logCreated: data.logCreated || false,
                        sessionType: 'final'
                    });
                    batch.delete(doc.ref);
                    savedCount++;
                } else {
                    batch.delete(doc.ref);
                }
            }

            await batch.commit();
        }

        return NextResponse.json({
            success: true,
            message: `Saved ${savedCount} video watch sessions`,
            savedCount
        });
        });
    } catch (error) {
        console.error('Error saving watch time on logout:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to save watch time on logout' },
            { status: 500 }
        );
    }
}

