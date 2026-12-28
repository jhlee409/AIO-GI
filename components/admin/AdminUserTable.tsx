/**
 * Admin User Table Component
 * Display users from Excel file with dynamic columns and delete functionality
 */
'use client';

import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { useState, useMemo, useEffect } from 'react';
import { Trash2, ArrowUp, ArrowDown } from 'lucide-react';

import { hasRosterEmailMatching, isRosterPasswordField, ROSTER_FIELD_DESCRIPTIONS, type RosterCollection, type IndexedRosterUser } from '@/lib/user-roster';

interface AdminUserTableProps {
    users: IndexedRosterUser[];
    collection: RosterCollection;
    onUsersDeleted: (ids: string[]) => void;
    onEditUser?: (user: Record<string, unknown>) => void;
    readOnly?: boolean;
    protectedEmails?: string[];
}

type SortDirection = 'asc' | 'desc' | null;
type SortField = 'hospital' | 'year' | 'name' | null;

const STORAGE_KEY_SORT_FIELD = 'userTableSortField';
const STORAGE_KEY_SORT_DIRECTION = 'userTableSortDirection';

export default function AdminUserTable({ users, collection, onUsersDeleted, onEditUser, readOnly = false, protectedEmails = [] }: AdminUserTableProps) {
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [deleting, setDeleting] = useState(false);
    
    // Load sort state from localStorage on mount
    const [sortField, setSortField] = useState<SortField>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem(STORAGE_KEY_SORT_FIELD);
            if (saved === 'hospital' || saved === 'year' || saved === 'name') {
                return saved;
            }
        }
        return null;
    });

    const [sortDirection, setSortDirection] = useState<SortDirection>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem(STORAGE_KEY_SORT_DIRECTION);
            if (saved === 'asc' || saved === 'desc') {
                return saved;
            }
        }
        return null;
    });

    // Save sort state to localStorage whenever it changes
    useEffect(() => {
        if (typeof window !== 'undefined') {
            if (sortField === null) {
                localStorage.removeItem(STORAGE_KEY_SORT_FIELD);
            } else {
                localStorage.setItem(STORAGE_KEY_SORT_FIELD, sortField);
            }
            if (sortDirection === null) {
                localStorage.removeItem(STORAGE_KEY_SORT_DIRECTION);
            } else {
                localStorage.setItem(STORAGE_KEY_SORT_DIRECTION, sortDirection);
            }
        }
    }, [sortField, sortDirection]);

    const isProtectedUser = (user: IndexedRosterUser): boolean => hasRosterEmailMatching(user, email => protectedEmails.includes(email.toLowerCase()));

    // Get all column names from the first user object, excluding internal fields
    // Handle empty users array
    // Merge keys from all users to include columns that might only exist in some rows (e.g. 3월 근무)
    const allKeys = users.length > 0
        ? [...new Set(users.flatMap(u => Object.keys(u)))]
        : [];
    const baseColumns = allKeys.filter(key => key !== '비고' && key !== '_id' && key !== 'createdAt' && key !== '중도퇴사' && key !== '중도 퇴사' && key !== '원외출신' && key !== '원외 출신' && !isRosterPasswordField(key));
    // 중복 컬럼 제거 (첫 번째만 유지)
    const columns = baseColumns.filter((col, i, arr) => arr.indexOf(col) === i);

    // Find field names
    const hospitalFieldName = columns.find(col => col === '병원' || col === '병원명') || null;
    const yearFieldName = columns.find(col => col === '년도' || col === '연도' || col === 'year' || col === 'Year') || null;
    const nameFieldName = columns.find(col => col === '이름' || col === '성명' || col === 'name' || col === 'Name') || null;

    // Sort users based on selected field
    const sortedUsers = useMemo(() => {
        if (users.length === 0) {
            return [];
        }
        
        if (sortField === null || sortDirection === null) {
            return users;
        }

        return [...users].sort((a, b) => {
            let comparison = 0;

            if (sortField === 'hospital' && hospitalFieldName) {
                const valueA = String(a[hospitalFieldName] || '').trim();
                const valueB = String(b[hospitalFieldName] || '').trim();
                comparison = valueA.localeCompare(valueB, 'ko');
            } else if (sortField === 'year' && yearFieldName) {
                // 숫자로 변환 시도, 실패하면 문자열 비교
                const valueA = a[yearFieldName];
                const valueB = b[yearFieldName];
                const numA = typeof valueA === 'number' ? valueA : (typeof valueA === 'string' ? parseInt(valueA) || 0 : 0);
                const numB = typeof valueB === 'number' ? valueB : (typeof valueB === 'string' ? parseInt(valueB) || 0 : 0);
                comparison = numA - numB;
            } else if (sortField === 'name' && nameFieldName) {
                const valueA = String(a[nameFieldName] || '').trim();
                const valueB = String(b[nameFieldName] || '').trim();
                comparison = valueA.localeCompare(valueB, 'ko');
            }

            return sortDirection === 'asc' ? comparison : -comparison;
        });
    }, [users, sortField, sortDirection, hospitalFieldName, yearFieldName, nameFieldName]);

    if (users.length === 0) {
        return (
            <div className="p-8 text-center text-gray-500">
                {readOnly ? '보관된 사용자 명단이 없습니다.' : '엑셀 파일을 업로드하여 사용자를 등록해주세요.'}
            </div>
        );
    }

    // Handle column header click
    const handleHeaderClick = (field: SortField) => {
        if (sortField === field) {
            // Same field: toggle direction
            if (sortDirection === 'asc') {
                setSortDirection('desc');
            } else if (sortDirection === 'desc') {
                // Reset to no sort
                setSortField(null);
                setSortDirection(null);
            } else {
                setSortDirection('asc');
            }
        } else {
            // Different field: set new field and start with asc
            setSortField(field);
            setSortDirection('asc');
        }
    };

    const selectable = readOnly ? [] : sortedUsers.filter(user => user._id && !isProtectedUser(user));
    const selectedUsers = selectable.filter(user => selectedIds.has(user._id));
    const allSelected = selectable.length > 0 && selectedUsers.length === selectable.length;
    const someSelected = selectedUsers.length > 0 && !allSelected;

    const toggleUserSelection = (id: string) => {
        setSelectedIds(previous => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleAllSelection = () => {
        setSelectedIds(previous => {
            const next = new Set(previous);
            for (const user of selectable) {
                if (allSelected) next.delete(user._id);
                else next.add(user._id);
            }
            return next;
        });
    };

    const deleteUsers = async (userIds: string[]) => {
        if (deleting || !userIds.length || !confirm('선택한 사용자 ' + userIds.length + '명의 명단 기록을 삭제하시겠습니까?')) return;
        setDeleting(true);
        try {
            const response = await authenticatedFetch('/api/admin/patients/batch-delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ collection, userIds }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || '사용자 기록을 삭제하지 못했습니다.');
            onUsersDeleted(userIds);
            setSelectedIds(previous => new Set([...previous].filter(id => !userIds.includes(id))));
        } catch (error) {
            alert(error instanceof Error ? error.message : '사용자 기록을 삭제하지 못했습니다.');
        } finally {
            setDeleting(false);
        }
    };

    return (
        <div>
            {/* Bulk delete button - will be shown in parent component */}
            {selectedUsers.length > 0 && (
                <div className="mb-4 p-4 bg-blue-50 border border-blue-200 rounded-lg flex items-center justify-between">
                    <span className="text-sm font-medium text-blue-900">
                        {selectedUsers.length}명 선택됨
                    </span>
                    <button title="체크한 사용자 ID의 명단 기록을 삭제합니다. 사용자 정보 미러링에서 Auth에 반영합니다."
                        onClick={() => deleteUsers(selectedUsers.map(user => user._id))}
                        disabled={deleting}
                        className="flex items-center space-x-2 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition"
                    >
                        <Trash2 className="w-4 h-4" />
                        <span>선택 삭제</span>
                    </button>
                </div>
            )}

            <div className="max-h-[max(12rem,calc(100dvh-20rem))] overflow-auto" role="region" aria-label="사용자 명단" tabIndex={0}>
                <table className="w-full">
                    <thead className="sticky top-0 z-10 bg-gray-50 border-b shadow-sm">
                        <tr>
                            {!readOnly && <th className="px-6 py-3 text-left">
                                <input
                                    type="checkbox"
                                    aria-label="표시된 사용자 전체 선택"
                                    checked={allSelected}
                                    disabled={deleting || selectable.length === 0}
                                    ref={input => {
                                        if (input) {
                                            input.indeterminate = someSelected;
                                        }
                                    }}
                                    onChange={toggleAllSelection}
                                    className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                                />
                            </th>}
                            <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                #
                            </th>
                            {columns.map((column) => {
                                const isHospitalColumn = column === hospitalFieldName;
                                const isYearColumn = column === yearFieldName;
                                const isNameColumn = column === nameFieldName;
                                const isSortable = isHospitalColumn || isYearColumn || isNameColumn;
                                
                                let currentSortField: SortField = null;
                                if (isHospitalColumn) currentSortField = 'hospital';
                                else if (isYearColumn) currentSortField = 'year';
                                else if (isNameColumn) currentSortField = 'name';
                                
                                const isActiveSort = sortField === currentSortField && sortDirection !== null;
                                
                                return (
                                    <th
                                        key={column}
                                        className={`px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider ${
                                            isSortable ? 'cursor-pointer hover:bg-gray-100 select-none' : ''
                                        }`}
                                        title={ROSTER_FIELD_DESCRIPTIONS[column] ?? (isSortable ? '이 열을 기준으로 명단의 정렬 순서를 바꿉니다.' : undefined)}
                                        onClick={isSortable ? () => handleHeaderClick(currentSortField) : undefined}
                                    >
                                        <div className="flex items-center space-x-1">
                                            <span>{column}</span>
                                            {isActiveSort && (
                                                sortDirection === 'asc' ? (
                                                    <ArrowUp className="w-4 h-4 inline" />
                                                ) : (
                                                    <ArrowDown className="w-4 h-4 inline" />
                                                )
                                            )}
                                        </div>
                                    </th>
                                );
                            })}
                            {!readOnly && <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                                작업
                            </th>}
                            <th title="교육주기 중 추가·삭제된 날짜와 기존 비고를 표시합니다." className="px-6 py-3 text-left text-xs font-medium text-gray-500 whitespace-nowrap">비고</th>
                        </tr>
                    </thead>
                    <tbody className="bg-white divide-y divide-gray-200">
                        {sortedUsers.map((user, index) => (
                            <tr
                                key={user._id}
                                className={`hover:bg-gray-50 ${selectedIds.has(user._id) ? 'bg-blue-50' : ''}`}
                            >
                                {!readOnly && <td className="px-6 py-4 whitespace-nowrap">
                                    <input
                                        type="checkbox"
                                        aria-label={'사용자 선택 ' + String(user['이름'] || user['성명'] || user.name || user._id)}
                                        disabled={deleting || !user._id || isProtectedUser(user)}
                                        checked={selectedIds.has(user._id)}
                                        onChange={() => toggleUserSelection(user._id)}
                                        className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                                    />
                                </td>}
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                                    {index + 1}
                                </td>
                                {columns.map((column) => (
                                    <td
                                        key={column}
                                        title={ROSTER_FIELD_DESCRIPTIONS[column]}
                                        className="px-6 py-4 whitespace-nowrap text-sm text-gray-900"
                                    >
                                        {user[column] !== null && user[column] !== undefined
                                            ? String(user[column])
                                            : '-'}
                                    </td>
                                ))}
                                {!readOnly && <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                                    {isProtectedUser(user) ? (
                                        <span className="text-gray-300 cursor-not-allowed" title="관리자 명단은 권한을 해제하기 전까지 삭제할 수 없습니다.">
                                            <Trash2 className="w-5 h-5" />
                                        </span>
                                    ) : (
                                        <button
                                            onClick={() => deleteUsers([user._id])}
                                            disabled={deleting}
                                            className="text-red-600 hover:text-red-900"
                                            title="이 사용자의 명단 기록을 삭제합니다. 사용자 정보 미러링에서 Auth에 반영합니다."
                                        >
                                            <Trash2 className="w-5 h-5" />
                                        </button>
                                    )}
                                    {onEditUser && (
                                        <button title={isProtectedUser(user) ? "관리자 명단의 일반 정보를 편집합니다." : "이 사용자의 명단 정보를 편집합니다. 저장 후 미러링에서 Auth에 반영할 수 있습니다."}
                                            type="button"
                                            onClick={() => onEditUser(user)}
                                            className="ml-3 text-blue-700 hover:underline"
                                            disabled={deleting}
                                        >
                                            수정
                                        </button>
                                    )}
                                </td>}
                                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{String(user['비고'] ?? '') || '-'}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
