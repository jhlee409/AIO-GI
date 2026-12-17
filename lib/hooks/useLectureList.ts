/**
 * Lecture List Hook
 * 강의 목록을 관리하는 hook
 */
import { useState, useEffect, useCallback } from 'react';
import { useApi } from './useApi';

export interface LectureItem {
    _id?: string;
    id?: string;
    [key: string]: unknown;
}

export interface UseLectureListReturn {
    items: LectureItem[];
    loading: boolean;
    error: Error | null;
    loadItems: () => Promise<void>;
    saveItems: (items: Record<string, unknown>[]) => Promise<{ added: number }>;
}

export function useLectureList(): UseLectureListReturn {
    const [items, setItems] = useState<LectureItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<Error | null>(null);
    const loadApi = useApi<{ items: LectureItem[] }>();
    const saveApi = useApi<{ success: boolean; added: number; total: number }>();

    const load = loadApi.call;
    const save = saveApi.call;

    const loadItems = useCallback(async () => {
        try {
            setLoading(true);
            setError(null);
            const data = await load('/api/admin/lecture-list');
            
            // Store id as _id for deletion
            const itemsWithId = data.items.map(item => {
                const { id, ...itemData } = item;
                delete itemData.createdAt;
                delete itemData.updatedAt;
                return { ...itemData, _id: id };
            });
            
            setItems(itemsWithId);
        } catch (err) {
            const error = err instanceof Error 
                ? err 
                : new Error('강의 목록을 불러오는데 실패했습니다.');
            setError(error);
            console.error('Error loading lecture list:', error);
        } finally {
            setLoading(false);
        }
    }, [load]);

    const saveItems = useCallback(async (items: Record<string, unknown>[]): Promise<{ added: number }> => {
        try {
            setLoading(true);
            setError(null);
            const result = await save('/api/admin/lecture-list', {
                method: 'POST',
                body: JSON.stringify({ items }),
            });
            
            // Reload items after save
            await loadItems();
            
            return { added: result.added };
        } catch (err) {
            const error = err instanceof Error 
                ? err 
                : new Error('강의 목록을 저장하는데 실패했습니다.');
            setError(error);
            throw error;
        } finally {
            setLoading(false);
        }
    }, [save, loadItems]);

    useEffect(() => {
        void loadItems();
    }, [loadItems]);

    return {
        items,
        loading: loading || loadApi.loading || saveApi.loading,
        error: error || loadApi.error || saveApi.error,
        loadItems,
        saveItems,
    };
}
