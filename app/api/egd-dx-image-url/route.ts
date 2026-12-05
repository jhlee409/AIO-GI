/**
 * API Route: Get EGD Dx Training Image URL from Firebase Storage
 * Gets the download URL for a specific image file
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAdminStorage } from '@/lib/firebase-admin';
import { EGD_IMAGE_EXTENSIONS } from '@/lib/egd-f1-pilot';

export async function GET(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    try {
        const imageName = request.nextUrl.searchParams.get('imageName');
        const version = request.nextUrl.searchParams.get('version') || 'F1'; // F1 or F2
        if ((version !== 'F1' && version !== 'F2') || !imageName || /[\\/\x00-\x1f]/.test(imageName) || imageName.includes('..')) {
            return NextResponse.json({ error: 'Invalid image name or version' }, { status: 400 });
        }
        
        if (!imageName) {
            return NextResponse.json(
                { error: 'Image name is required' },
                { status: 400 }
            );
        }

        console.log('Fetching EGD Dx image URL:', { imageName, version });

        let adminStorage;
        try {
            adminStorage = getAdminStorage();
        } catch (initError: any) {
            console.error('Failed to initialize Firebase Admin Storage:', initError);
            return NextResponse.json(
                { error: 'Failed to initialize storage service: ' + initError.message },
                { status: 500 }
            );
        }

        const bucket = adminStorage.bucket();
        
        // 일반적인 이미지 확장자들 시도
        const extensions = EGD_IMAGE_EXTENSIONS;
        const checkExtension = async (ext: string) => {
            const filePath = `EGD_Dx_training/${version}/images/${imageName}${ext}`;
            const file = bucket.file(filePath);
            try {
                const [exists] = await file.exists();
                if (exists) {
                    console.log('Found image file:', filePath);
                    return file;
                }
            } catch (checkError: any) {
                console.warn(`Error checking file existence for ${filePath}:`, checkError.message);
            }
            return null;
        };
        let foundFile = await checkExtension(extensions[0]);
        if (!foundFile) {
            const alternatives = await Promise.all(extensions.slice(1).map(checkExtension));
            foundFile = alternatives.find(file => file !== null) || null;
        }
        
        if (!foundFile) {
            console.error('Image not found for:', { imageName, version });
            return NextResponse.json(
                { error: 'Image not found' },
                { status: 404 }
            );
        }

        // Get signed URL (valid for 1 hour)
        // Signing failure must not make training images public.
        const generation = String(foundFile.metadata?.generation ?? '');
        const expires = Date.now() + 3600 * 1000;
        if (version === 'F1' && /^\d{1,30}$/.test(generation)) {
            try {
                const [url] = await foundFile.getSignedUrl({ action: 'read', version: 'v4', expires, queryParams: { generation } });
                const imageRevision = generation + ':' + foundFile.name.split('/').pop();
                return NextResponse.json({ url, imageRevision }, { headers: { 'Cache-Control': 'private, max-age=300' } });
            } catch (error) {
                console.warn('Could not sign the versioned F1 image URL:', error);
            }
        }

        const [url] = await foundFile.getSignedUrl({
            action: 'read',
            expires,
        });
        return NextResponse.json({ url }, { headers: { 'Cache-Control': 'private, max-age=300' } });
    } catch (error: any) {
        console.error('Error fetching EGD Dx image URL:', error);
        console.error('Error stack:', error.stack);
        return NextResponse.json(
            { error: error.message || 'Failed to fetch image URL' },
            { status: 500 }
        );
    }
}

