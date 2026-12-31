'use client';
import BackupArchivePanel from '@/components/admin/BackupArchivePanel';
/**
 * User Management Page
 * Upload Excel file and display active users
 * Users are persisted in Firestore
 */


import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Upload, Search, Mail, X, Copy, Shield, UserPlus, UserMinus, History } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as XLSX from 'xlsx';
import { useAuth } from '@/components/AuthProvider';
import AdminUserTable from '@/components/admin/AdminUserTable';
import RosterEntryForm, { type RosterFormFields } from '@/components/admin/RosterEntryForm';

type RosterCycle = { cycleId: string; year: number; archived: boolean; label: string };
type SyncFailure = { id: string; email: string; reason: string };
type SyncResult = {
    collection?: RosterCollection;
    success?: number;
    updated?: number;
    disabledOutsideRoster?: number;
    deletedOutsideRoster?: number;
    invalidRosterEmail?: boolean;
    outsideRosterFailures?: number;
    rosterChanged?: boolean;
    failedRows?: SyncFailure[];
};
import type { AdministratorEntry } from '@/lib/auth';
import { getRosterDuplicateGroups, getRosterEmail, getRosterMailReceipt, ROSTER_MAIL_RECEIPT_FIELD, hasRosterEmailMatching, isRosterCollection, isRosterInactive, type RosterCollection, type IndexedRosterUser } from '@/lib/user-roster';
import { getErrorDetails } from '@/lib/error-handler';

export default function AdminUsersPage() {
    const [showArchive,setShowArchive]=useState(false);
    const router = useRouter();
    const { user, role, refreshRole } = useAuth();
    const [users, setUsers] = useState<IndexedRosterUser[]>([]);
    const [historyCycles, setHistoryCycles] = useState<RosterCycle[]>([]);
    const [historyCycleId, setHistoryCycleId] = useState('');
    const [historyUsers, setHistoryUsers] = useState<IndexedRosterUser[]>([]);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [historyError, setHistoryError] = useState('');
    const [rosterCollection, setRosterCollection] = useState<RosterCollection>('users');
    const canManageAdmins = role === 'admin';
    const [protectedEmails, setProtectedEmails] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [initialLoading, setInitialLoading] = useState(true);
    const [rosterLoaded, setRosterLoaded] = useState(false);
    const [authSyncLoading, setAuthSyncLoading] = useState(false);
    const [syncNotice, setSyncNotice] = useState('');
    const [syncFailures, setSyncFailures] = useState<{ collection: RosterCollection; rows: SyncFailure[] }>({ collection: 'users', rows: [] });
    const [entryError, setEntryError] = useState('');
    const [entry, setEntry] = useState<{ id?: string; protectedAccount?: boolean; initial: Partial<RosterFormFields> } | null>(null);
    const syncInFlight = useRef(false);
    const initialLoadFor = useRef<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeSearchQuery, setActiveSearchQuery] = useState('');
    const [logDeleteLoading, setLogDeleteLoading] = useState(false);
    const [videoDeleteLoading, setVideoDeleteLoading] = useState(false);

    // Email feature state
    const [showEmailModal, setShowEmailModal] = useState(false);
    const [selectedEmailUsers, setSelectedEmailUsers] = useState<Set<string>>(new Set());
    const [emailModalHospitals, setEmailModalHospitals] = useState<string[]>([]);
    const [emailModalPositions, setEmailModalPositions] = useState<string[]>([]);
    const [selectedEmailHospitals, setSelectedEmailHospitals] = useState<Set<string>>(new Set());
    const [selectedEmailPositions, setSelectedEmailPositions] = useState<Set<string>>(new Set());
    const [selectAllEmailHospitals, setSelectAllEmailHospitals] = useState(false);
    const [selectAllEmailPositions, setSelectAllEmailPositions] = useState(false);

    // Duplicate preview and confirmation
    const [duplicateMessage, setDuplicateMessage] = useState<string | null>(null);
    const [duplicatePreview, setDuplicatePreview] = useState<{
        collection: RosterCollection;
        groups: ReturnType<typeof getRosterDuplicateGroups>;
    } | null>(null);
    const [deletingDuplicates, setDeletingDuplicates] = useState(false);
    const duplicateCount = duplicatePreview?.groups.reduce((count, group) => count + group.remove.length, 0) ?? 0;

    // Log deletion filter state
    const [showLogDeletionModal, setShowLogDeletionModal] = useState(false);
    const [logFilterHospitals, setLogFilterHospitals] = useState<string[]>([]);
    const [logFilterPositions, setLogFilterPositions] = useState<string[]>([]);
    const [selectedLogFilterHospitals, setSelectedLogFilterHospitals] = useState<Set<string>>(new Set());
    const [selectedLogFilterPositions, setSelectedLogFilterPositions] = useState<Set<string>>(new Set());
    const [logFilterNameInput, setLogFilterNameInput] = useState('');
    const [selectAllLogFilter, setSelectAllLogFilter] = useState(false);
    const [selectAllLogFilterHospitals, setSelectAllLogFilterHospitals] = useState(false);
    const [selectAllLogFilterPositions, setSelectAllLogFilterPositions] = useState(false);
    const [filteredUsersForLogDeletion, setFilteredUsersForLogDeletion] = useState<IndexedRosterUser[]>([]);
    const [loadingFilteredUsersForLogDeletion, setLoadingFilteredUsersForLogDeletion] = useState(false);

    // Video deletion filter state
    const [showVideoDeletionModal, setShowVideoDeletionModal] = useState(false);
    const [videoFilterHospitals, setVideoFilterHospitals] = useState<string[]>([]);
    const [videoFilterPositions, setVideoFilterPositions] = useState<string[]>([]);
    const [selectedVideoFilterHospitals, setSelectedVideoFilterHospitals] = useState<Set<string>>(new Set());
    const [selectedVideoFilterPositions, setSelectedVideoFilterPositions] = useState<Set<string>>(new Set());
    const [videoFilterNameInput, setVideoFilterNameInput] = useState('');
    const [selectAllVideoFilter, setSelectAllVideoFilter] = useState(false);
    const [selectAllVideoFilterHospitals, setSelectAllVideoFilterHospitals] = useState(false);
    const [selectAllVideoFilterPositions, setSelectAllVideoFilterPositions] = useState(false);
    const [filteredUsersForVideoDeletion, setFilteredUsersForVideoDeletion] = useState<IndexedRosterUser[]>([]);
    const [loadingFilteredUsersForVideoDeletion, setLoadingFilteredUsersForVideoDeletion] = useState(false);

    // Admin management state
    const [showAdminModal, setShowAdminModal] = useState(false);
    const [admins, setAdmins] = useState<AdministratorEntry[]>([]);
    const [loadingAdmins, setLoadingAdmins] = useState(false);
    const [newAdminEmail, setNewAdminEmail] = useState('');
    const [addingAdmin, setAddingAdmin] = useState(false);
    const [removingAdmin, setRemovingAdmin] = useState<string | null>(null);




    // Auto-hide duplicate message after 5 seconds
    useEffect(() => {
        if (duplicateMessage) {
            const timer = setTimeout(() => {
                setDuplicateMessage(null);
            }, 5000);
            return () => clearTimeout(timer);
        }
    }, [duplicateMessage]);

    // Sort function: 병원, 직위, 이름 순으로 오름차순 정렬
    const sortUsers = useCallback((users: IndexedRosterUser[]) => {
        return [...users].sort((a, b) => {
            // 1. 병원 정렬
            const hospitalA = String(a['병원'] || a['병원명'] || '').trim();
            const hospitalB = String(b['병원'] || b['병원명'] || '').trim();
            if (hospitalA !== hospitalB) {
                return hospitalA.localeCompare(hospitalB, 'ko');
            }

            // 2. 직위 정렬
            const positionA = String(a['직위'] || a['직책'] || '').trim();
            const positionB = String(b['직위'] || b['직책'] || '').trim();
            if (positionA !== positionB) {
                return positionA.localeCompare(positionB, 'ko');
            }

            // 3. 이름 정렬
            const nameA = String(a['이름'] || a['성명'] || '').trim();
            const nameB = String(b['이름'] || b['성명'] || '').trim();
            return nameA.localeCompare(nameB, 'ko');
        });
    }, []);

    const loadUsers = useCallback(async () => {
        try {
            setInitialLoading(true);
            const response = await authenticatedFetch('/api/admin/patients');
            if (!response.ok) {
                throw new Error('Failed to load users');
            }
            const data = await response.json();
            // Remove Firestore metadata fields for display, but keep createdAt for duplicate sorting
            let usersData = (data.users as (Record<string, unknown> & { id: string })[]).map(user => {
                const { id, ...userData } = user;
                delete userData.updatedAt;
                return { ...userData, _id: id }; // Store id as _id for deletion
            });

            // Sort users: 병원, 직위, 이름 순으로 오름차순
            usersData = sortUsers(usersData);

            setRosterCollection(isRosterCollection(data.collection) ? data.collection : 'users');
            setProtectedEmails(data.protectedEmails ?? []);
            setUsers(usersData);
            setRosterLoaded(true);
        } catch (error) {
            setRosterLoaded(false);
            console.error('Error loading users:', error);
            // Don't show error alert on initial load, just log it
        } finally {
            setInitialLoading(false);
        }
    }, [sortUsers]);

    useEffect(() => {
        if (!user?.uid || initialLoadFor.current === user.uid) return;
        initialLoadFor.current = user.uid;
        void loadUsers();
    }, [user?.uid, loadUsers]);

    useEffect(() => {
        if (!user?.uid) return;
        const controller = new AbortController();
        async function loadHistory() {
            setHistoryLoading(true);
            setHistoryError('');
            setHistoryUsers([]);
            try {
                const query = historyCycleId ? `?cycle=${encodeURIComponent(historyCycleId)}` : '';
                const response = await authenticatedFetch(`/api/admin/roster-history${query}`, { signal: controller.signal });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || '연도별 명단을 조회하지 못했습니다.');
                if (controller.signal.aborted) return;
                setHistoryCycles(data.cycles);
                setHistoryUsers(sortUsers((data.users ?? []).map(({ id, ...fields }: Record<string, unknown>) => ({ ...fields, _id: String(id) }))));
            } catch (error) {
                if (!controller.signal.aborted) setHistoryError(error instanceof Error ? error.message : '연도별 명단을 조회하지 못했습니다.');
            } finally {
                if (!controller.signal.aborted) setHistoryLoading(false);
            }
        }
        void loadHistory();
        return () => controller.abort();
    }, [user?.uid, historyCycleId, sortUsers]);

    const reportSync = (result: SyncResult, replaceFailures = true) => {
        const collection = result.collection ?? rosterCollection;
        const rows = result.failedRows ?? [];
        if (replaceFailures || rows.length) {
            setSyncFailures(previous => {
                if (replaceFailures || previous.collection !== collection) return { collection, rows };
                const merged = new Map(previous.rows.map(row => [row.id, row]));
                rows.forEach(row => merged.set(row.id, row));
                return { collection, rows: [...merged.values()] };
            });
        }
    };

    const synchronizeAuth = async (source: 'manual' | 'retry') => {
        if (syncInFlight.current || (source === 'retry' && !syncFailures.rows.length)) return;
        if (source === 'manual') {
            const message = users.length
                ? '현재 명단을 반영하고, 명단에 없는 계정을 Firebase Authentication에서 삭제할까요?'
                : '현재 명단이 비어 있습니다. 관리자를 제외한 이메일 계정을 Firebase Authentication에서 삭제할까요?';
            if (!rosterLoaded || !window.confirm(message)) return;
        }
        syncInFlight.current = true;
        setAuthSyncLoading(true);
        try {
            const input = {
                manual: { mode: 'mirror-delete', collection: rosterCollection, userIds: users.map(row => row._id) },
                retry: { mode: 'selected', collection: syncFailures.collection, userIds: syncFailures.rows.map(row => row.id) },
            }[source];
            const response = await authenticatedFetch('/api/admin/auth-push', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(input),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Auth 미러링을 완료하지 못했습니다.');
            reportSync(data.results);
            const result: SyncResult = data.results;
            const failed = (result.failedRows?.length ?? 0) + (result.outsideRosterFailures ?? 0);
            const prefix = source === 'retry' ? '실패 행 재등록' : '사용자정보 미러링';
            const outside = source === 'manual' ? ' · 명단 외 삭제 ' + (result.deletedOutsideRoster ?? 0) + '명'
                : '';
            setSyncNotice(prefix + ' · 신규 ' + (result.success ?? 0) + '명 · 갱신 ' + (result.updated ?? 0) +
                '명' + outside + ' · 실패 ' + failed + '명' +
                (result.rosterChanged ? ' · 명단이 바뀌어 명단 외 계정 처리를 건너뛰었습니다. 다시 미러링해 주세요.' : '') +
                (result.invalidRosterEmail ? ' · 이메일을 확인한 후 다시 미러링해 주세요.' : ''));
            if (result.rosterChanged && source === 'manual') await loadUsers();
        } catch (error) {
            setSyncNotice(error instanceof Error ? error.message : '미러링 중 오류가 발생했습니다.');
        } finally {
            syncInFlight.current = false;
            setAuthSyncLoading(false);
        }
    };

    const saveRoster = async (rows: unknown[]) => {
        const response = await authenticatedFetch('/api/admin/patients', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ users: rows }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || '명단을 저장하지 못했습니다.');
        if (result.results) reportSync(result.results, false);
        const invalidRows = result.invalidRows ?? [];
        setSyncNotice('명단 추가 ' + result.added + '명 · 기존 또는 중복 ' + result.skipped + '명 · Auth 실패 ' +
            (result.results?.failedRows?.length ?? 0) + '명' +
            (invalidRows.length ? ' · 이메일 오류 행 ' + invalidRows.join(', ') : ''));
        await loadUsers();
        return result.added > 0 || result.skipped > 0;
    };

    const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setLoading(true);
        try {
            const workbook = XLSX.read(await file.arrayBuffer());
            const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
            if (!firstSheet) throw new Error('첫 번째 시트를 읽지 못했습니다.');
            await saveRoster(XLSX.utils.sheet_to_json(firstSheet));
        } catch (error) {
            setSyncNotice(error instanceof Error ? error.message : '엑셀 명단을 읽지 못했습니다.');
        } finally {
            setLoading(false);
            event.target.value = '';
        }
    };

    const editRosterUser = (user: Record<string, unknown>) => {
        setEntryError('');
        setEntry({ id: String(user._id), protectedAccount: hasRosterEmailMatching(user, email => protectedEmails.includes(email.toLowerCase())), initial: {
            합류일: String(user['합류일'] ?? ''),
            이메일: getRosterEmail(user),
            이름: String(user['이름'] || user['성명'] || user.name || ''),
            병원: String(user['병원'] || user['병원명'] || user.hospital || ''),
            직위: String(user['직위'] || user['직책'] || user.position || ''),
            년도: String(user['년도'] ?? user['연도'] ?? user.year ?? ''),
            활성상태: isRosterInactive(user) ? 'no' : 'yes',
            교육자: user['교육자'] === 'yes' || user.instructor === 'yes' ? 'yes' : 'no',
            [ROSTER_MAIL_RECEIPT_FIELD]: getRosterMailReceipt(user),
        } });
    };

    const submitRosterEntry = async (fields: RosterFormFields) => {
        if (!entry) return;
        setEntryError('');
        setLoading(true);
        try {
            if (entry.id) {
                const response = await authenticatedFetch('/api/admin/patients', {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ collection: rosterCollection, userId: entry.id, fields }),
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || '명단을 수정하지 못했습니다.');
                setSyncNotice(entry.protectedAccount ? '관리자 명단 정보를 저장했습니다.' : '사용자 정보를 저장했습니다. 사용자 정보 미러링에서 Auth에 반영할 수 있습니다.');
                await loadUsers();
            } else if (!await saveRoster([fields])) {
                setEntryError('추가할 명단을 확인해 주세요.');
                return;
            }
            setEntry(null);
        } catch (error) {
            const message = error instanceof Error ? error.message : '명단을 저장하지 못했습니다.';
            setSyncNotice(message); setEntryError(message);
        } finally {
            setLoading(false);
        }
    };

    const handleUsersDeleted = (ids: string[]) => {
        const deleted = new Set(ids);
        setUsers(current => current.filter(user => !deleted.has(user._id)));
    };

    // Filter users based on active search query (필드제목:필드내용 형식 지원)
    const filteredUsers = useMemo(() => {
        if (!activeSearchQuery.trim()) {
            return users;
        }

        // 쉼표로 분리된 여러 조건 파싱
        const conditions = activeSearchQuery.split(',').map(c => c.trim()).filter(c => c.length > 0);

        return users.filter(user => {
            // 모든 조건을 만족해야 함 (AND 조건)
            return conditions.every(condition => {
                // 필드제목:필드내용 형식인지 확인
                if (condition.includes(':')) {
                    const [fieldName, fieldValue] = condition.split(':').map(s => s.trim());
                    const searchValue = fieldValue.toLowerCase();

                    // 필드명에 따라 검색
                    switch (fieldName.toLowerCase()) {
                        case '이름':
                        case 'name':
                            const name = String(user['이름'] || user['성명'] || '').toLowerCase();
                            return name.includes(searchValue);

                        case '병원':
                        case 'hospital':
                            const hospital = String(user['병원'] || user['병원명'] || user['hospital'] || '').toLowerCase();
                            return hospital.includes(searchValue);

                        case '이메일':
                        case 'email':
                            const email = String(user['이메일'] || user['email'] || user['Email'] || user['EMAIL'] || '').toLowerCase();
                            return email.includes(searchValue);

                        case '직위':
                        case 'position':
                            const position = String(user['직위'] || user['position'] || '').toLowerCase();
                            return position.includes(searchValue);

                        default:
                            // 알 수 없는 필드명인 경우 전체 필드에서 검색
                            const allFields = [
                                String(user['이름'] || user['성명'] || ''),
                                String(user['병원'] || user['병원명'] || user['hospital'] || ''),
                                String(user['이메일'] || user['email'] || user['Email'] || user['EMAIL'] || ''),
                                String(user['직위'] || user['position'] || '')
                            ].map(f => f.toLowerCase());
                            return allFields.some(field => field.includes(searchValue));
                    }
                } else {
                    // 필드제목: 없이 입력한 경우 전체 필드에서 검색
                    const query = condition.toLowerCase();
                    const name = String(user['이름'] || user['성명'] || '').toLowerCase();
                    const hospital = String(user['병원'] || user['병원명'] || user['hospital'] || '').toLowerCase();
                    const email = String(user['이메일'] || user['email'] || user['Email'] || user['EMAIL'] || '').toLowerCase();
                    const position = String(user['직위'] || user['position'] || '').toLowerCase();

                    return name.includes(query) || hospital.includes(query) || email.includes(query) || position.includes(query);
                }
            });
        });
    }, [users, activeSearchQuery]);

    const handleSearch = () => {
        setActiveSearchQuery(searchQuery);
    };

    const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            handleSearch();
        }
    };

    // Load filter options for log deletion from the user management screen's user list
    useEffect(() => {
        if (!showLogDeletionModal) return;

        const ALL_POSITIONS = ['R3', 'F1', 'F2'];
        const f2Variants = ['F2', 'F2D', 'F2C', 'FCD'];
        const hospitalsSet = new Set<string>();
        const positionsSet = new Set<string>(ALL_POSITIONS);

        users.forEach(user => {
            const hospital = String(user['병원'] || user['병원명'] || user['hospital'] || '').trim();
            let position = String(user['직위'] || user['position'] || '').trim();

            if (hospital) hospitalsSet.add(hospital);
            if (position) {
                if (f2Variants.includes(position.toUpperCase())) position = 'F2';
                positionsSet.add(position);
            }
        });

        setLogFilterHospitals(Array.from(hospitalsSet).sort());
        setLogFilterPositions(Array.from(positionsSet).sort());
    }, [showLogDeletionModal, users]);

    // Load filter options for video deletion from the user management screen's user list
    useEffect(() => {
        if (!showVideoDeletionModal) return;

        const ALL_POSITIONS = ['R3', 'F1', 'F2'];
        const f2Variants = ['F2', 'F2D', 'F2C', 'FCD'];
        const hospitalsSet = new Set<string>();
        const positionsSet = new Set<string>(ALL_POSITIONS);

        users.forEach(user => {
            const hospital = String(user['병원'] || user['병원명'] || user['hospital'] || '').trim();
            let position = String(user['직위'] || user['position'] || '').trim();

            if (hospital) hospitalsSet.add(hospital);
            if (position) {
                if (f2Variants.includes(position.toUpperCase())) position = 'F2';
                positionsSet.add(position);
            }
        });

        setVideoFilterHospitals(Array.from(hospitalsSet).sort());
        setVideoFilterPositions(Array.from(positionsSet).sort());
    }, [showVideoDeletionModal, users]);

    // Load hospital/position options for email modal from users
    useEffect(() => {
        if (!showEmailModal) return;

        const hospitalsSet = new Set<string>();
        const positionsSet = new Set<string>();

        users.forEach(user => {
            const hospital = String(user['병원'] || user['병원명'] || user['hospital'] || '').trim();
            const position = String(user['직위'] || user['직책'] || user['position'] || '').trim();
            if (hospital) hospitalsSet.add(hospital);
            if (position) positionsSet.add(position);
        });

        setEmailModalHospitals(Array.from(hospitalsSet).sort());
        setEmailModalPositions(Array.from(positionsSet).sort());
    }, [showEmailModal, users]);

    // Handle "all" filter checkbox for email modal - hospitals (only select all when toggled ON)
    useEffect(() => {
        if (selectAllEmailHospitals) {
            setSelectedEmailHospitals(new Set(emailModalHospitals));
        }
    }, [selectAllEmailHospitals, emailModalHospitals]);

    // Handle "all" filter checkbox for email modal - positions (only select all when toggled ON)
    useEffect(() => {
        if (selectAllEmailPositions) {
            setSelectedEmailPositions(new Set(emailModalPositions));
        }
    }, [selectAllEmailPositions, emailModalPositions]);

    // Handle "all" filter checkbox for log deletion (overall) - only select all when toggled ON
    useEffect(() => {
        if (selectAllLogFilter) {
            setSelectedLogFilterHospitals(new Set(logFilterHospitals));
            setSelectedLogFilterPositions(new Set(logFilterPositions));
            setSelectAllLogFilterHospitals(true);
            setSelectAllLogFilterPositions(true);
        }
    }, [selectAllLogFilter, logFilterHospitals, logFilterPositions]);

    // Update overall "all" checkbox when individual groups change for log deletion
    useEffect(() => {
        if (selectedLogFilterHospitals.size === logFilterHospitals.length && logFilterHospitals.length > 0 &&
            selectedLogFilterPositions.size === logFilterPositions.length && logFilterPositions.length > 0) {
            setSelectAllLogFilter(true);
        } else {
            setSelectAllLogFilter(false);
        }
    }, [selectedLogFilterHospitals, selectedLogFilterPositions, logFilterHospitals, logFilterPositions]);

    // Handle "all" filter checkbox for log deletion - hospitals (only select all when toggled ON)
    useEffect(() => {
        if (selectAllLogFilterHospitals) {
            setSelectedLogFilterHospitals(new Set(logFilterHospitals));
        }
    }, [selectAllLogFilterHospitals, logFilterHospitals]);

    // Handle "all" filter checkbox for log deletion - positions (only select all when toggled ON)
    useEffect(() => {
        if (selectAllLogFilterPositions) {
            setSelectedLogFilterPositions(new Set(logFilterPositions));
        }
    }, [selectAllLogFilterPositions, logFilterPositions]);

    // Handle "all" filter checkbox for video deletion (overall) - only select all when toggled ON
    useEffect(() => {
        if (selectAllVideoFilter) {
            setSelectedVideoFilterHospitals(new Set(videoFilterHospitals));
            setSelectedVideoFilterPositions(new Set(videoFilterPositions));
            setSelectAllVideoFilterHospitals(true);
            setSelectAllVideoFilterPositions(true);
        }
    }, [selectAllVideoFilter, videoFilterHospitals, videoFilterPositions]);

    // Update overall "all" checkbox when individual groups change for video deletion
    useEffect(() => {
        if (selectedVideoFilterHospitals.size === videoFilterHospitals.length && videoFilterHospitals.length > 0 &&
            selectedVideoFilterPositions.size === videoFilterPositions.length && videoFilterPositions.length > 0) {
            setSelectAllVideoFilter(true);
        } else {
            setSelectAllVideoFilter(false);
        }
    }, [selectedVideoFilterHospitals, selectedVideoFilterPositions, videoFilterHospitals, videoFilterPositions]);

    // Handle "all" filter checkbox for video deletion - hospitals (only select all when toggled ON)
    useEffect(() => {
        if (selectAllVideoFilterHospitals) {
            setSelectedVideoFilterHospitals(new Set(videoFilterHospitals));
        }
    }, [selectAllVideoFilterHospitals, videoFilterHospitals]);

    // Handle "all" filter checkbox for video deletion - positions (only select all when toggled ON)
    useEffect(() => {
        if (selectAllVideoFilterPositions) {
            setSelectedVideoFilterPositions(new Set(videoFilterPositions));
        }
    }, [selectAllVideoFilterPositions, videoFilterPositions]);

    // Load filtered users when filters change for log deletion
    // Use the users list from the user management screen
    // Only show filtered users when at least one filter is selected
    useEffect(() => {
        if (!showLogDeletionModal) {
            setFilteredUsersForLogDeletion([]);
            return;
        }

        // Check if any filter is selected
        const hasHospitalFilter = selectedLogFilterHospitals.size > 0;
        const hasPositionFilter = selectedLogFilterPositions.size > 0;
        const hasNameFilter = logFilterNameInput.trim().length > 0;
        const hasAnyFilter = hasHospitalFilter || hasPositionFilter || hasNameFilter;

        // If no filter is selected, show empty list (0명)
        if (!hasAnyFilter) {
            setFilteredUsersForLogDeletion([]);
            return;
        }

        setLoadingFilteredUsersForLogDeletion(true);

        // Filter users from the user management screen's user list
        let filtered = [...users];

        // Filter by hospitals
        if (hasHospitalFilter) {
            filtered = filtered.filter(user => {
                const hospital = String(user['병원'] || user['병원명'] || user['hospital'] || '').trim();
                return hospital && selectedLogFilterHospitals.has(hospital);
            });
        }

        // Filter by positions
        // When "F2" is selected, also include users whose position is F2, F2D, F2C, or FCD
        if (hasPositionFilter) {
            const f2Variants = ['F2', 'F2D', 'F2C', 'FCD'];
            const hasF2 = selectedLogFilterPositions.has('F2');
            const realPositions = new Set(Array.from(selectedLogFilterPositions).filter(p => p !== 'F2'));
            filtered = filtered.filter(user => {
                const position = String(user['직위'] || user['position'] || '').trim();
                if (!position) return false;
                if (realPositions.has(position)) return true;
                if (hasF2 && f2Variants.includes(position.toUpperCase())) return true;
                return false;
            });
        }

        // Filter by name
        if (hasNameFilter) {
            const nameLower = logFilterNameInput.trim().toLowerCase();
            filtered = filtered.filter(user => {
                const userName = (user['이름'] || user['성명'] || user['name'] || '').toString().toLowerCase();
                return userName.includes(nameLower);
            });
        }

        setFilteredUsersForLogDeletion(filtered);
        setLoadingFilteredUsersForLogDeletion(false);
    }, [showLogDeletionModal, selectedLogFilterHospitals, selectedLogFilterPositions, logFilterNameInput, users]);

    // Load filtered users when filters change for video deletion
    // Use the users list from the user management screen
    // Only show filtered users when at least one filter is selected
    useEffect(() => {
        if (!showVideoDeletionModal) {
            setFilteredUsersForVideoDeletion([]);
            return;
        }

        // Check if any filter is selected
        const hasHospitalFilter = selectedVideoFilterHospitals.size > 0;
        const hasPositionFilter = selectedVideoFilterPositions.size > 0;
        const hasNameFilter = videoFilterNameInput.trim().length > 0;
        const hasAnyFilter = hasHospitalFilter || hasPositionFilter || hasNameFilter;

        // If no filter is selected, show empty list (0명)
        if (!hasAnyFilter) {
            setFilteredUsersForVideoDeletion([]);
            return;
        }

        setLoadingFilteredUsersForVideoDeletion(true);

        // Filter users from the user management screen's user list
        let filtered = [...users];

        // Filter by hospitals
        if (hasHospitalFilter) {
            filtered = filtered.filter(user => {
                const hospital = String(user['병원'] || user['병원명'] || user['hospital'] || '').trim();
                return hospital && selectedVideoFilterHospitals.has(hospital);
            });
        }

        // Filter by positions (F2 selection also matches F2D, F2C, FCD)
        if (hasPositionFilter) {
            const f2Variants = ['F2', 'F2D', 'F2C', 'FCD'];
            const hasF2 = selectedVideoFilterPositions.has('F2');
            filtered = filtered.filter(user => {
                const position = String(user['직위'] || user['position'] || '').trim();
                if (!position) return false;
                if (selectedVideoFilterPositions.has(position)) return true;
                if (hasF2 && f2Variants.includes(position.toUpperCase())) return true;
                return false;
            });
        }

        // Filter by name
        if (hasNameFilter) {
            const nameLower = videoFilterNameInput.trim().toLowerCase();
            filtered = filtered.filter(user => {
                const userName = (user['이름'] || user['성명'] || user['name'] || '').toString().toLowerCase();
                return userName.includes(nameLower);
            });
        }

        setFilteredUsersForVideoDeletion(filtered);
        setLoadingFilteredUsersForVideoDeletion(false);
    }, [showVideoDeletionModal, selectedVideoFilterHospitals, selectedVideoFilterPositions, videoFilterNameInput, users]);

    const handleLogFilterHospitalChange = (hospital: string) => {
        const newSelected = new Set(selectedLogFilterHospitals);
        if (newSelected.has(hospital)) {
            newSelected.delete(hospital);
        } else {
            newSelected.add(hospital);
        }
        setSelectedLogFilterHospitals(newSelected);
        // Update "all" checkbox state for hospitals
        if (newSelected.size === logFilterHospitals.length && logFilterHospitals.length > 0) {
            setSelectAllLogFilterHospitals(true);
        } else {
            setSelectAllLogFilterHospitals(false);
        }
    };

    const handleLogFilterPositionChange = (position: string) => {
        const newSelected = new Set(selectedLogFilterPositions);
        if (newSelected.has(position)) {
            newSelected.delete(position);
        } else {
            newSelected.add(position);
        }
        setSelectedLogFilterPositions(newSelected);
        // Update "all" checkbox state for positions
        if (newSelected.size === logFilterPositions.length && logFilterPositions.length > 0) {
            setSelectAllLogFilterPositions(true);
        } else {
            setSelectAllLogFilterPositions(false);
        }
    };

    const handleLogDeletionConfirm = async () => {
        if (logDeleteLoading || filteredUsersForLogDeletion.length === 0) return;
        const label = '선택한 ' + filteredUsersForLogDeletion.length + '명의 기록';
        if (!window.confirm(label + '을 ZIP 두 개로 백업하고 확인된 원본을 삭제하시겠습니까?')) return;
        setLogDeleteLoading(true);
        try {
            const response = await authenticatedFetch('/api/admin/delete-logs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'backup-and-delete',
                    scope: 'selected',
                    users: filteredUsersForLogDeletion,
                    extraPositions: [...selectedLogFilterPositions].filter(position => position === 'F2'),
                }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || '로그 백업 및 삭제를 완료하지 못했습니다.');
            setShowLogDeletionModal(false);
            const paths = data.archives.map((archive: { path: string }) => archive.path).join('\n');
            alert('ZIP 저장 및 확인 완료\n' + paths + '\n\n삭제 · log ' + data.deleted.log + ' · EGD ' +
                data.deleted.egd + ' · 시청 ' + data.deleted.watchTime + ' · EMT-L ' + data.deleted.emtL +
                '\n변경 또는 이미 없음 ' + data.changedOrMissing + ' · 실패 ' + data.failed + ' · 분석 진행 중 보존 ' + data.emtLInProgressRetained);
        } catch (error) {
            alert(error instanceof Error ? error.message : '로그 백업 및 삭제 중 오류가 발생했습니다.');
        } finally {
            setLogDeleteLoading(false);
        }
    };

    const handleLogDelete = () => {
        setShowLogDeletionModal(true);
        setSelectedLogFilterHospitals(new Set());
        setSelectedLogFilterPositions(new Set());
        setLogFilterNameInput('');
        setSelectAllLogFilter(false);
        setSelectAllLogFilterHospitals(false);
        setSelectAllLogFilterPositions(false);
    };


    // Video deletion handlers
    const handleVideoDelete = () => {
        setShowVideoDeletionModal(true);
        setSelectedVideoFilterHospitals(new Set());
        setSelectedVideoFilterPositions(new Set());
        setVideoFilterNameInput('');
        setSelectAllVideoFilter(false);
        setSelectAllVideoFilterHospitals(false);
        setSelectAllVideoFilterPositions(false);
    };

    const handleVideoFilterHospitalChange = (hospital: string) => {
        const newSelected = new Set(selectedVideoFilterHospitals);
        if (newSelected.has(hospital)) {
            newSelected.delete(hospital);
        } else {
            newSelected.add(hospital);
        }
        setSelectedVideoFilterHospitals(newSelected);
        // Update "all" checkbox state for hospitals
        if (newSelected.size === videoFilterHospitals.length && videoFilterHospitals.length > 0) {
            setSelectAllVideoFilterHospitals(true);
        } else {
            setSelectAllVideoFilterHospitals(false);
        }
    };

    const handleVideoFilterPositionChange = (position: string) => {
        const newSelected = new Set(selectedVideoFilterPositions);
        if (newSelected.has(position)) {
            newSelected.delete(position);
        } else {
            newSelected.add(position);
        }
        setSelectedVideoFilterPositions(newSelected);
        // Update "all" checkbox state for positions
        if (newSelected.size === videoFilterPositions.length && videoFilterPositions.length > 0) {
            setSelectAllVideoFilterPositions(true);
        } else {
            setSelectAllVideoFilterPositions(false);
        }
    };

    const handleVideoDeletionConfirm = async () => {
        if (filteredUsersForVideoDeletion.length === 0) {
            alert('삭제할 사용자가 없습니다. 필터를 선택해주세요.');
            return;
        }

        const confirmed = window.confirm(
            `선택된 ${filteredUsersForVideoDeletion.length}명의 사용자의 제출 동영상을 삭제하시겠습니까?\n\n이 작업은 되돌릴 수 없습니다.`
        );

        if (!confirmed) {
            return;
        }

        setShowVideoDeletionModal(false);
        setVideoDeleteLoading(true);

        try {
            const response = await authenticatedFetch('/api/admin/delete-submitted-videos', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    action: 'delete',
                    users: filteredUsersForVideoDeletion,
                }),
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || '제출 동영상 삭제 중 오류가 발생했습니다.');
            }

            alert(`✅ 제출 동영상 삭제 완료: ${data.deletedCount || 0}개 파일이 삭제되었습니다.`);

            // Reset filter state
            setSelectedVideoFilterHospitals(new Set());
            setSelectedVideoFilterPositions(new Set());
            setVideoFilterNameInput('');
            setSelectAllVideoFilterHospitals(false);
            setSelectAllVideoFilterPositions(false);
            setFilteredUsersForVideoDeletion([]);
        } catch (error) {
            console.error('Error deleting submitted videos:', error);
            alert(`❌ 오류 발생: ${getErrorDetails(error).message || '제출 동영상 삭제 중 오류가 발생했습니다.'}`);
        } finally {
            setVideoDeleteLoading(false);
        }
    };

    // Filtered users in email modal (by hospital/position)
    const emailFilteredUsers = useMemo(() => {
        return users.filter(user => {
            const hospital = String(user['병원'] || user['병원명'] || user['hospital'] || '').trim();
            const position = String(user['직위'] || user['직책'] || user['position'] || '').trim();
            const matchHospital = selectedEmailHospitals.size === 0 || (hospital && selectedEmailHospitals.has(hospital));
            const matchPosition = selectedEmailPositions.size === 0 || (position && selectedEmailPositions.has(position));
            return matchHospital && matchPosition;
        });
    }, [users, selectedEmailHospitals, selectedEmailPositions]);

    // Email feature handlers
    const handleEmailClick = () => {
        setSelectedEmailHospitals(new Set());
        setSelectedEmailPositions(new Set());
        setSelectAllEmailHospitals(false);
        setSelectAllEmailPositions(false);
        setShowEmailModal(true);
        // Default: select all users
        const allUserIds = new Set(users.map(u => u._id));
        setSelectedEmailUsers(allUserIds);
    };

    const handleEmailUserToggle = (userId: string) => {
        const newSelected = new Set(selectedEmailUsers);
        if (newSelected.has(userId)) {
            newSelected.delete(userId);
        } else {
            newSelected.add(userId);
        }
        setSelectedEmailUsers(newSelected);
    };

    const handleSelectAllEmailToggle = () => {
        const allFilteredSelected = emailFilteredUsers.length > 0 && emailFilteredUsers.every(u => selectedEmailUsers.has(u._id));
        if (allFilteredSelected) {
            const toRemove = new Set(emailFilteredUsers.map(u => u._id));
            const newSelected = new Set(selectedEmailUsers);
            toRemove.forEach(id => newSelected.delete(id));
            setSelectedEmailUsers(newSelected);
        } else {
            const newSelected = new Set(selectedEmailUsers);
            emailFilteredUsers.forEach(u => newSelected.add(u._id));
            setSelectedEmailUsers(newSelected);
        }
    };

    // Calculate Gmail URL dynamically
    const gmailUrl = useMemo(() => {
        if (selectedEmailUsers.size === 0) return '#';

        const selectedUsersList = users.filter(u => selectedEmailUsers.has(u._id));
        const emails = selectedUsersList
            .map(u => u['이메일'] || u['email'] || u['Email'] || u['EMAIL'])
            .filter(email => typeof email === 'string' && email.includes('@'))
            .join(',');

        if (!emails) return '#';

        return `https://mail.google.com/mail/?view=cm&fs=1&bcc=${encodeURIComponent(emails)}`;
    }, [selectedEmailUsers, users]);

    const handleCopyEmails = () => {
        if (selectedEmailUsers.size === 0) {
            alert('복사할 사용자를 선택해주세요.');
            return;
        }

        const selectedUsersList = users.filter(u => selectedEmailUsers.has(u._id));
        const emails = selectedUsersList
            .map(u => u['이메일'] || u['email'] || u['Email'] || u['EMAIL'])
            .filter(email => typeof email === 'string' && email.includes('@'))
            .join(', ');

        if (!emails) {
            alert('선택된 사용자 중 유효한 이메일이 없습니다.');
            return;
        }

        navigator.clipboard.writeText(emails).then(() => {
            alert('이메일 주소가 클립보드에 복사되었습니다.');
        }).catch(err => {
            console.error('Failed to copy emails:', err);
            alert('이메일 복사에 실패했습니다.');
        });
    };

    // Admin management handlers
    const loadAdmins = async () => {
        setLoadingAdmins(true);
        try {
            const response = await authenticatedFetch('/api/admin/admins');
            if (response.ok) {
                const data = await response.json();
                setAdmins(data.entries ?? []);
                setProtectedEmails((data.entries ?? []).map((entry: AdministratorEntry) => entry.email));
            } else {
                alert('관리자 목록을 불러오는데 실패했습니다.');
            }
        } catch (error) {
            console.error('Error loading admins:', error);
            alert('관리자 목록을 불러오는데 실패했습니다.');
        } finally {
            setLoadingAdmins(false);
        }
    };

    const handleShowAdminModal = () => {
        setShowAdminModal(true);
        loadAdmins();
    };

    const handleAddAdmin = async () => {
        if (!canManageAdmins || loadingAdmins || addingAdmin || removingAdmin) return;
        const email = newAdminEmail.trim();
        if (!email || admins.length >= 2) return;
        if (!confirm(`${email}님을 관리자로 임명하시겠습니까?`)) return;
        setAddingAdmin(true);
        try {
            const response = await authenticatedFetch('/api/admin/admins', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || '관리자 임명에 실패했습니다.');
            setNewAdminEmail('');
            setAdmins(data.entries);
            setProtectedEmails(data.entries.map((entry: AdministratorEntry) => entry.email));
        } catch (error) {
            alert(getErrorDetails(error).message || '관리자 임명에 실패했습니다.');
            await loadAdmins();
        } finally { setAddingAdmin(false); }
    };

    const handleRemoveAdmin = async (email: string) => {
        if (!canManageAdmins || loadingAdmins || addingAdmin || removingAdmin || admins.length <= 1) return;
        const self = email === user?.email?.trim().toLowerCase();
        if (!confirm(self ? '본인의 관리자 권한을 해제하고 일반 사용자로 돌아가시겠습니까?' : `${email}님의 관리자 권한을 해제하시겠습니까? 해제 후 일반 사용자로 변경됩니다.`)) return;
        setRemovingAdmin(email);
        try {
            const response = await authenticatedFetch('/api/admin/admins', {
                method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || '관리자 해촉에 실패했습니다.');
            setAdmins(data.entries);
            setProtectedEmails(data.entries.map((entry: AdministratorEntry) => entry.email));
            if (self) {
                setShowAdminModal(false);
                await refreshRole();
            }
        } catch (error) {
            alert(getErrorDetails(error).message || '관리자 해촉에 실패했습니다.');
            await loadAdmins();
        } finally { setRemovingAdmin(null); }
    };

    const openDuplicatePreview = () => {
        const candidates = users.filter(user => !hasRosterEmailMatching(user, email => protectedEmails.includes(email.toLowerCase())));
        setDuplicatePreview({ collection: rosterCollection, groups: getRosterDuplicateGroups(candidates) });
    };

    const confirmDuplicateDeletion = async () => {
        if (!duplicatePreview || !duplicateCount || deletingDuplicates) return;
        const userIds = duplicatePreview.groups.flatMap(group => group.remove.map(user => user._id));
        setDeletingDuplicates(true);
        try {
            const response = await authenticatedFetch('/api/admin/patients/batch-delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    collection: duplicatePreview.collection,
                    userIds,
                    duplicateKeepIds: duplicatePreview.groups.map(group => group.keep._id),
                }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || '중복 기록을 삭제하지 못했습니다.');
            handleUsersDeleted(data.deletedIds);
            setDuplicatePreview(null);
            setDuplicateMessage('✅ 중복 명단 기록 ' + data.deleted + '개를 삭제했습니다.');
        } catch (error) {
            alert(error instanceof Error ? error.message : '중복 기록을 삭제하지 못했습니다.');
        } finally {
            setDeletingDuplicates(false);
        }
    };

    if (initialLoading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
                    <p className="mt-4 text-gray-600">사용자 데이터를 불러오는 중...</p>
                </div>
            </div>
        );
    }

    const yearSelector = <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-gray-800">
            교육연도
            <select aria-label="교육연도" title="현재 명단 또는 교육연도별 전체 사용자 이력을 조회합니다. 보관 명단은 읽기 전용입니다."
                value={historyCycleId} onChange={event => { setHistoryCycleId(event.target.value); setEntry(null); }}
                className="w-[155px] rounded-lg border border-gray-300 bg-white px-2 py-2">
                <option value="">현재 명단 관리</option>
                {historyCycles.map(cycle => <option key={cycle.cycleId} value={cycle.cycleId}>{cycle.year}년도 {cycle.archived ? '보관 명단' : '진행 중 이력'}</option>)}
            </select>
        </label>;

    const rosterSearch = <div className="ml-auto flex items-center space-x-2">
            <div className="relative">
                <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                        setSearchQuery(e.target.value);
                        // Clear active search when input is cleared
                        if (!e.target.value.trim()) {
                            setActiveSearchQuery('');
                        }
                    }}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="이름:홍길동, 병원:서울대, 이메일:test@example.com 또는 전체 검색"
                    className="pl-4 pr-10 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent w-[min(512px,70vw)] text-gray-900"
                />
                <button
                    onClick={handleSearch}
                    className="absolute right-2 top-1/2 transform -translate-y-1/2 text-gray-500 hover:text-gray-700 transition"
                    title="입력한 이름·병원·이메일 등으로 사용자 표를 검색합니다."
                >
                    <Search className="w-5 h-5" />
                </button>
            </div>
            {activeSearchQuery && (
                <span className="text-sm text-gray-900">
                    검색 결과: {filteredUsers.length}명
                </span>
            )}
        </div>;

    if (historyCycleId) return <div>
        <h1 className="mb-2 text-[18px] leading-6 font-bold text-gray-900">사용자 관리</h1>
        <div className="mb-2 flex justify-end">{yearSelector}</div>
        {historyError && <p role="alert" className="mb-2 text-sm text-red-700">{historyError}</p>}
        {historyLoading ? <p role="status" className="p-4 text-gray-600">연도별 명단을 불러오는 중…</p> : !historyError && <>
            <p className="mb-3 text-sm text-gray-700">전체 {historyUsers.length}행 · 조회 전용 (삭제된 사용자 포함)</p>
            <div className="rounded-lg bg-white shadow"><AdminUserTable key={historyCycleId} users={historyUsers} collection={rosterCollection} onUsersDeleted={() => {}} readOnly /></div>
        </>}
    </div>;

    return (
        <div>
            <h1 className="text-[18px] leading-6 font-bold text-gray-900 mb-2">사용자 관리</h1>

            {/* Duplicate Message */}
            {duplicateMessage && (
                <div className={`mb-4 p-4 rounded-lg ${duplicateMessage.includes('✅')
                    ? 'bg-green-50 border border-green-200 text-green-800'
                    : 'bg-red-50 border border-red-200 text-red-800'
                    }`}>
                    <p className="font-medium">{duplicateMessage}</p>
                </div>
            )}

            {showArchive&&<div role="dialog" aria-modal="true" aria-label="이전 기록 조회" className="fixed inset-0 z-[100] overflow-auto bg-white p-6">
                <div className="mb-4 flex justify-end"><button type="button" title="이전 기록 조회를 닫고 사용자 관리로 돌아갑니다." aria-label="이전 기록 조회 종결" onClick={()=>setShowArchive(false)} className="rounded border p-2">종결 ✕</button></div><BackupArchivePanel/>
            </div>}
            {/* File Upload Button and Controls */}
            <div className="mb-2 flex items-start justify-between gap-2 text-sm">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                <label
                    htmlFor="excel-upload"
                    className="inline-flex items-center space-x-1.5 bg-blue-500 text-white px-2 py-2 rounded-lg hover:bg-blue-400 transition cursor-pointer disabled:opacity-50 disabled:bg-blue-200 disabled:text-blue-400"
                    title="엑셀 첫 번째 시트의 새 사용자를 현재 명단에 추가하고 새 행을 Firebase Auth에 등록합니다. 기존 이메일은 건너뜁니다."
                >
                    <Upload className="w-4 h-4" />
                    <span>{loading ? '파일 처리 중...' : '사용자 등록'}</span>
                </label>
                <input
                    id="excel-upload"
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={handleFileUpload}
                    disabled={loading || authSyncLoading}
                    className="hidden"
                />
                <button title="한 명의 명단을 입력해 저장하고 Firebase Auth에도 등록합니다." type="button" disabled={loading || authSyncLoading} onClick={() => { setEntryError(''); setEntry({ initial: {} }); }}
                    className="rounded-lg border border-gray-300 px-2 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-50">
                    사용자 한 줄 추가
                </button>
                <button title="현재 명단을 기준으로 이메일 계정을 신규 등록·갱신하고 명단 밖의 계정을 삭제합니다. 관리자 계정은 보호됩니다." type="button" disabled={loading || authSyncLoading || !rosterLoaded} onClick={() => synchronizeAuth('manual')}
                    className="rounded-lg bg-blue-600 px-2 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                    {authSyncLoading ? '미러링 중…' : '사용자 정보 미러링'}
                </button>
                        <>
                        <button
                            onClick={handleEmailClick}
                            disabled={loading}
                            className="inline-flex items-center space-x-1.5 bg-blue-500 text-white px-2 py-2 rounded-lg hover:bg-blue-400 transition cursor-pointer disabled:opacity-50 disabled:bg-blue-200 disabled:text-blue-400"
                            title="받는 사람을 선택하고 이메일을 복사하거나 Gmail 작성 화면을 엽니다."
                        >
                            <Mail className="w-4 h-4" />
                            <span>메일 보내기</span>
                        </button>
                        <button
                            onClick={() => router.push('/admin/instructor-login-history')}
                            disabled={loading}
                            className="inline-flex items-center space-x-1.5 bg-green-500 text-white px-2 py-2 rounded-lg hover:bg-green-400 transition cursor-pointer disabled:opacity-50 disabled:bg-green-200 disabled:text-green-400"
                            title="교육자의 최근 한 달 로그인 이력과 접속 시간을 확인합니다."
                        >
                            <History className="w-4 h-4" />
                            <span>교육자 접속 현황</span>
                        </button>

                    </>
                            <button
                            onClick={handleShowAdminModal}
                            disabled={loading}
                            className="inline-flex items-center space-x-1.5 bg-purple-500 text-white px-2 py-2 rounded-lg hover:bg-purple-400 transition cursor-pointer disabled:opacity-50 disabled:bg-purple-200 disabled:text-purple-400"
                            title="관리자 목록을 확인합니다. 관리자 임명 및 해촉을 수행합니다."
                        >
                            <Shield className="w-4 h-4" />
                            <span>관리자 관리</span>
                        </button>
                        <div className="inline-flex max-w-full flex-wrap items-center gap-1">
                            <button type="button" title="교육주기별 검증된 PC 백업에서 리포트·완료 로그·시청·EMT/EMT-L 평가서를 읽기 전용으로 조회합니다." onClick={()=>setShowArchive(true)} className="whitespace-nowrap rounded-lg bg-slate-700 px-2 py-2 text-white">이전 기록 조회</button>
                            <a href="/submitted-video?from=admin" target="_blank" rel="noopener noreferrer" title="전체·센터·이름별 제출 영상을 조회합니다." className="whitespace-nowrap rounded-lg border px-2 py-2 text-blue-800">제출 영상 조회</a>
                            <button title="이메일·이름·병원·년도·직위가 모두 일치하는 중복 명단에서 보존할 행과 삭제할 행을 미리 보여줍니다."
                                type="button"
                                onClick={openDuplicatePreview}
                                className="whitespace-nowrap rounded-lg border border-gray-300 px-2 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50"
                            >
                                중복 미리보기
                            </button>
                        </div>

                </div>
                {yearSelector}
            </div>
            {historyError && <p role="alert" className="mb-2 text-sm text-red-700">{historyError}</p>}
            <div className="mb-2 flex flex-wrap items-center justify-end gap-2">
                {users.length > 0 && rosterSearch}
                <span title="현재 표에 저장된 전체 명단 행 수입니다." className="shrink-0 whitespace-nowrap rounded-lg bg-blue-100 px-3 py-2 text-sm font-medium text-blue-800">등록 사용자 {users.length}명</span>
            </div>

            {syncNotice && <p role="status" className="mb-4 rounded-lg border bg-white p-3 text-sm text-gray-800">{syncNotice}</p>}
            {syncFailures.rows.length > 0 && (
                <section className="mb-4 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <ul className="max-h-36 overflow-y-auto text-sm text-gray-900">
                        {syncFailures.rows.map(row => <li key={row.id}>{row.email || row.id} · {row.reason}</li>)}
                    </ul>
                    <button title="Auth 등록에 실패한 명단 행만 다시 등록합니다." type="button" disabled={loading || authSyncLoading} onClick={() => synchronizeAuth('retry')}
                        className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50">
                        실패한 {syncFailures.rows.length}행만 다시 등록
                    </button>
                </section>
            )}
            {entry && (
                <RosterEntryForm key={entry.id ?? 'new'} initial={entry.initial} editing={Boolean(entry.id)} protectedAccount={entry.protectedAccount}
                    busy={loading} error={entryError} onCancel={() => setEntry(null)} onSubmit={submitRosterEntry} />
            )}

            {users.length > 0 && (
                <details className="mb-4 rounded-lg border border-gray-200 bg-gray-50 p-3">
                    <summary title="교육주기 중 선택한 교육생의 기록이나 제출 영상을 정리하는 기능을 엽니다."
                        className="cursor-pointer text-sm font-medium text-gray-800">
                        선택 교육생 자료 정리
                    </summary>
                    <p className="mt-2 text-sm text-gray-700">전체 교육주기 종료 시에는 왼쪽의 교육주기 초기화를 이용하세요.</p>
                    <div className="mt-3 flex flex-wrap gap-3">
                        <button type="button" title="병원·직위·이름으로 선택한 학습자의 로그와 시청 기록 등을 ZIP으로 백업하고 검증 후 삭제합니다."
                            disabled={logDeleteLoading || loading} onClick={handleLogDelete}
                            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-100 disabled:opacity-50">
                            {logDeleteLoading ? '백업 및 삭제 중…' : '선택 로그 백업·삭제'}
                        </button>
                        <button type="button" title="선택한 학습자의 제출 동영상과 분석 시각화 영상만 삭제합니다."
                            disabled={videoDeleteLoading || loading} onClick={handleVideoDelete}
                            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-900 hover:bg-gray-100 disabled:opacity-50">
                            {videoDeleteLoading ? '처리 중…' : '선택 제출 동영상 삭제'}
                        </button>
                    </div>
                </details>
            )}

            {/* User Table */}
            <div className="bg-white rounded-lg shadow">
                <AdminUserTable key={rosterCollection} users={filteredUsers} collection={rosterCollection} onUsersDeleted={handleUsersDeleted} onEditUser={editRosterUser} protectedEmails={protectedEmails} />
            </div>



            {duplicatePreview && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                    <section role="dialog" aria-modal="true" aria-labelledby="duplicate-preview-title"
                        className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-lg bg-white shadow-xl">
                        <h2 id="duplicate-preview-title" className="border-b px-6 py-4 text-xl font-semibold text-gray-900">중복 명단 미리보기</h2>
                        <div className="space-y-3 overflow-y-auto p-6 text-sm text-gray-900">
                            {duplicateCount === 0 && <p>삭제할 중복 기록이 없습니다.</p>}
                            {duplicatePreview.groups.map(({ keep, remove }) => (
                                <section key={keep._id} className="rounded-lg border border-gray-200 p-3">
                                    <h3 className="font-semibold">{String(keep['이름'] || keep['성명'] || keep.name || '')} · {getRosterEmail(keep)}</h3>
                                    <p className="mt-1 text-gray-600">{String(keep['병원'] || keep['병원명'] || keep.hospital || '')} · {String(keep['직위'] || keep['직책'] || keep.position || '')} · {String(keep['년도'] ?? keep['연도'] ?? keep.year ?? '')}</p>
                                    <p className="mt-2">보존 <code>{keep._id}</code></p>
                                    <ul className="text-red-700">
                                        {remove.map(row => <li key={row._id}>삭제 예정 <code>{row._id}</code></li>)}
                                    </ul>
                                </section>
                            ))}
                        </div>
                        <div className="flex justify-end gap-3 border-t px-6 py-4">
                            <button title="중복 미리보기를 닫습니다." type="button" disabled={deletingDuplicates} onClick={() => setDuplicatePreview(null)}
                                className="rounded-lg border px-4 py-2 text-gray-900">닫기</button>
                            {duplicateCount > 0 && (
                                <button title="미리보기에서 확인한 중복 행을 명단에서 삭제합니다." type="button" disabled={deletingDuplicates} onClick={confirmDuplicateDeletion}
                                    className="rounded-lg bg-red-600 px-4 py-2 text-white disabled:opacity-50">
                                    {deletingDuplicates ? '삭제 중…' : '확인한 중복 ' + duplicateCount + '개 삭제'}
                                </button>
                            )}
                        </div>
                    </section>
                </div>
            )}

            {/* Email Selection Modal */}
            {showEmailModal && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
                        <div className="p-6 border-b border-gray-200 flex justify-between items-center">
                            <h2 className="text-xl font-bold text-gray-900">메일 발송 대상 선택</h2>
                            <button title="이메일 받는 사람 선택 창을 닫습니다."
                                onClick={() => setShowEmailModal(false)}
                                className="text-gray-500 hover:text-gray-700"
                            >
                                <X className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1">
                            {/* 병원 선택 */}
                            <div className="border border-gray-300 rounded-lg p-4 mb-4">
                                <h3 className="text-sm font-semibold text-gray-900 mb-3">병원</h3>
                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
                                    <label className="flex items-center space-x-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={selectAllEmailHospitals}
                                            onChange={(e) => {
                                                setSelectAllEmailHospitals(e.target.checked);
                                                if (!e.target.checked) {
                                                    setSelectedEmailHospitals(new Set());
                                                }
                                            }}
                                            className="w-4 h-4 text-indigo-600 border-gray-300 rounded focus:ring-indigo-500"
                                        />
                                        <span className="text-gray-700 text-sm">전체</span>
                                    </label>
                                    {emailModalHospitals.map((hospital) => (
                                        <label key={hospital} className="flex items-center space-x-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={selectedEmailHospitals.has(hospital)}
                                                onChange={() => {
                                                    const next = new Set(selectedEmailHospitals);
                                                    if (next.has(hospital)) next.delete(hospital);
                                                    else next.add(hospital);
                                                    setSelectedEmailHospitals(next);
                                                    if (next.size === emailModalHospitals.length) setSelectAllEmailHospitals(true);
                                                    else setSelectAllEmailHospitals(false);
                                                }}
                                                className="w-4 h-4 text-indigo-600 border-gray-300 rounded focus:ring-indigo-500"
                                            />
                                            <span className="text-gray-700 text-sm truncate" title={hospital}>{hospital}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* 직위 선택 */}
                            <div className="border border-gray-300 rounded-lg p-4 mb-4">
                                <h3 className="text-sm font-semibold text-gray-900 mb-3">직위</h3>
                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
                                    <label className="flex items-center space-x-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={selectAllEmailPositions}
                                            onChange={(e) => {
                                                setSelectAllEmailPositions(e.target.checked);
                                                if (!e.target.checked) {
                                                    setSelectedEmailPositions(new Set());
                                                }
                                            }}
                                            className="w-4 h-4 text-indigo-600 border-gray-300 rounded focus:ring-indigo-500"
                                        />
                                        <span className="text-gray-700 text-sm">전체</span>
                                    </label>
                                    {emailModalPositions.map((position) => (
                                        <label key={position} className="flex items-center space-x-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={selectedEmailPositions.has(position)}
                                                onChange={() => {
                                                    const next = new Set(selectedEmailPositions);
                                                    if (next.has(position)) next.delete(position);
                                                    else next.add(position);
                                                    setSelectedEmailPositions(next);
                                                    if (next.size === emailModalPositions.length) setSelectAllEmailPositions(true);
                                                    else setSelectAllEmailPositions(false);
                                                }}
                                                className="w-4 h-4 text-indigo-600 border-gray-300 rounded focus:ring-indigo-500"
                                            />
                                            <span className="text-gray-700 text-sm">{position}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            <div className="mb-4 flex items-center justify-between">
                                <label className="flex items-center space-x-2 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={emailFilteredUsers.length > 0 && emailFilteredUsers.every(u => selectedEmailUsers.has(u._id))}
                                        onChange={handleSelectAllEmailToggle}
                                        className="w-5 h-5 text-indigo-600 rounded focus:ring-indigo-500"
                                    />
                                    <span className="font-medium text-gray-700">전체 선택 ({emailFilteredUsers.length}명)</span>
                                </label>
                                <span className="text-sm text-gray-500">
                                    선택됨: {selectedEmailUsers.size}명
                                </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mb-6">
                                {emailFilteredUsers.map((user) => {
                                    const name = String(user['이름'] || user['성명'] || '이름 없음');
                                    const email = String(user['이메일'] || user['email'] || user['Email'] || user['EMAIL'] || '이메일 없음');
                                    const isSelected = selectedEmailUsers.has(user._id);

                                    return (
                                        <label
                                            key={user._id}
                                            className={`flex items-start space-x-3 p-3 rounded-lg border cursor-pointer transition ${isSelected
                                                ? 'border-indigo-500 bg-indigo-50'
                                                : 'border-gray-200 hover:bg-gray-50'
                                                }`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={isSelected}
                                                onChange={() => handleEmailUserToggle(user._id)}
                                                className="mt-1 w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 flex-shrink-0"
                                            />
                                            <div className="overflow-hidden">
                                                <div className="font-medium text-gray-900 truncate">{name}</div>
                                                <div className="text-sm text-gray-500 truncate" title={email}>{email}</div>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>

                            <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
                                <h3 className="text-sm font-semibold text-gray-700 mb-2">최종 선택된 사용자 (현재 보기 기준 {emailFilteredUsers.filter(u => selectedEmailUsers.has(u._id)).length}명)</h3>
                                <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
                                    {emailFilteredUsers.filter(u => selectedEmailUsers.has(u._id)).length > 0 ? (
                                        emailFilteredUsers
                                            .filter(u => selectedEmailUsers.has(u._id))
                                            .map(u => (
                                                <span
                                                    key={u._id}
                                                    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-100 text-indigo-800"
                                                >
                                                    {String(u['이름'] || u['성명'] || '')}
                                                </span>
                                            ))
                                    ) : (
                                        <span className="text-sm text-gray-500 italic">선택된 사용자가 없습니다.</span>
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="p-6 border-t border-gray-200 flex justify-end space-x-3 bg-gray-50 rounded-b-lg">
                            <button title="이메일 작성 준비를 취소하고 창을 닫습니다."
                                onClick={() => setShowEmailModal(false)}
                                className="px-4 py-2 bg-white border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 font-medium transition"
                            >
                                취소
                            </button>
                            <button title="선택한 사용자의 이메일 주소를 클립보드에 복사합니다."
                                onClick={handleCopyEmails}
                                disabled={selectedEmailUsers.size === 0}
                                className={`flex items-center space-x-2 px-4 py-2 rounded-lg border border-gray-300 font-medium transition ${selectedEmailUsers.size === 0
                                    ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                                    : 'bg-white text-gray-700 hover:bg-gray-50'
                                    }`}
                            >
                                <Copy className="w-4 h-4" />
                                <span>이메일 복사</span>
                            </button>
                            <a
                                href={gmailUrl}
                                title="선택한 이메일 주소로 Gmail 작성 화면을 엽니다. 보낼 내용을 작성하고 직접 발송합니다."
                                aria-disabled={selectedEmailUsers.size === 0 || gmailUrl === '#'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`flex items-center space-x-2 px-6 py-2 rounded-lg font-medium transition ${selectedEmailUsers.size === 0 || gmailUrl === '#'
                                    ? 'bg-sky-50 text-sky-300 cursor-not-allowed'
                                    : 'bg-sky-200 text-sky-900 hover:bg-sky-300 shadow-sm'
                                    }`}
                                onClick={(e) => {
                                    if (selectedEmailUsers.size === 0 || gmailUrl === '#') {
                                        e.preventDefault();
                                    }
                                }}
                            >
                                <Mail className="w-4 h-4" />
                                <span>Gmail 이용</span>
                            </a>
                        </div>
                    </div>
                </div>
            )}
            {/* Video Deletion Filter Modal */}
            {showVideoDeletionModal && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
                        <div className="p-6 border-b border-gray-200 flex justify-between items-center">
                            <h2 className="text-xl font-bold text-gray-900">선택 제출 동영상 삭제 대상</h2>
                            <button title="선택 제출 동영상 삭제 창을 닫습니다."
                                onClick={() => setShowVideoDeletionModal(false)}
                                className="text-gray-500 hover:text-gray-700"
                            >
                                <X className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1">
                            {/* All checkbox at the top */}
                            <div className="mb-4 pb-4 border-b border-gray-300">
                                <label className="flex items-center space-x-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={selectAllVideoFilter}
                                        onChange={(e) => {
                                            setSelectAllVideoFilter(e.target.checked);
                                            if (!e.target.checked) {
                                                setSelectedVideoFilterHospitals(new Set());
                                                setSelectedVideoFilterPositions(new Set());
                                                setSelectAllVideoFilterHospitals(false);
                                                setSelectAllVideoFilterPositions(false);
                                            }
                                        }}
                                        className="w-5 h-5 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                    />
                                    <span className="text-gray-900 font-semibold text-lg">all</span>
                                </label>
                            </div>

                            {/* 병원 선택 */}
                            <div className="border border-gray-300 rounded-lg p-4 mb-4">
                                <h3 className="text-lg font-semibold text-gray-900 mb-3">병원</h3>
                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                                    <label className="flex items-center space-x-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={selectAllVideoFilterHospitals}
                                            onChange={(e) => {
                                                setSelectAllVideoFilterHospitals(e.target.checked);
                                                if (!e.target.checked) {
                                                    setSelectedVideoFilterHospitals(new Set());
                                                }
                                            }}
                                            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                        />
                                        <span className="text-gray-700">all</span>
                                    </label>
                                    {videoFilterHospitals.map((hospital) => (
                                        <label key={hospital} className="flex items-center space-x-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={selectedVideoFilterHospitals.has(hospital)}
                                                onChange={() => handleVideoFilterHospitalChange(hospital)}
                                                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                            />
                                            <span className="text-gray-700">{hospital}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* 직위 선택 */}
                            <div className="border border-gray-300 rounded-lg p-4 mb-4">
                                <h3 className="text-lg font-semibold text-gray-900 mb-3">직위</h3>
                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                                    <label className="flex items-center space-x-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={selectAllVideoFilterPositions}
                                            onChange={(e) => {
                                                setSelectAllVideoFilterPositions(e.target.checked);
                                                if (!e.target.checked) {
                                                    setSelectedVideoFilterPositions(new Set());
                                                }
                                            }}
                                            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                        />
                                        <span className="text-gray-700">all</span>
                                    </label>
                                    {videoFilterPositions.map((position) => (
                                        <label key={position} className="flex items-center space-x-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={selectedVideoFilterPositions.has(position)}
                                                onChange={() => handleVideoFilterPositionChange(position)}
                                                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                            />
                                            <span className="text-gray-700">{position}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* 이름 입력 */}
                            <div className="border border-gray-300 rounded-lg p-4 mb-4">
                                <h3 className="text-lg font-semibold text-gray-900 mb-3">이름</h3>
                                <input
                                    type="text"
                                    value={videoFilterNameInput}
                                    onChange={(e) => setVideoFilterNameInput(e.target.value)}
                                    placeholder="이름을 입력하세요"
                                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-gray-900"
                                />
                            </div>

                            {/* 선택된 사용자 목록 */}
                            <div className="border border-gray-300 rounded-lg p-4 bg-gray-50">
                                <h3 className="text-lg font-semibold text-gray-900 mb-3">
                                    삭제 대상 ({loadingFilteredUsersForVideoDeletion ? '로딩 중...' : filteredUsersForVideoDeletion.length}명)
                                </h3>
                                {loadingFilteredUsersForVideoDeletion ? (
                                    <div className="flex items-center justify-center py-8">
                                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                                    </div>
                                ) : filteredUsersForVideoDeletion.length > 0 ? (
                                    <div className="max-h-48 overflow-y-auto">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                            {filteredUsersForVideoDeletion.slice(0, 50).map((user, index) => (
                                                <div key={index} className="text-sm text-gray-700 p-2 bg-white rounded border">
                                                    {String(user.name || user['이름'] || user['성명'] || '')} ({String(user.hospital || user['병원'] || user['병원명'] || '')}) - {String(user.email || user['이메일'] || user['email'] || user['Email'] || user['EMAIL'] || '')}
                                                </div>
                                            ))}
                                        </div>
                                        {filteredUsersForVideoDeletion.length > 50 && (
                                            <p className="text-sm text-gray-500 mt-2">
                                                ... 외 {filteredUsersForVideoDeletion.length - 50}명
                                            </p>
                                        )}
                                    </div>
                                ) : (
                                    <p className="text-gray-500 text-center py-4">선택된 사용자가 없습니다.</p>
                                )}
                            </div>
                        </div>

                        <div className="p-6 border-t border-gray-200 flex justify-end space-x-3 bg-gray-50 rounded-b-lg">
                            <button title="제출 영상 삭제를 취소합니다."
                                onClick={() => setShowVideoDeletionModal(false)}
                                className="px-4 py-2 bg-white border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 font-medium transition"
                            >
                                취소
                            </button>
                            <button title="선택한 사용자의 제출 영상 삭제를 실행하기 전에 확인합니다."
                                onClick={handleVideoDeletionConfirm}
                                disabled={filteredUsersForVideoDeletion.length === 0 || videoDeleteLoading}
                                className={`px-6 py-2 rounded-lg font-medium transition ${filteredUsersForVideoDeletion.length === 0 || videoDeleteLoading
                                    ? 'bg-gray-400 text-white cursor-not-allowed'
                                    : 'bg-red-600 text-white hover:bg-red-700'
                                    }`}
                            >
                                {videoDeleteLoading ? '삭제 중...' : `삭제 (${filteredUsersForVideoDeletion.length}명)`}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Log Deletion Filter Modal */}
            {showLogDeletionModal && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col">
                        <div className="p-6 border-b border-gray-200 flex justify-between items-center">
                            <h2 className="text-xl font-bold text-gray-900">선택 로그 백업·삭제 대상</h2>
                            <button title="선택 로그 백업·삭제 창을 닫습니다."
                                onClick={() => setShowLogDeletionModal(false)}
                                className="text-gray-500 hover:text-gray-700"
                            >
                                <X className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1">
                            {/* All checkbox at the top */}
                            <div className="mb-4 pb-4 border-b border-gray-300">
                                <label className="flex items-center space-x-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={selectAllLogFilter}
                                        onChange={(e) => {
                                            setSelectAllLogFilter(e.target.checked);
                                            if (!e.target.checked) {
                                                setSelectedLogFilterHospitals(new Set());
                                                setSelectedLogFilterPositions(new Set());
                                                setSelectAllLogFilterHospitals(false);
                                                setSelectAllLogFilterPositions(false);
                                            }
                                        }}
                                        className="w-5 h-5 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                    />
                                    <span className="text-gray-900 font-semibold text-lg">all</span>
                                </label>
                            </div>

                            {/* 병원 선택 */}
                            <div className="border border-gray-300 rounded-lg p-4 mb-4">
                                <h3 className="text-lg font-semibold text-gray-900 mb-3">병원</h3>
                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                                    <label className="flex items-center space-x-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={selectAllLogFilterHospitals}
                                            onChange={(e) => {
                                                setSelectAllLogFilterHospitals(e.target.checked);
                                                if (!e.target.checked) {
                                                    setSelectedLogFilterHospitals(new Set());
                                                }
                                            }}
                                            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                        />
                                        <span className="text-gray-700">all</span>
                                    </label>
                                    {logFilterHospitals.map((hospital) => (
                                        <label key={hospital} className="flex items-center space-x-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={selectedLogFilterHospitals.has(hospital)}
                                                onChange={() => handleLogFilterHospitalChange(hospital)}
                                                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                            />
                                            <span className="text-gray-700">{hospital}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* 직위 선택 */}
                            <div className="border border-gray-300 rounded-lg p-4 mb-4">
                                <h3 className="text-lg font-semibold text-gray-900 mb-3">직위</h3>
                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                                    <label className="flex items-center space-x-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={selectAllLogFilterPositions}
                                            onChange={(e) => {
                                                setSelectAllLogFilterPositions(e.target.checked);
                                                if (!e.target.checked) {
                                                    setSelectedLogFilterPositions(new Set());
                                                }
                                            }}
                                            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                        />
                                        <span className="text-gray-700">all</span>
                                    </label>
                                    {logFilterPositions.map((position) => (
                                        <label key={position} className="flex items-center space-x-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={selectedLogFilterPositions.has(position)}
                                                onChange={() => handleLogFilterPositionChange(position)}
                                                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                            />
                                            <span className="text-gray-700">{position}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* 이름 입력 */}
                            <div className="border border-gray-300 rounded-lg p-4 mb-4">
                                <h3 className="text-lg font-semibold text-gray-900 mb-3">이름</h3>
                                <input
                                    type="text"
                                    value={logFilterNameInput}
                                    onChange={(e) => setLogFilterNameInput(e.target.value)}
                                    placeholder="이름을 입력하세요"
                                    className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-gray-900"
                                />
                            </div>

                            {/* 선택된 사용자 목록 */}
                            <div className="border border-gray-300 rounded-lg p-4 bg-gray-50">
                                <h3 className="text-lg font-semibold text-gray-900 mb-3">
                                    삭제 대상 ({loadingFilteredUsersForLogDeletion ? '로딩 중...' : filteredUsersForLogDeletion.length}명)
                                </h3>
                                {loadingFilteredUsersForLogDeletion ? (
                                    <div className="flex items-center justify-center py-8">
                                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
                                    </div>
                                ) : filteredUsersForLogDeletion.length > 0 ? (
                                    <div className="max-h-48 overflow-y-auto">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                            {filteredUsersForLogDeletion.slice(0, 50).map((user, index) => (
                                                <div key={index} className="text-sm text-gray-700 p-2 bg-white rounded border">
                                                    {String(user.name || user['이름'] || user['성명'] || '')} ({String(user.hospital || user['병원'] || user['병원명'] || '')}) - {String(user.email || user['이메일'] || user['email'] || user['Email'] || user['EMAIL'] || '')}
                                                </div>
                                            ))}
                                        </div>
                                        {filteredUsersForLogDeletion.length > 50 && (
                                            <p className="text-sm text-gray-500 mt-2">
                                                ... 외 {filteredUsersForLogDeletion.length - 50}명
                                            </p>
                                        )}
                                    </div>
                                ) : (
                                    <p className="text-gray-500 text-center py-4">선택된 사용자가 없습니다.</p>
                                )}
                            </div>
                        </div>

                        <div className="p-6 border-t border-gray-200 flex justify-end space-x-3 bg-gray-50 rounded-b-lg">
                            <button title="선택 로그 백업·삭제를 취소합니다."
                                onClick={() => setShowLogDeletionModal(false)}
                                className="px-4 py-2 bg-white border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 font-medium transition"
                            >
                                취소
                            </button>
                            <button title="선택한 사용자의 로그를 백업하고 검증한 뒤 삭제하는 작업을 확인합니다."
                                onClick={handleLogDeletionConfirm}
                                disabled={filteredUsersForLogDeletion.length === 0 || logDeleteLoading}
                                className={`px-6 py-2 rounded-lg font-medium transition ${filteredUsersForLogDeletion.length === 0 || logDeleteLoading
                                    ? 'bg-gray-400 text-white cursor-not-allowed'
                                    : 'bg-red-600 text-white hover:bg-red-700'
                                    }`}
                            >
                                {logDeleteLoading ? '처리 중…' : '선택한 ' + filteredUsersForLogDeletion.length + '명 백업 및 삭제'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Admin Management Modal */}
            {showAdminModal && (
                <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
                        <div className="p-6 border-b border-gray-200 flex justify-between items-center">
                            <h2 className="text-2xl font-bold text-gray-900">관리자 관리</h2>
                            <button title="관리자 관리 창을 닫습니다."
                                onClick={() => {
                                    setShowAdminModal(false);
                                    setNewAdminEmail('');
                                }}
                                className="text-gray-500 hover:text-gray-700"
                            >
                                <X className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1">
                            {canManageAdmins && (
                                <div className="mb-6">
                                    <h3 className="mb-3 text-lg font-semibold text-gray-900">관리자 임명</h3>
                                    <div className="flex gap-2">
                                        <input type="email" value={newAdminEmail} onChange={event => setNewAdminEmail(event.target.value)}
                                            placeholder="이메일 주소 입력" disabled={loadingAdmins || admins.length >= 2}
                                            className="min-w-0 flex-1 rounded-lg border border-gray-300 px-4 py-2 text-gray-900 disabled:bg-gray-100"
                                            onKeyDown={event => { if (event.key === 'Enter') void handleAddAdmin(); }} />
                                        <button type="button" title="등록된 사용자에게 관리자 권한을 부여합니다. 최대 두 명까지 임명할 수 있습니다."
                                            onClick={() => void handleAddAdmin()} disabled={loadingAdmins || addingAdmin || !!removingAdmin || admins.length >= 2 || !newAdminEmail.trim()}
                                            className="flex items-center gap-2 rounded-lg bg-purple-600 px-6 py-2 font-medium text-white hover:bg-purple-700 disabled:bg-gray-400">
                                            <UserPlus className="h-5 w-5" /> {addingAdmin ? '임명 중…' : '임명'}
                                        </button>
                                    </div>
                                    <p className="mt-2 text-sm text-gray-600">
                                        {admins.length >= 2 ? '관리자 정원이 찼습니다. 새 관리자를 임명하려면 기존 관리자 한 명을 먼저 해촉하세요.' : 'Firebase Authentication에 등록된 활성 계정만 임명할 수 있습니다. 관리자는 최대 2명입니다.'}
                                    </p>
                                </div>
                            )}
                            <h3 className="mb-3 text-lg font-semibold text-gray-900">관리자 목록 <span className="text-sm font-normal text-purple-700">{admins.length}/2명</span></h3>
                            {loadingAdmins ? <div className="flex items-center justify-center py-8"><div className="h-8 w-8 animate-spin rounded-full border-b-2 border-purple-600" /></div>
                                : admins.length === 0 ? <p className="py-8 text-center text-gray-500">관리자 목록을 확인할 수 없습니다.</p>
                                : <div className="space-y-2">
                                    {admins.map(entry => {
                                        const self = entry.email === user?.email?.trim().toLowerCase();
                                        return <div key={entry.email} className="flex items-center justify-between gap-3 rounded-lg border border-purple-200 bg-purple-50 p-4">
                                            <div className="flex min-w-0 items-center gap-3">
                                                <Shield className="h-5 w-5 shrink-0 text-purple-600" />
                                                <div className="min-w-0">
                                                    <div className="break-all font-medium text-gray-900">{entry.email}</div>
                                                    <div className="mt-1 text-xs text-purple-700">{self ? '관리자 (본인)' : '관리자'}{entry.appointedAt && ` · 임명 ${new Date(entry.appointedAt).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}`}</div>
                                                </div>
                                            </div>
                                            {canManageAdmins && <button type="button" title={admins.length === 1 ? '다른 관리자를 먼저 임명해야 해촉할 수 있습니다.' : '관리자 권한을 해제하여 일반 사용자로 변경합니다.'}
                                                onClick={() => void handleRemoveAdmin(entry.email)} disabled={admins.length === 1 || addingAdmin || !!removingAdmin}
                                                className="flex shrink-0 items-center gap-2 rounded-lg bg-red-500 px-4 py-2 text-sm font-medium text-white hover:bg-red-600 disabled:bg-gray-400">
                                                <UserMinus className="h-4 w-4" /> {removingAdmin === entry.email ? '해촉 중…' : self ? '자진 해촉' : '해촉'}
                                            </button>}
                                        </div>;
                                    })}
                                    {admins.length === 1 && <p className="text-sm text-gray-600">관리자가 최소 한 명은 있어야 합니다. 다른 관리자를 임명한 뒤 해촉할 수 있습니다.</p>}
                                </div>}

                        </div>

                        <div className="p-6 border-t border-gray-200 flex justify-end bg-gray-50 rounded-b-lg">
                            <button title="관리자 목록 창을 닫습니다."
                                onClick={() => {
                                    setShowAdminModal(false);
                                    setNewAdminEmail('');
                                }}
                                className="px-6 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 font-medium transition"
                            >
                                닫기
                            </button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}
