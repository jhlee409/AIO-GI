/**
 * API Route: Delete Content
 * Deletes content from both Firestore and Firebase Storage
 * CRITICAL: Only accessible from server-side
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/api-auth';
import { getErrorDetails } from '@/lib/error-handler';

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const { id } = await request.json();

        if (typeof id !== 'string' || !id.trim() || id.includes('/') || id === '.' || id === '..') {
            return NextResponse.json(
                { error: 'Valid content ID is required' },
                { status: 400 }
            );
        }

        const adminDb = getAdminDb();
        const docRef = adminDb.collection('contents').doc(id);
        const snapshot = await docRef.get();
        if (!snapshot.exists) {
            return NextResponse.json(
                { error: 'Content not found' },
                { status: 404 }
            );
        }
        const storedPath = snapshot.data()?.storagePath;
        if (typeof storedPath !== 'string' || !storedPath.startsWith('contents/') ||
            storedPath.includes('..') || /[\\\x00-\x1f]/.test(storedPath)) {
            return NextResponse.json(
                { error: 'Content has an invalid storage path' },
                { status: 400 }
            );
        }

        // Delete authoritative Storage object first (ignore if already removed), then Firestore document.
        const adminStorage = getAdminStorage();
        const bucket = adminStorage.bucket();
        await bucket.file(storedPath).delete({ ignoreNotFound: true });
        await docRef.delete();

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Error deleting content:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to delete content' },
            { status: 500 }
        );
    }
}
