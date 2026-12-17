/**
 * Admin Lecture List Table Component
 * Display lecture list items with delete functionality
 */
'use client';

import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import type { LectureItem } from '@/lib/hooks/useLectureList';
import { useState, useMemo, useEffect } from 'react';
import { Trash2, ArrowUp, ArrowDown } from 'lucide-react';

interface AdminLectureListTableProps {
    items: LectureItem[];
    onItemsChange?: (items: LectureItem[]) => void;
}

type SortDirection = 'asc' | 'desc' | null;

const STORAGE_KEY = 'lectureListSortDirection';

export default function AdminLectureListTable({ items, onItemsChange }: AdminLectureListTableProps) {
    const [selectedItems, setSelectedItems] = useState<Set<LectureItem>>(() => new Set());
    
    // Load sort direction from localStorage on mount, default to 'asc' for 순서 field
    const [sortDirection, setSortDirection] = useState<SortDirection>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem(STORAGE_KEY);
            if (saved === 'asc' || saved === 'desc') {
                return saved;
            }
        }
        return 'asc'; // Default to ascending for 순서 field
    });

    // Save sort direction to localStorage whenever it changes
    useEffect(() => {
        if (typeof window !== 'undefined') {
            if (sortDirection === null) {
                localStorage.removeItem(STORAGE_KEY);
            } else {
                localStorage.setItem(STORAGE_KEY, sortDirection);
            }
        }
    }, [sortDirection]);

    // Get all column names from the first item object, excluding internal fields
    const columns = Object.keys(items[0] ?? {}).filter(key => key !== '_id' && key !== 'id');

    // Find 순서 field name (순서 or 순번 or order)
    const orderFieldName = columns.find(col => 
        col === '순서' || col === '순번' || col.toLowerCase() === 'order' || col.toLowerCase() === 'sequence'
    ) || null;

    // Sort items based on order field
    const sortedItems = useMemo(() => {
        if (!orderFieldName || sortDirection === null) {
            return items;
        }

        return [...items].sort((a, b) => {
            const valueA = a[orderFieldName];
            const valueB = b[orderFieldName];
            
            // Try to parse as number first
            const numA = typeof valueA === 'number' ? valueA : (typeof valueA === 'string' ? parseFloat(valueA) : 0);
            const numB = typeof valueB === 'number' ? valueB : (typeof valueB === 'string' ? parseFloat(valueB) : 0);
            
            // If both are valid numbers, compare numerically
            if (!isNaN(numA) && !isNaN(numB)) {
                const comparison = numA - numB;
                return sortDirection === 'asc' ? comparison : -comparison;
            }
            
            // Otherwise, compare as strings
            const strA = String(valueA || '').trim();
            const strB = String(valueB || '').trim();
            const comparison = strA.localeCompare(strB, 'ko');
            return sortDirection === 'asc' ? comparison : -comparison;
        });
    }, [items, orderFieldName, sortDirection]);

    if (items.length === 0) {
        return (
            <div className="p-8 text-center text-gray-500">
                엑셀 파일을 업로드하여 Lecture List를 등록해주세요.
            </div>
        );
    }

    const selected = sortedItems.filter(item => selectedItems.has(item));

    // Handle order column header click
    const handleOrderHeaderClick = () => {
        if (sortDirection === null || sortDirection === 'desc') {
            setSortDirection('asc');
        } else {
            setSortDirection('desc');
        }
    };

    const toggleItemSelection = (item: LectureItem) => {
        setSelectedItems(previous => {
            const next = new Set(previous);
            if (next.has(item)) next.delete(item);
            else next.add(item);
            return next;
        });
    };

    const toggleAllSelection = () => {
        setSelectedItems(selected.length === sortedItems.length ? new Set() : new Set(sortedItems));
    };

    const handleDeleteItem = async (itemToDelete: LectureItem) => {
        if (!confirm('이 항목을 삭제하시겠습니까?')) return;

        const itemId = itemToDelete._id || itemToDelete.id;

        if (itemId) {
            try {
                const response = await authenticatedFetch('/api/admin/lecture-list', {
                    method: 'DELETE',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ itemId }),
                });

                if (!response.ok) {
                    throw new Error('Failed to delete item');
                }
            } catch (error) {
                console.error('Error deleting item:', error);
                alert('항목 삭제 중 오류가 발생했습니다.');
                return;
            }
        }

        onItemsChange?.(items.filter(item => item !== itemToDelete));
        setSelectedItems(new Set());
    };

    const handleDeleteSelected = async () => {
        if (selected.length === 0) return;
        if (!confirm('선택한 ' + selected.length + '개의 항목을 삭제하시겠습니까?')) return;

        const itemIds = selected.map(item => item._id || item.id).filter(Boolean);
        if (itemIds.length > 0) {
            try {
                const response = await authenticatedFetch('/api/admin/lecture-list/batch-delete', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ itemIds }),
                });

                if (!response.ok) {
                    throw new Error('Failed to delete items');
                }
            } catch (error) {
                console.error('Error deleting items:', error);
                alert('항목 삭제 중 오류가 발생했습니다.');
                return;
            }
        }

        onItemsChange?.(items.filter(item => !selectedItems.has(item)));
        setSelectedItems(new Set());
    };

    return (
        <div className="overflow-x-auto">
            {selected.length > 0 && (
                <div className="bg-blue-50 border-b border-blue-200 p-4 flex items-center justify-between">
                    <span className="text-blue-700 font-medium">
                        {selected.length}개 항목 선택됨
                    </span>
                    <button title="선택한 강의 목록 항목을 삭제합니다."
                        onClick={handleDeleteSelected}
                        className="bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 transition flex items-center space-x-2"
                    >
                        <Trash2 className="w-4 h-4" />
                        <span>선택 삭제</span>
                    </button>
                </div>
            )}
            <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                    <tr>
                        <th className="px-6 py-3 text-left">
                            <input
                                type="checkbox"
                                checked={selected.length === sortedItems.length && sortedItems.length > 0}
                                onChange={toggleAllSelection}
                                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                            />
                        </th>
                        {columns.map((column) => (
                            <th
                                key={column}
                                className={`px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider ${
                                    column === orderFieldName ? 'cursor-pointer hover:bg-gray-100' : ''
                                }`}
                                title={column === orderFieldName ? '강의 순서의 정렬 방향을 바꿉니다.' : undefined}
                                onClick={column === orderFieldName ? handleOrderHeaderClick : undefined}
                            >
                                <div className="flex items-center space-x-1">
                                    <span>{column}</span>
                                    {column === orderFieldName && sortDirection && (
                                        sortDirection === 'asc' ? (
                                            <ArrowUp className="w-4 h-4" />
                                        ) : (
                                            <ArrowDown className="w-4 h-4" />
                                        )
                                    )}
                                </div>
                            </th>
                        ))}
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                            작업
                        </th>
                    </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                    {sortedItems.map((item, index) => (
                        <tr key={item._id || item.id || index} className="hover:bg-gray-50">
                            <td className="px-6 py-4 whitespace-nowrap">
                                <input
                                    type="checkbox"
                                    checked={selectedItems.has(item)}
                                    onChange={() => toggleItemSelection(item)}
                                    className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                />
                            </td>
                            {columns.map((column) => (
                                <td key={column} className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                                    {item[column] !== undefined && item[column] !== null 
                                        ? String(item[column]) 
                                        : ''}
                                </td>
                            ))}
                            <td className="px-6 py-4 whitespace-nowrap text-sm">
                                <button title="해당 강의 목록 항목 한 개를 삭제합니다."
                                    onClick={() => handleDeleteItem(item)}
                                    className="text-red-600 hover:text-red-900 transition"
                                >
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

