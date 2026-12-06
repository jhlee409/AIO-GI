/**
 * Content List Page
 * Displays all educational content with filtering
 */
'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { collection, getDocs, query, where, orderBy } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase-client';
import { MediaItem } from '@/types';
import MediaCard from '@/components/MediaCard';

async function getContents(category?: string): Promise<MediaItem[]> {
    try {
        await auth?.authStateReady();
        if (!db) {
            console.error('Firebase DB is not initialized');
            return [];
        }
        let q = query(collection(db, 'contents'), orderBy('createdAt', 'desc'));

        if (category) {
            q = query(
                collection(db, 'contents'),
                where('category', '==', category),
                orderBy('createdAt', 'desc')
            );
        }

        const snapshot = await getDocs(q);
        return snapshot.docs.map((doc) => ({
            id: doc.id,
            ...doc.data(),
            createdAt: doc.data().createdAt?.toDate() || new Date(),
            updatedAt: doc.data().updatedAt?.toDate() || new Date(),
        })) as MediaItem[];
    } catch (error) {
        console.error('Error fetching contents:', error);
        return [];
    }
}

function ContentsList() {
    const category = useSearchParams().get('category') || undefined;
    const [result, setResult] = useState<{ category?: string; contents: MediaItem[] } | null>(null);

    useEffect(() => {
        let current = true;
        void getContents(category).then(contents => {
            if (current) setResult({ category, contents });
        });
        return () => { current = false; };
    }, [category]);

    if (!result || result.category !== category) return <ContentsLoading />;
    const { contents } = result;

    return (
        <div className="container mx-auto px-4 py-8">
            <div className="mb-8">
                <h1 className="text-4xl font-bold text-gray-900 mb-2">학습 자료</h1>
                {category && (
                    <p className="text-lg text-gray-600">
                        카테고리: <span className="font-semibold">{category}</span>
                    </p>
                )}
            </div>

            {contents.length === 0 ? (
                <div className="text-center py-16">
                    <p className="text-xl text-gray-500">아직 등록된 자료가 없습니다.</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                    {contents.map((content) => (
                        <MediaCard key={content.id} media={content} />
                    ))}
                </div>
            )}
        </div>
    );
}

function ContentsLoading() {
    return <p className="px-4 py-8 text-center text-gray-600" role="status">자료를 불러오는 중입니다.</p>;
}

export default function ContentsPage() {
    return <Suspense fallback={<ContentsLoading />}><ContentsList /></Suspense>;
}
