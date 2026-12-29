/**
 * EGD Lesion Dx Image Detail Page
 * Displays a single image with a back button to return to the list
 */
'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { useParams, useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { getErrorDetails } from '@/lib/error-handler';

export default function EgdLesionDxImagePage() {
    const params = useParams();
    const router = useRouter();
    const category = params?.category as string;
    const imageName = params?.imageName as string;

    const [imageUrl, setImageUrl] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        let boundaryTimer: number | undefined;
        let sequence = 0;
        const loadImage = async () => {
            const request = ++sequence;
            if (!imageName) return;

            setLoading(true);
            setError(null);

            try {
                const decodedImageName = decodeURIComponent(imageName);
                const response = await authenticatedFetch(`/api/egd-dx-image-url?version=${category === 'advanced-f1' ? 'F1' : 'F2'}&imageName=${encodeURIComponent(decodedImageName)}`, { signal: controller.signal });

                if (!response.ok) {
                    const data = await response.json();
                    throw new Error(data.error || '이미지를 불러오는 중 오류가 발생했습니다.');
                }

                const data = await response.json();
                if (controller.signal.aborted || request !== sequence) return;
                setImageUrl(data.url);
                window.clearTimeout(boundaryTimer);
                if (typeof data.refreshAt === 'number' && typeof data.serverTime === 'number') {
                    boundaryTimer = window.setTimeout(() => { setImageUrl(null); void loadImage(); },
                        Math.max(0, Math.min(86_400_000, data.refreshAt - data.serverTime + 20)));
                }
            } catch (err) {
                if (controller.signal.aborted || request !== sequence) return;
                setImageUrl(null);
                setError(getErrorDetails(err).message || '이미지를 불러오는 중 오류가 발생했습니다.');
            } finally {
                if (!controller.signal.aborted && request === sequence) setLoading(false);
            }
        };

        const resume = () => { if (document.visibilityState === 'visible') void loadImage(); };
        void loadImage();
        const timer = window.setInterval(resume, 60_000);
        window.addEventListener('focus', resume); document.addEventListener('visibilitychange', resume);
        return () => {
            controller.abort(); window.clearTimeout(boundaryTimer); window.clearInterval(timer);
            window.removeEventListener('focus', resume); document.removeEventListener('visibilitychange', resume);
        };
    }, [imageName, category]);

    const handleBackToList = () => {
        router.push(`/courses/${category}?selectedItem=egd-lesion-dx`);
    };

    return (
        <div className="relative w-full h-[150vh] bg-gray-100 flex flex-col">
            {/* 닫기 버튼 */}
            <button
                onClick={handleBackToList}
                className="absolute top-4 right-4 z-50 bg-white/90 hover:bg-white rounded-full p-2 shadow-lg transition-colors"
                aria-label="닫기"
            >
                <X className="w-6 h-6 text-gray-800" />
            </button>

            {/* Image container */}
            <div className="flex-1 flex items-center justify-center p-4 overflow-auto">
                {loading ? (
                    <div className="text-center">
                        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
                        <p className="text-gray-600">이미지를 불러오는 중...</p>
                    </div>
                ) : error ? (
                    <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-red-600 max-w-md">
                        <p className="font-semibold mb-2">오류 발생</p>
                        <p>{error}</p>
                    </div>
                ) : imageUrl ? (
                    <div className="max-w-full max-h-full flex items-center justify-center">
                        <Image unoptimized loading="eager" width={0} height={0}
                            src={imageUrl}
                            alt={decodeURIComponent(imageName)}
                            className="w-auto h-auto max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                        />
                    </div>
                ) : null}
            </div>

            {/* Image name footer */}
            {imageUrl && (
                <div className="bg-white border-t border-gray-200 px-6 py-3">
                    <p className="text-sm text-gray-600 text-center">
                        {decodeURIComponent(imageName)}
                    </p>
                </div>
            )}
        </div>
    );
}

