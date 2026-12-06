import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { findPblImage } from '@/lib/pbl-image-lookup';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;

    const imageName = request.nextUrl.searchParams.get('imageName');
    const folder = request.nextUrl.searchParams.get('folder') || 'PBL_F2_01';
    if (!/^PBL_F2_(?:0[1-9]|1[0-4])$/.test(folder) || !imageName || /[\\/\x00-\x1f]/.test(imageName) || imageName.includes('..')) {
        return NextResponse.json({ error: 'Invalid image name or folder' }, { status: 400 });
    }

    try {
        const bucket = getAdminStorage().bucket();
        const image = await findPblImage(imageName, async name => {
            const file = bucket.file('PBL/images/' + folder + '/' + name);
            try {
                const [exists] = await file.exists();
                return exists ? file : undefined;
            } catch (error) {
                console.warn('PBL image existence check failed:', error);
            }
        });

        if (!image) return NextResponse.json({ error: 'Image not found' }, { status: 404 });

        const [url] = await image.getSignedUrl({ action: 'read', expires: Date.now() + 3600 * 1000 });
        return NextResponse.json({ url }, { headers: { 'Cache-Control': 'private, max-age=300' } });
    } catch (error) {
        console.error('Error fetching PBL image URL:', error);
        return NextResponse.json({ error: 'Failed to fetch image URL' }, { status: 500 });
    }
}

