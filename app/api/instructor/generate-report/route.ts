import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { requireInstructor } from '@/lib/api-auth';
import { calculateAccumulatedWatchTime } from '@/lib/hooks/useCalculateAccumulatedWatchTime';
import {
    TRACKED_F1_WATCH_TIME_LECTURE_TITLES,
    findWatchTimeReportMatch,
    formatWatchTimeReportValue,
    isTrackedF1WatchTimeLecture,
    isHemostasisCaseVideo,
    watchTimeTitlesMatch,
} from '@/lib/report-watch-time';
import { isReportableLearningLog, logLectureTitleMatches } from '@/lib/report-log-match';
import * as XLSX from 'xlsx';
import * as path from 'path';
import * as fs from 'fs';

/** Cloud Run / 호스팅에서 긴 리포트 생성 허용 (플랫폼이 무시할 수 있음) */
export const maxDuration = 300;

const REPORT_HEADER_ROW_COUNT = 3;
const NAME_HEADER_ROW_INDEX = 2;

function reportRecordsUnavailable(error: unknown) {
    console.error('Error reading learning records for the report:', error);
    return NextResponse.json(
        { success: false, error: '레포트에 필요한 학습 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 503 }
    );
}

function getUserName(user: any): string {
    return String(user?.['이름'] || user?.['성명'] || user?.['name'] || '').trim();
}

function getUserEmail(user: any): string {
    return String(user?.['이메일'] || user?.['email'] || user?.['Email'] || '').trim();
}

function getUserHospital(user: any): string {
    return String(user?.['병원'] || user?.['병원명'] || user?.['hospital'] || '').trim();
}

function getHospitalInitial(hospital: string): string {
    const compactHospital = hospital.replace(/\s+/g, '').trim();
    return compactHospital ? Array.from(compactHospital)[0] : '';
}

function normalizeIdentityValue(value: string): string {
    return value.toLowerCase().replace(/\s+/g, '').trim();
}

function extractLogField(content: string | undefined, fieldName: string): string {
    if (!content) return '';
    const fieldPattern = new RegExp(`^${fieldName}\\s*:\\s*(.+)$`, 'im');
    return fieldPattern.exec(content)?.[1]?.trim() || '';
}

function logIdentityMatchesUser(content: string | undefined, userEmail: string, userHospital: string): boolean {
    const logEmail = extractLogField(content, 'Email');
    if (logEmail && userEmail) {
        return normalizeIdentityValue(logEmail) === normalizeIdentityValue(userEmail);
    }

    const logHospital = extractLogField(content, 'Hospital');
    if (logHospital) {
        return Boolean(userHospital) && normalizeIdentityValue(logHospital) === normalizeIdentityValue(userHospital);
    }

    return !logEmail;
}

export async function POST(request: NextRequest) {
    const access = await requireInstructor(request);
    if (access instanceof NextResponse) return access;
    try {
        let requestBody;
        try {
            requestBody = await request.json();
        } catch (parseError: any) {
            return NextResponse.json(
                {
                    success: false,
                    error: '요청 데이터를 파싱하는 중 오류가 발생했습니다: ' + parseError.message
                },
                { status: 400 }
            );
        }

        let { hospitals } = requestBody;
        const { positions, name, categories } = requestBody;

        const normalizeCategory = (cat: string): string =>
            cat.toLowerCase().replace(/\s+/g, ' ').trim();

        if (!Array.isArray(categories) || categories.length === 0) {
            return NextResponse.json(
                { success: false, error: '교육 과정(카테고리)을 하나 이상 선택해주세요.' },
                { status: 400 }
            );
        }

        const normalizedCategories = categories
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .map((c) => normalizeCategory(c));

        if (normalizedCategories.length === 0) {
            return NextResponse.json(
                { success: false, error: '유효한 교육 과정(카테고리)가 없습니다.' },
                { status: 400 }
            );
        }

        if (!access.isAdmin) {
            if (Array.isArray(hospitals) && hospitals.some((hospital: unknown) => hospital !== access.hospital)) {
                return NextResponse.json({ success: false, error: '자신이 속한 병원만 선택할 수 있습니다.' }, { status: 403 });
            }
            hospitals = [access.hospital];
        }

        // 1. Get filtered users (try users collection first, fallback to patients for backward compatibility)
        const adminDb = getAdminDb();
        let usersSnapshot = await adminDb.collection('users').get();

        // If users collection is empty, try patients collection
        if (usersSnapshot.empty) {
            usersSnapshot = await adminDb.collection('patients').get();
        }

        let users: any[] = usersSnapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        // Filter by hospitals
        if (hospitals && Array.isArray(hospitals) && hospitals.length > 0) {
            users = users.filter(user => {
                const hospital = String(user['병원'] || user['병원명'] || user['hospital'] || '').trim();
                return hospital && hospitals.includes(hospital);
            });
        }

        // Filter by positions (F2 also matches F2D, F2C, FCD)
        if (positions && Array.isArray(positions) && positions.length > 0) {
            const f2Variants = ['F2', 'F2D', 'F2C', 'FCD'];
            const hasF2 = positions.includes('F2');
            users = users.filter(user => {
                const position = String(user['직위'] || user['position'] || '').trim();
                if (!position) return false;
                if (positions.includes(position)) return true;
                if (hasF2 && f2Variants.includes(position.toUpperCase())) return true;
                return false;
            });
        }

        // Filter by name
        if (name && typeof name === 'string' && name.trim()) {
            const nameLower = name.trim().toLowerCase();
            users = users.filter(user => {
                const userName = (user['이름'] || user['성명'] || user['name'] || '').toString().toLowerCase();
                return userName.includes(nameLower);
            });
        }

        // Sort users: hospital → position → name
        users.sort((a, b) => {
            const hospitalA = String(a['병원'] || a['병원명'] || '').trim();
            const hospitalB = String(b['병원'] || b['병원명'] || '').trim();
            const hospitalCompare = hospitalA.localeCompare(hospitalB, 'ko');
            if (hospitalCompare !== 0) return hospitalCompare;

            const positionA = String(a['직위'] || a['position'] || '').trim();
            const positionB = String(b['직위'] || b['position'] || '').trim();
            const positionCompare = positionA.localeCompare(positionB, 'ko');
            if (positionCompare !== 0) return positionCompare;

            const nameA = String(a['이름'] || a['성명'] || '').trim();
            const nameB = String(b['이름'] || b['성명'] || '').trim();
            return nameA.localeCompare(nameB, 'ko');
        });

        if (users.length === 0) {
            return NextResponse.json(
                { error: '선택한 조건에 해당하는 사용자가 없습니다.' },
                { status: 400 }
            );
        }

        // 2. Get lectures by categories
        const lectureSnapshot = await adminDb.collection('lecture_list').get();
        const lectureItems: any[] = lectureSnapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        // Find order field name
        const orderFieldName = Object.keys(lectureItems[0] || {}).find(key =>
            key === '순서' || key === '순번' || key.toLowerCase() === 'order' || key.toLowerCase() === 'sequence'
        ) || null;

        // Sort items by order field
        if (orderFieldName && lectureItems.length > 0) {
            lectureItems.sort((a, b) => {
                const valueA = a[orderFieldName];
                const valueB = b[orderFieldName];

                const numA = typeof valueA === 'number' ? valueA : (typeof valueA === 'string' ? parseFloat(valueA) : 0);
                const numB = typeof valueB === 'number' ? valueB : (typeof valueB === 'string' ? parseFloat(valueB) : 0);

                if (!isNaN(numA) && !isNaN(numB)) {
                    return numA - numB;
                }

                const strA = String(valueA || '').trim();
                const strB = String(valueB || '').trim();
                return strA.localeCompare(strB, 'ko');
            });
        }

        // Filter by categories and extract lectures
        const lectures: Array<{ category: string; title: string; isVideo: boolean }> = [];

        lectureItems.forEach(item => {
            const category = item['카테고리'] || item['카테고리명'] || item['category'] || item['Category'];
            const title = item['강의제목'] || item['제목'] || item['title'] || item['Title'] || '';
            // 동영상 여부 확인 (여러 필드명 지원)
            const isVideo = item['동영상'] || item['동영상여부'] || item['video'] || item['isVideo'] || item['타입'] === '동영상' || item['type'] === 'video' || false;

            if (category && typeof category === 'string') {
                const normalizedCategoryName = normalizeCategory(category);

                // 정규화된 카테고리 이름으로 비교
                if (normalizedCategories.includes(normalizedCategoryName)) {
                    if (title && typeof title === 'string') {
                        // 원본 카테고리 이름 사용 (정규화된 것이 아닌)
                        lectures.push({
                            category: category.trim(),
                            title: title.trim(),
                            isVideo: Boolean(isVideo)
                        });
                    }
                }
            }
        });

        // Stent Eso GE junction: Advanced course for F2에 포함되어 있으면 lecture_list에 없어도 추가
        const hasAdvancedF2 = normalizedCategories.some((c: string) =>
            c.includes('advanced course for f2') || c === 'advanced'
        );
        const hasStentEsoGeJunction = lectures.some((l: { title: string }) =>
            l.title.toLowerCase().includes('stent_eso_gejunction')
        );
        if (hasAdvancedF2 && !hasStentEsoGeJunction) {
            lectures.push({
                category: 'Advanced course for F2',
                title: 'Stent_Eso_GEjunction',
                isVideo: true
            });
        }

        const hasAdvancedF1 = normalizedCategories.some((c: string) =>
            c.includes('advanced course for f1') || c === 'advanced-f1'
        );
        const nvugibMxBasicsTitle = '내과전공의를 위한 NVUGIB Mx의 기초';
        const hasNvugibMxBasics = lectures.some((l: { title: string }) =>
            l.title.trim() === nvugibMxBasicsTitle
        );
        if (hasAdvancedF1 && !hasNvugibMxBasics) {
            lectures.push({
                category: 'Advanced course for F1',
                title: nvugibMxBasicsTitle,
                isVideo: true
            });
        }

        // EGD variation: keep only the first code per letter group (e.g. A1, B1, C1 — exclude A2, A3, B2, etc.)
        const seenLetters = new Set<string>();
        const filteredLectures = lectures.filter(lecture => {
            const catLower = lecture.category.toLowerCase().replace(/\s+/g, ' ').trim();
            const isEGDVariation = catLower.includes('egd variation');
            const codeMatch = /^([A-Z])(\d+)$/i.exec(lecture.title.trim());
            if (isEGDVariation && codeMatch) {
                const letter = codeMatch[1].toUpperCase();
                if (seenLetters.has(letter)) return false;
                seenLetters.add(letter);
            }
            return true;
        });
        lectures.length = 0;
        lectures.push(...filteredLectures);

        if (lectures.length === 0) {
            return NextResponse.json(
                { error: '선택한 카테고리에 해당하는 강의가 없습니다.' },
                { status: 400 }
            );
        }

        // 3. Get log file names and metadata (timeCreated) from Firebase Storage (both folders)
        let regularLogFileNames: string[] = [];
        let egdLogFileNames: string[] = [];
        const regularLogFileMeta = new Map<string, Date>(); // fileName -> timeCreated (24시간 이내 변경 감지용)
        const egdLogFileMeta = new Map<string, Date>();
        const regularLogFileText = new Map<string, string>(); // fileName -> log content (Email/Hospital 확인용)
        const egdLogFileText = new Map<string, string>();
        // Every report match requires the learner's name in the file name.
        const selectedUserNames = users.map(user => getUserName(user).toLowerCase()).filter(Boolean);
        const isSelectedUserFile = (fileName: string) =>
            selectedUserNames.some(name => fileName.toLowerCase().includes(name));
        let bucket;

        const HOURS_24_MS = 24 * 60 * 60 * 1000;

        try {
            const adminStorage = getAdminStorage();
            bucket = adminStorage.bucket();

            type ReportLogFile = {
                name: string;
                metadata?: { timeCreated?: string };
                getMetadata: () => Promise<unknown>;
                download: () => Promise<unknown>;
            };
            const fetchFileMeta = async (files: ReportLogFile[]) => {
                const metaMap = new Map<string, Date>();
                const textMap = new Map<string, string>();
                const names: string[] = [];
                // Avoid issuing thousands of Storage requests at the same time.
                for (let offset = 0; offset < files.length; offset += 16) {
                    const batch = files.slice(offset, offset + 16);
                    const [results, contentResults] = await Promise.all([
                        Promise.allSettled(batch.map(f =>
                            f.metadata?.timeCreated ? Promise.resolve(f.metadata) : f.getMetadata()
                        )),
                        Promise.allSettled(batch.map(f => f.download())),
                    ]);
                    batch.forEach((file, i) => {
                        const fileName = file.name.split('/').pop() || file.name;
                        if (!fileName) return;
                        names.push(fileName);
                        const result = results[i];
                        if (result.status === 'rejected') throw result.reason;
                        const metadata = Array.isArray(result.value) ? result.value[0] : result.value;
                        const timeCreated = (metadata as { timeCreated?: string })?.timeCreated;
                        if (timeCreated) {
                            metaMap.set(fileName, new Date(timeCreated));
                        }

                        const contentResult = contentResults[i];
                        if (contentResult.status === 'rejected') throw contentResult.reason;
                        const downloaded = Array.isArray(contentResult.value) ? contentResult.value[0] : contentResult.value;
                        if (!Buffer.isBuffer(downloaded)) {
                            throw new Error('Learning log download did not return file contents');
                        }
                        textMap.set(fileName, downloaded.toString('utf-8').replace(/^\uFEFF/, ''));
                    });
                }
                return { names, metaMap, textMap };
            };

            // Get files from regular log folder
            const [regularFiles] = await bucket.getFiles({ prefix: 'log/' });
            const reportableFiles = regularFiles.filter(file => {
                const name = file.name.split('/').pop() || file.name;
                return isReportableLearningLog(name) && isSelectedUserFile(name);
            });
            const regularLogs = await fetchFileMeta(reportableFiles as ReportLogFile[]);
            regularLogFileNames = regularLogs.names;
            regularLogs.metaMap.forEach((v, k) => regularLogFileMeta.set(k, v));
            regularLogs.textMap.forEach((v, k) => regularLogFileText.set(k, v));

            // Get files from EGD Lesion Dx log folder
            const [egdFiles] = await bucket.getFiles({ prefix: 'log_EGD_Lesion_Dx/' });
            const selectedFiles = egdFiles.filter(file =>
                isSelectedUserFile(file.name.split('/').pop() || file.name)
            );
            const egdLogs = await fetchFileMeta(selectedFiles as ReportLogFile[]);
            egdLogFileNames = egdLogs.names;
            egdLogs.metaMap.forEach((v, k) => egdLogFileMeta.set(k, v));
            egdLogs.textMap.forEach((v, k) => egdLogFileText.set(k, v));
        } catch (storageError) {
            return reportRecordsUnavailable(storageError);
        }

        // 4. Read template Excel file
        // Try local file first, then Firebase Storage
        const templatePath = path.resolve(process.cwd(), 'data', 'lecture-list.xlsx');
        let fileBuffer: Buffer;

        if (fs.existsSync(templatePath)) {
            // Use local file if available
            try {
                fileBuffer = fs.readFileSync(templatePath);
            } catch (fileError: any) {
                return NextResponse.json(
                    { error: `로컬 템플릿 파일을 읽는 중 오류가 발생했습니다: ${fileError.message}` },
                    { status: 500 }
                );
            }
        } else {
            // Try to download from Firebase Storage
            try {
                // Initialize bucket if not already initialized
                if (!bucket) {
                    const adminStorage = getAdminStorage();
                    bucket = adminStorage.bucket();
                }

                const templateFile = bucket.file('templates/lecture-list.xlsx');
                const [exists] = await templateFile.exists();

                if (!exists) {
                    return NextResponse.json(
                        {
                            error: `템플릿 엑셀 파일을 찾을 수 없습니다. 로컬 파일과 Firebase Storage 모두에서 찾을 수 없습니다.`,
                            details: 'Firebase Storage의 templates/lecture-list.xlsx 경로에 템플릿 파일을 업로드해주세요.'
                        },
                        { status: 404 }
                    );
                }

                // Download file from Storage
                const [buffer] = await templateFile.download();
                fileBuffer = buffer;
            } catch (storageError: any) {
                console.error('Error downloading template from Storage:', storageError);
                return NextResponse.json(
                    {
                        error: `Firebase Storage에서 템플릿 파일을 다운로드하는 중 오류가 발생했습니다: ${storageError.message}`,
                        details: '로컬 파일(data/lecture-list.xlsx) 또는 Firebase Storage(templates/lecture-list.xlsx)에 템플릿 파일이 필요합니다.'
                    },
                    { status: 500 }
                );
            }
        }

        let workbook;
        try {
            workbook = XLSX.read(fileBuffer, { type: 'buffer' });
        } catch (xlsxError: any) {
            return NextResponse.json(
                { error: `엑셀 파일을 파싱하는 중 오류가 발생했습니다: ${xlsxError.message}` },
                { status: 500 }
            );
        }

        const worksheet = workbook.Sheets['report format'];
        if (!worksheet) {
            return NextResponse.json(
                { error: 'report format 시트를 찾을 수 없습니다.' },
                { status: 404 }
            );
        }

        // Convert to JSON
        const data: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });

        // 5. Fill user data (row 0: hospital initial, row 1: positions, row 2: names)
        const hospitalRow = [...(data[0] || [])];
        const positionRow = [...(data[0] || [])];
        const nameRow = [...(data[1] || [])];
        const widestHeaderLength = Math.max(hospitalRow.length, positionRow.length, nameRow.length);

        hospitalRow[0] = '';
        hospitalRow[1] = '소속';
        positionRow[0] = data[0]?.[0] || '';
        positionRow[1] = data[0]?.[1] || '';
        nameRow[0] = data[1]?.[0] || '';
        nameRow[1] = data[1]?.[1] || '';

        // Clear existing user data from column C onwards in all report header rows.
        for (let col = 2; col < widestHeaderLength; col++) {
            hospitalRow[col] = '';
            positionRow[col] = '';
            nameRow[col] = '';
        }

        users.forEach((user, index) => {
            const colIndex = 2 + index; // Start from column C
            hospitalRow[colIndex] = getHospitalInitial(getUserHospital(user));
            positionRow[colIndex] = user['직위'] || user['position'] || '';
            nameRow[colIndex] = getUserName(user);
        });

        // 3월 근무가 'no'인 F1/F2 사용자의 이름 셀 컬럼 인덱스 수집 (연한 복숭아색 배경용)
        // F2는 F2, F2D, F2C, FCD와 동일하게 취급
        const f2Variants = ['F2', 'F2D', 'F2C', 'FCD'];
        const peachBackgroundNameCols: number[] = [];
        users.forEach((user, index) => {
            const position = String(user['직위'] || user['position'] || '').trim().toUpperCase();
            const marchWork = String(user['3월 근무'] ?? user['3월근무'] ?? '').trim().toLowerCase();
            const isF1OrF2 = position === 'F1' || f2Variants.includes(position);
            if (isF1OrF2 && marchWork === 'no') {
                peachBackgroundNameCols.push(2 + index);
            }
        });

        // 6. Fill lecture data after the report header rows.
        const newData = [hospitalRow, positionRow, nameRow];

        // Add lecture rows
        lectures.forEach((lecture) => {
            const newRow: any[] = [];
            newRow[0] = lecture.category;
            newRow[1] = lecture.title;
            // Initialize user columns with empty strings
            for (let i = 0; i < users.length; i++) {
                newRow[i + 2] = '';
            }
            newData.push(newRow);
        });

        // 6.5. Pre-fetch all watch time data for 'Dx EGD 실전 강의' category
        // Collect all user emails
        const userEmails = users
            .map(user => {
                const email = user['이메일'] || user['email'] || user['Email'] || '';
                return { email, userName: user['이름'] || user['성명'] || user['name'] || '' };
            })
            .filter(u => u.email);

        // Hook을 사용하여 누적 시청 시간 계산
        let watchTimeMap: Awaited<ReturnType<typeof calculateAccumulatedWatchTime>>;
        try {
            watchTimeMap = await calculateAccumulatedWatchTime(userEmails, adminDb);
        } catch (watchTimeError) {
            return reportRecordsUnavailable(watchTimeError);
        }

        // 7. Fill completion data
        const recentlyChangedCells: [number, number][] = [];
        const now = Date.now();

        // Name and verified identity are independent of the lecture row. Check them
        // once per learner instead of scanning every log for every report cell.
        const filesByUser = (fileNames: string[], fileText: Map<string, string>) => users.map(user => {
            const name = getUserName(user).toLowerCase();
            if (!name) return [];
            const email = getUserEmail(user);
            const hospital = getUserHospital(user);
            return fileNames.filter(fileName =>
                fileName.toLowerCase().includes(name) &&
                logIdentityMatchesUser(fileText.get(fileName), email, hospital)
            );
        });
        const regularFilesByUser = filesByUser(regularLogFileNames, regularLogFileText);
        const egdFilesByUser = filesByUser(egdLogFileNames, egdLogFileText);
        const dxEgdLectureTitles = TRACKED_F1_WATCH_TIME_LECTURE_TITLES.map(title => title.toLowerCase().trim());

        const isWithin24Hours = (d: Date | undefined) =>
            d && (now - d.getTime()) < HOURS_24_MS;

        for (let row = REPORT_HEADER_ROW_COUNT; row < newData.length; row++) {
            const category = String(newData[row][0] || '').trim(); // A column (category)
            const lectureTitle = String(newData[row][1] || '').trim(); // B column (title)
            if (!lectureTitle) continue;

            // Check if this row is EGD Lesion Dx category (case-insensitive, space-insensitive)
            const categoryNormalized = category.toLowerCase().replace(/\s+/g, ' ').trim();
            const categoryLower = category.toLowerCase().trim();
            const isEGDLesionDxRow =
                categoryNormalized === 'egd lesion dx f1' ||
                categoryNormalized === 'egd lesion dx f2' ||
                categoryNormalized.startsWith('egd lesion dx f1') ||
                categoryNormalized.startsWith('egd lesion dx f2');

            // Check if this row is CPX category
            const isCPXRow = categoryLower.includes('cpx') ||
                categoryLower.includes('환자 병력청취') ||
                categoryNormalized.includes('cpx') ||
                categoryNormalized.includes('환자 병력청취');

            // Check if this row is EGD variation category
            const isEGDVariationRow = categoryLower.includes('egd variation') ||
                categoryNormalized.includes('egd variation');

            // Check if this row is 'Dx EGD 실전 강의' category
            // Watch-time tracked F1 lectures include Dx EGD lectures and selected NVUGIB lectures.
            const lectureTitleLower = lectureTitle.toLowerCase().trim();

            // 카테고리 매칭: 'advanced-f1', 'Advanced course for F1', 'Dx EGD 실전 강의', 'other lecture' 모두 허용
            // 'other lecture'는 Advanced course for F1의 하위 섹션으로, dxEgdLectureTitles 목록의 강의 제목과 함께 사용될 때만 추적됨
            const isAdvancedF1Category = categoryLower.includes('advanced course for f1') ||
                categoryNormalized.includes('advanced course for f1') ||
                categoryLower === 'advanced-f1' ||
                categoryNormalized.includes('advanced-f1') ||
                categoryLower.includes('dx egd 실전 강의') ||
                categoryNormalized.includes('dx egd 실전 강의') ||
                category.includes('Dx EGD 실전 강의') ||
                categoryLower.includes('emergency egd') ||
                categoryNormalized.includes('emergency egd') ||
                categoryLower.includes('other lecture') ||
                categoryNormalized.includes('other lecture');

            // 강의 제목 매칭: 정확히 일치하거나 포함 관계 확인
            const isDxEgdLectureTitle = isTrackedF1WatchTimeLecture(lectureTitle);

            const isDxEgdLectureRow = isAdvancedF1Category && isDxEgdLectureTitle;

            // 강제로 Dx EGD 강의로 인식하도록 임시 수정 (디버깅용)
            // Complication_Sedation 등이 포함된 경우 무조건 Dx EGD 강의로 처리
            const forceDxEgdRow = dxEgdLectureTitles.some(title => {
                const titleLower = title.toLowerCase();
                return watchTimeTitlesMatch(lectureTitleLower, titleLower);
            }) && (categoryLower.includes('advanced') || categoryLower.includes('f1'));

            const finalIsDxEgdLectureRow = isDxEgdLectureRow || forceDxEgdRow;

            // Select appropriate log file list and meta based on category
            const logFilesByUser = isEGDLesionDxRow ? egdFilesByUser : regularFilesByUser;
            const logFileMeta = isEGDLesionDxRow ? egdLogFileMeta : regularLogFileMeta;
            const logFileText = isEGDLesionDxRow ? egdLogFileText : regularLogFileText;

            for (let col = 2; col < newData[NAME_HEADER_ROW_INDEX].length; col++) {
                // Only process if we have a user in this column
                if (col - 2 >= users.length) break;

                const userIndex = col - 2;
                const user = users[userIndex];
                const userName = getUserName(user);
                if (!userName) continue;
                const logFileNames = logFilesByUser[userIndex];

                // Get user identity from users array (for CPX/log matching)
                const userPosition = user ? String(user['직위'] || user['position'] || '').trim() : '';
                const userEmail = getUserEmail(user);

                // 강의제목이 코드 형식인지 확인 (예: A1, B1, B2, C1, C2, D2, F2 등)
                const isCodeFormat = /^[A-Z]\d+$/i.test(lectureTitle.trim());

                // CPX 로그 파일명에서 CPX 케이스 번호 추출 (예: "F1-홍길동-CPX_01" -> "cpx_01")
                const extractCPXCaseFromLogFileName = (fileName: string): string | null => {
                    // CPX_XX 형식 찾기
                    const cpxMatch = fileName.match(/cpx[_-](\d+)/i);
                    if (cpxMatch) {
                        return `cpx_${cpxMatch[1]}`.toLowerCase();
                    }
                    return null;
                };

                // 강의제목에서 CPX 케이스 번호 추출 (예: "CPX_01_dysphagia" -> "cpx_01")
                const extractCPXCaseFromLectureTitle = (title: string): string | null => {
                    const cpxMatch = title.match(/cpx[_-](\d+)/i);
                    if (cpxMatch) {
                        return `cpx_${cpxMatch[1]}`.toLowerCase();
                    }
                    return null;
                };

                if (isEGDLesionDxRow) {
                    // For EGD Lesion Dx: count matching files and return number (0 if none)
                    const matchingFiles = logFileNames.filter(fileName => {
                        const fileNameLower = fileName.toLowerCase();
                        const lectureLower = lectureTitle.toLowerCase();
                        const userLower = userName.toLowerCase();

                        return fileNameLower.includes(lectureLower) && fileNameLower.includes(userLower);
                    });
                    const cellVal = matchingFiles.length > 0 ? matchingFiles.length.toString() : '0';
                    newData[row][col] = cellVal;
                    if (parseInt(cellVal, 10) > 0) {
                        const anyRecent = matchingFiles.some(fn => isWithin24Hours(logFileMeta.get(fn)));
                        if (anyRecent) recentlyChangedCells.push([row, col]);
                    }
                } else {
                    // For other categories: use yes/no, or percentage if no completion
                    const matchingFilesForYes = logFileNames.filter(fileName => {
                        const fileNameLower = fileName.toLowerCase();
                        const userLower = userName.toLowerCase();

                        // CPX 카테고리인 경우: CPX 케이스 번호로 매칭
                        if (isCPXRow) {
                            const cpxCaseFromFile = extractCPXCaseFromLogFileName(fileName);
                            const cpxCaseFromLecture = extractCPXCaseFromLectureTitle(lectureTitle);

                            // CPX 케이스 번호가 일치하는지 확인
                            if (cpxCaseFromFile && cpxCaseFromLecture && cpxCaseFromFile === cpxCaseFromLecture) {
                                // 파일명 형식: "F1서시온CPX_01" (구분자 없음) 또는 "F1-서시온-CPX_01" (하이픈) 또는 "F1 서시온 CPX_01" (공백)
                                // CPX 케이스 번호를 제거한 후, 직위와 이름이 모두 포함되어 있는지 확인

                                // 사용자 이름과 직위가 파일명에 포함되어 있는지 확인
                                const userPositionLower = userPosition.toLowerCase();
                                const userInFileName = fileNameLower.includes(userLower);
                                const positionInFileName = userPositionLower && fileNameLower.includes(userPositionLower);

                                // 매칭 조건:
                                // 1. CPX 케이스 번호가 일치하고
                                // 2. 사용자 이름이 파일명에 포함되어 있고
                                // 3. (직위가 있으면) 직위도 파일명에 포함되어 있어야 함
                                const isMatch = userInFileName && (userPositionLower ? positionInFileName : true);

                                return isMatch;
                            }
                            return false;
                        }

                        // EGD variation 카테고리인 경우: 코드 형식으로 매칭 (구분자 없음 지원)
                        if (isEGDVariationRow && isCodeFormat) {
                            const userPositionLower = userPosition.toLowerCase();
                            const userInFileName = fileNameLower.includes(userLower);
                            const positionInFileName = userPositionLower && fileNameLower.includes(userPositionLower);

                            return logLectureTitleMatches(
                                fileName,
                                lectureTitle,
                                logFileText.get(fileName),
                                userName,
                                userPosition
                            ) && userInFileName && (userPositionLower ? positionInFileName : true);
                        }

                        // 코드 형식인 경우: 마지막 부분만 매칭
                        if (isCodeFormat) {
                            return logLectureTitleMatches(
                                fileName,
                                lectureTitle,
                                logFileText.get(fileName),
                                userName,
                                userPosition
                            ) && fileNameLower.includes(userLower);
                        }

                        return logLectureTitleMatches(
                            fileName,
                            lectureTitle,
                            logFileText.get(fileName),
                            userName,
                            userPosition
                        ) && fileNameLower.includes(userLower);
                    });
                    const hasCompletion = matchingFilesForYes.length > 0;

                    // 'Dx EGD 실전 강의' 카테고리인 경우: 시청 시간 데이터 확인 후 누적 % 표시
                    // 강제 인식된 경우도 포함
                    const watchTimeMatch = userEmail && watchTimeMap.has(userEmail)
                        ? findWatchTimeReportMatch(watchTimeMap.get(userEmail)!, lectureTitle, category)
                        : null;
                    const isHemostasisCaseRow = isHemostasisCaseVideo(lectureTitle);
                    const shouldUseWatchTimeRoutine = finalIsDxEgdLectureRow || isHemostasisCaseRow || !!watchTimeMatch;

                    if (shouldUseWatchTimeRoutine) {
                        if (watchTimeMatch && watchTimeMatch.watchTime.duration > 0) {
                            const totalPercentage = watchTimeMatch.watchTime.totalPercentage || 0;
                            // Preserve credit from legacy case logs created under the old play-to-complete rule.
                            newData[row][col] = isHemostasisCaseRow && hasCompletion && totalPercentage < 80
                                ? 'yes'
                                : formatWatchTimeReportValue(totalPercentage);
                            if (isWithin24Hours(watchTimeMatch.watchTime.lastUpdated)) {
                                recentlyChangedCells.push([row, col]);
                            }
                        } else {
                            // 시청 시간 데이터가 없으면 로그 파일 확인
                            if (hasCompletion) {
                                // 로그 파일이 있으면 "yes" 표시
                                newData[row][col] = 'yes';
                                if (matchingFilesForYes.some(fn => isWithin24Hours(logFileMeta.get(fn)))) {
                                    recentlyChangedCells.push([row, col]);
                                }
                            } else {
                                // 로그 파일도 없으면 "no" 표시
                                newData[row][col] = 'no';
                            }
                        }
                    } else {
                        // 다른 카테고리: 로그 파일이 있으면 "yes", 없으면 "no"
                        if (hasCompletion) {
                            newData[row][col] = 'yes';
                            if (matchingFilesForYes.some(fn => isWithin24Hours(logFileMeta.get(fn)))) {
                                recentlyChangedCells.push([row, col]);
                            }
                        } else {
                            newData[row][col] = 'no';
                        }
                    }
                }
            }
        }

        return NextResponse.json({
            success: true,
            message: '레포트 작성이 완료되었습니다.',
            tableData: newData,
            recentlyChangedCells,
            peachBackgroundNameCols
        });

    } catch (error: any) {
        console.error('Error generating report:', error);
        return NextResponse.json(
            {
                success: false,
                error: error.message || '레포트 작성 중 오류가 발생했습니다.'
            },
            { status: 500 }
        );
    }
}
