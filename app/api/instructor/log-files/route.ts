/**
 * API Route: Get Log Files from Firebase Storage
 * Gets list of log file names from log folder in Firebase Storage
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { getErrorDetails } from '@/lib/error-handler';

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const adminStorage = getAdminStorage();
        const bucket = adminStorage.bucket();
        const [files] = await bucket.getFiles({ prefix: 'log/' });

        const fileNames = files
            .map(file => {
                const fileName = file.name.split('/').pop() || file.name;
                return fileName;
            })
            .filter(fileName => fileName && fileName.length > 0);

        return NextResponse.json({ fileNames });
    } catch (error) {
        console.error('Error fetching log files:', error);
        return NextResponse.json(
            { error: getErrorDetails(error).message || 'Failed to fetch log files' },
            { status: 500 }
        );
    }
}

