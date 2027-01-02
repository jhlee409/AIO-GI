import {rosterJoiningInfo} from '@/lib/user-roster';
import { readReportApplicability } from '@/lib/report-applicability';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { requireInstructor } from '@/lib/api-auth';
import { calculateAccumulatedWatchTime } from '@/lib/hooks/useCalculateAccumulatedWatchTime';
import {
    COURSE_DEMONSTRATION_REPORT_TITLES,
    GENERAL_VIDEO_REPORT_CATEGORY,
    createWatchTimeReportMatcher,
    formatWatchTimeReportValue,
    isVideoReportRow,
    normalizeWatchTimeCategory,
    watchTimeTitlesMatch,
} from '@/lib/report-watch-time';
import { isReportableLearningLog, logLectureTitleMatches } from '@/lib/report-log-match';
import { EGD_VARIATION_ITEMS, orderEgdVariationReportRows } from '@/lib/egd-variation';
import { readReportLogs } from '@/lib/report-log-read';
import { EGD_LOG_PREFIX, displayEgdMonthCode, getEgdReportPeriod, parseEgdCaseId, readEgdCompletionFile } from '@/lib/egd-completion';
import { getReportAccountIds, getReportLearnerEmail, getReportLearners, normalizeLearnerEmail } from '@/lib/report-learners';
import * as XLSX from 'xlsx';
import * as path from 'path';
import * as fs from 'fs';
import { getErrorDetails } from '@/lib/error-handler';

/** Cloud Run / 호스팅에서 긴 리포트 생성 허용 (플랫폼이 무시할 수 있음) */
export const maxDuration = 300;

const REPORT_HEADER_ROW_COUNT = 3;
const NAME_HEADER_ROW_INDEX = 2;

function getReportRowSource(category: string, isVideo: boolean) {
    const normalized = category.toLowerCase().replace(/\s+/g, ' ').trim();
    if (normalized.startsWith('egd lesion dx f1') || normalized.startsWith('egd lesion dx f2')) return 'egd';
    if (normalized.includes('cpx') || normalized.includes('환자 병력청취') || normalized === 'ai hx. taking training') return 'cpx';
    return isVideo ? 'video' : 'regular';
}

function reportRecordsUnavailable(error: unknown) {
    console.error('Error reading learning records for the report:', error);
    return NextResponse.json(
        { success: false, error: '레포트에 필요한 학습 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 503 }
    );
}

function getUserName(user: Record<string, unknown> | null | undefined): string {
    return String(user?.['이름'] || user?.['성명'] || user?.['name'] || '').trim();
}

function getUserPosition(user: Record<string, unknown> | null | undefined): string {
    return String(user?.['직위'] || user?.['직책'] || user?.['position'] || '').trim();
}

function getUserHospital(user: Record<string, unknown> | null | undefined): string {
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

function getCpxReportCase(value: string): number | undefined {
    const match = /(?:^|[-\s])cpx[_-](\d+)(?=$|[-_.\s])/i.exec(value);
    return match ? Number(match[1]) : undefined;
}

async function readEmtLPasses(adminDb: ReturnType<typeof getAdminDb>, selectedEmails: Set<string>) {
    const passes = new Map<string, Date | undefined>();
    const snapshot = await adminDb.collection('emtJobs')
        .where('version', '==', 'EMT-L')
        .where('result.analysisPassed', '==', true)
        .select('userEmail', 'completedAt')
        .get();

    for (const doc of snapshot.docs) {
        const email = normalizeLearnerEmail(String(doc.get('userEmail') ?? ''));
        if (!email || !selectedEmails.has(email)) continue;

        const completedAt = doc.get('completedAt');
        const timestamp = typeof completedAt === 'string' ? Date.parse(completedAt) : NaN;
        const completed = Number.isFinite(timestamp) ? new Date(timestamp) : undefined;
        const previous = passes.get(email);
        if (!passes.has(email) || (completed && (!previous || completed > previous))) {
            passes.set(email, completed);
        }
    }
    return passes;
}

export async function POST(request: NextRequest) {
    const access = await requireInstructor(request);
    if (access instanceof NextResponse) return access;
    try {
        let requestBody;
        try {
            requestBody = await request.json();
        } catch (parseError) {
            return NextResponse.json(
                {
                    success: false,
                    error: '요청 데이터를 파싱하는 중 오류가 발생했습니다: ' + getErrorDetails(parseError).message
                },
                { status: 400 }
            );
        }

        let { hospitals } = requestBody;
        const { positions, name, categories } = requestBody;
        const includeBackupContext = access.isAdmin && requestBody.includeBackupContext === true;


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

        const adminDb = getAdminDb();
        const allLearners = await getReportLearners(adminDb);
        let users = allLearners;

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
                const position = getUserPosition(user);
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

            const positionA = getUserPosition(a);
            const positionB = getUserPosition(b);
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
        const lectureItems: Record<string, unknown>[] = lectureSnapshot.docs.map(doc => ({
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
        let lectures: Array<{
            category: string; title: string; isVideo: boolean; watchTitle?: string; isEmtAssessment?: boolean;
        }> = [];
        const variationCodes = new Set(EGD_VARIATION_ITEMS.flatMap(item => item.codes));

        lectureItems.forEach(item => {
            const category = item['카테고리'] || item['카테고리명'] || item['category'] || item['Category'];
            const title = item['강의제목'] || item['제목'] || item['title'] || item['Title'] || '';
            // 동영상 여부 확인 (여러 필드명 지원)
            const isVideo = ['동영상', '동영상여부', 'video', 'isVideo', '타입', 'type']
                .some(key => ['true', '1', 'yes', 'y', 'video', '동영상'].includes(String(item[key]).trim().toLowerCase()));

            if (category && typeof category === 'string') {
                const normalizedCategoryName = normalizeCategory(category);

                // 정규화된 카테고리 이름으로 비교
                if (normalizedCategories.includes(normalizedCategoryName)) {
                    if (title && typeof title === 'string') {
                        if (normalizedCategoryName === 'egd variation' && !variationCodes.has(title.trim().toUpperCase())) return;
                        const isEmtAssessment = normalizedCategoryName === 'simulator basic course' && /^EMT(?:-L)?$/i.test(title.trim());
                        if (isEmtAssessment && lectures.some(row =>
                            normalizeCategory(row.category) === normalizedCategoryName && row.title === 'EMT'
                        )) return;
                        lectures.push({
                            category: category.trim(),
                            title: isEmtAssessment ? 'EMT' : title.trim(),
                            isEmtAssessment,
                            isVideo: !isEmtAssessment && isVideoReportRow(title.trim(), category.trim(), isVideo),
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

        if (normalizedCategories.includes('egd variation')) {
            const listedCodes = new Set(lectures.filter(row => normalizeCategory(row.category) === 'egd variation')
                .map(row => row.title.toUpperCase()));
            for (const code of variationCodes) {
                if (!listedCodes.has(code)) lectures.push({ category: 'EGD variation', title: code, isVideo: true });
            }
        }

        for (const [category, titles] of Object.entries(COURSE_DEMONSTRATION_REPORT_TITLES)) {
            if (!normalizedCategories.includes(normalizeCategory(category))) continue;
            for (const title of titles) {
                const existing = lectures.find(row => normalizeCategory(row.category) === normalizeCategory(category) && row.title === title);
                if (existing) existing.isVideo = true;
                else lectures.push({ category, title, isVideo: true });
            }
        }

        const backupContents: Array<{ id: string; title: string; type: string; downloadUrl: string }> = [];
        if (normalizedCategories.includes(normalizeCategory(GENERAL_VIDEO_REPORT_CATEGORY))) {
            try {
                const contents = await adminDb.collection('contents').where('type', '==', 'video').get();
                for (const doc of contents.docs) {
                    const content = doc.data();
                    if (!content.downloadUrl || typeof content.title !== 'string' || !content.title.trim()) continue;
                    backupContents.push({ id: doc.id, title: content.title, type: 'video', downloadUrl: 'archived' });
                    lectures.push({
                        category: GENERAL_VIDEO_REPORT_CATEGORY,
                        title: content.title.trim(),
                        watchTitle: doc.id,
                        isVideo: true,
                    });
                }
            } catch (contentsError) {
                return reportRecordsUnavailable(contentsError);
            }
        }

        const egdLevels = new Set(normalizedCategories.flatMap(category => {
            const match = /^egd lesion dx (f[12])\b/.exec(category);
            return match ? [match[1].toUpperCase()] : [];
        }));

        if (lectures.length === 0 && !egdLevels.size) {
            return NextResponse.json(
                { error: '선택한 카테고리에 해당하는 강의가 없습니다.' },
                { status: 400 }
            );
        }

        // Archived reports replay their original row order for exact recovery verification.
        if (!includeBackupContext) lectures = orderEgdVariationReportRows(lectures);
        const rowSources = lectures.map(lecture => getReportRowSource(lecture.category, lecture.isVideo));
        const needsRegularLogs = rowSources.some(source => source === 'regular' || source === 'cpx');
        const userEmails = rowSources.includes('video')
            ? users.map(user => ({ email: getReportLearnerEmail(user), userName: getUserName(user) }))
                .filter(user => user.email)
            : [];

        const readLearningLogs = async () => {
            if (!needsRegularLogs && !egdLevels.size) return [];
            const bucket = getAdminStorage().bucket();
            const [[regular], [egd]] = await Promise.all([
                needsRegularLogs ? bucket.getFiles({ prefix: 'log/' }) : [[]],
                egdLevels.size ? bucket.getFiles({ prefix: EGD_LOG_PREFIX }) : [[]],
            ]);
            return readReportLogs(bucket, [
                ...regular.filter(file =>
                    !file.name.endsWith('/') && isReportableLearningLog(file.name)
                ),
                ...egd.filter(file => {
                    const record = readEgdCompletionFile(file.name);
                    return record && egdLevels.has(record.lesion.level);
                }),
            ]);
        };

        const selectedEmails = new Set(users.map(user => normalizeLearnerEmail(getReportLearnerEmail(user))));
        let logs: Awaited<ReturnType<typeof readLearningLogs>>;
        let watchTimeMap: Awaited<ReturnType<typeof calculateAccumulatedWatchTime>>;
        let emtLPasses = new Map<string, Date | undefined>();
        let uidToEmail = new Map<string, string>();
        try {
            [logs, watchTimeMap, emtLPasses] = await Promise.all([
                readLearningLogs(),
                calculateAccumulatedWatchTime(userEmails, adminDb),
                lectures.some(lecture => lecture.isEmtAssessment) ? readEmtLPasses(adminDb, selectedEmails) : emtLPasses,
            ]);
            const egdUids = logs.flatMap(log => {
                const record = log.path.startsWith(EGD_LOG_PREFIX) ? readEgdCompletionFile(log.path) : null;
                return record?.uid ? [record.uid] : [];
            });
            if (egdUids.length) uidToEmail = await getReportAccountIds(adminDb, getAdminAuth(), egdUids);
        } catch (error) {
            return reportRecordsUnavailable(error);
        }


        const completedEgd = new Map<string, Map<string, Date | undefined>>();
        const regularLogs = new Map<string, (typeof logs)[number][]>();
        for (const log of logs) {
            const isEgd = log.path.startsWith(EGD_LOG_PREFIX);
            const record = isEgd ? readEgdCompletionFile(log.path) : null;
            const loggedEmail = normalizeLearnerEmail(extractLogField(log.text, 'Email'));
            let email = record?.uid ? (uidToEmail.get(record.uid) ?? loggedEmail) : loggedEmail;
            if (!record?.uid && !loggedEmail) {
                // A legacy log without an account can only credit a uniquely identifiable learner.
                const fileName = (log.path.split('/').pop() || '').toLowerCase();
                const loggedName = normalizeIdentityValue(extractLogField(log.text, 'Name'));
                const hospital = normalizeIdentityValue(extractLogField(log.text, 'Hospital'));
                const candidates = allLearners.filter(user => {
                    const name = getUserName(user);
                    return name && (loggedName ? normalizeIdentityValue(name) === loggedName : fileName.includes(name.toLowerCase())) &&
                        (!hospital || normalizeIdentityValue(getUserHospital(user)) === hospital);
                });
                if (candidates.length === 1) email = normalizeLearnerEmail(getReportLearnerEmail(candidates[0]));
            }
            if (!email || !selectedEmails.has(email)) continue;

            if (record) {
                const action = extractLogField(log.text, 'Action');
                if (!record.uid && action && action.toLowerCase() !== 'progress button click') continue;
                const imageName = extractLogField(log.text, 'Image Name');
                const imageCase = imageName ? parseEgdCaseId(record.lesion.level, imageName) : null;
                const lesion = !record.uid && imageCase?.period === record.lesion.period ? imageCase : record.lesion;
                // Historical completions must not depend on currently published training files.
                const key = email + '::' + lesion.period;
                if (!completedEgd.has(key)) completedEgd.set(key, new Map());
                const cases = completedEgd.get(key)!;
                const previous = cases.get(lesion.key);
                if (!cases.has(lesion.key) || (log.createdAt && (!previous || log.createdAt > previous))) {
                    cases.set(lesion.key, log.createdAt);
                }
            } else if (!isEgd) {
                if (!regularLogs.has(email)) regularLogs.set(email, []);
                regularLogs.get(email)!.push(log);
            }
        }

        // Keep a completed month visible even if its catalogue row has been removed.
        const listedPeriods = new Set(lectures.map(row => getEgdReportPeriod(row.category, row.title)).filter(Boolean));
        const historicalPeriods = new Set(Array.from(completedEgd.keys(), key => key.slice(key.lastIndexOf('::') + 2)));
        for (const period of [...historicalPeriods].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }))) {
            if (listedPeriods.has(period)) continue;
            const level = period.startsWith('F1_') ? 'F1' : 'F2';
            lectures.push({ category: 'EGD lesion Dx ' + level, title: period, isVideo: false });
            rowSources.push('egd');
            listedPeriods.add(period);
        }
        if (!lectures.length) return NextResponse.json({ success: false, error: '선택한 연도의 학습 기록이나 강의 목록이 없습니다.' }, { status: 400 });

        // 4. Read template Excel file
        // Try local file first, then Firebase Storage
        const templatePath = path.resolve(process.cwd(), 'data', 'lecture-list.xlsx');
        let fileBuffer: Buffer;

        if (fs.existsSync(templatePath)) {
            // Use local file if available
            try {
                fileBuffer = fs.readFileSync(templatePath);
            } catch (fileError) {
                return NextResponse.json(
                    { error: `로컬 템플릿 파일을 읽는 중 오류가 발생했습니다: ${getErrorDetails(fileError).message}` },
                    { status: 500 }
                );
            }
        } else {
            // Try to download from Firebase Storage
            try {
                const templateFile = getAdminStorage().bucket().file('templates/lecture-list.xlsx');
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
            } catch (storageError) {
                console.error('Error downloading template from Storage:', storageError);
                return NextResponse.json(
                    {
                        error: `Firebase Storage에서 템플릿 파일을 다운로드하는 중 오류가 발생했습니다: ${getErrorDetails(storageError).message}`,
                        details: '로컬 파일(data/lecture-list.xlsx) 또는 Firebase Storage(templates/lecture-list.xlsx)에 템플릿 파일이 필요합니다.'
                    },
                    { status: 500 }
                );
            }
        }

        let workbook;
        try {
            workbook = XLSX.read(fileBuffer, { type: 'buffer' });
        } catch (xlsxError) {
            return NextResponse.json(
                { error: `엑셀 파일을 파싱하는 중 오류가 발생했습니다: ${getErrorDetails(xlsxError).message}` },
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
        const data = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });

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
            positionRow[colIndex] = getUserPosition(user);
            nameRow[colIndex] = getUserName(user);
        });

        // 3월 근무가 'no'인 F1/F2 사용자의 이름 셀 컬럼 인덱스 수집 (연한 복숭아색 배경용)
        // F2는 F2, F2D, F2C, FCD와 동일하게 취급
        const f2Variants = ['F2', 'F2D', 'F2C', 'FCD'];
        const peachBackgroundNameCols: number[] = [];
        users.forEach((user, index) => {
            const position = getUserPosition(user).toUpperCase();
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
            const newRow: unknown[] = [];
            newRow[0] = lecture.category;
            newRow[1] = lecture.title;
            // Initialize user columns with empty strings
            for (let i = 0; i < users.length; i++) {
                newRow[i + 2] = '';
            }
            newData.push(newRow);
        });

        // 7. Fill completion data
        const recentlyChangedCells: [number, number][] = [];
        const now = Date.now();
        const HOURS_24_MS = 24 * 60 * 60 * 1000;

        const videoMatchers = new Map(
            Array.from(watchTimeMap, ([email, records]) => [email, createWatchTimeReportMatcher(records)])
        );

        const isWithin24Hours = (d: Date | undefined) => {
            const age = d ? now - d.getTime() : NaN;
            return age >= 0 && age < HOURS_24_MS;
        };
        const verifiedVideoCompletions = new Map(Array.from(regularLogs, ([email, entries]) => [email,
            entries.filter(log => extractLogField(log.text, 'Evidence Type').toLowerCase() === 'video-watch'
                && extractLogField(log.text, 'Action').toLowerCase() === 'video 80% completed' && log.createdAt)
                .map(log => ({ title: extractLogField(log.text, 'Video Title'),
                    category: normalizeWatchTimeCategory(extractLogField(log.text, 'Category')), at: log.createdAt! })),
        ]));

        for (let row = REPORT_HEADER_ROW_COUNT; row < newData.length; row++) {
            const category = String(newData[row][0] || '').trim(); // A column (category)
            const lectureTitle = String(newData[row][1] || '').trim(); // B column (title)
            if (!lectureTitle) continue;

            const lectureIndex = row - REPORT_HEADER_ROW_COUNT;
            const lecture = lectures[lectureIndex];
            const source = rowSources[lectureIndex];
            const period = source === 'egd' ? getEgdReportPeriod(category, lectureTitle) : null;
            if (period) newData[row][1] = displayEgdMonthCode(lectureTitle);
            const cpxCase = source === 'cpx' ? getCpxReportCase(lectureTitle) : undefined;

            for (let col = 2; col < newData[NAME_HEADER_ROW_INDEX].length; col++) {
                if (col - 2 >= users.length) break;
                const user = users[col - 2];
                if (!getUserName(user)) continue;
                const email = normalizeLearnerEmail(getReportLearnerEmail(user));

                if (source === 'video') {
                    const matchVideo = videoMatchers.get(email);
                    const watchTime = matchVideo?.(lecture.watchTitle ?? lectureTitle, category)?.watchTime;
                    const totalPercentage = watchTime?.totalPercentage || 0;
                    const value = formatWatchTimeReportValue(totalPercentage);
                    newData[row][col] = value;
                    if (value === 'yes') {
                        let completedAt = watchTime?.completedAt;
                        const matchedCategory = normalizeWatchTimeCategory(watchTime?.category || category);
                        for (const log of verifiedVideoCompletions.get(email) ?? []) {
                            if (log.category === matchedCategory && watchTimeTitlesMatch(log.title, lecture.watchTitle ?? lectureTitle)
                                && (!completedAt || log.at < completedAt)) completedAt = log.at;
                        }
                        if (isWithin24Hours(completedAt)) recentlyChangedCells.push([row, col]);
                    }
                } else if (source === 'egd') {
                    const cases = period ? completedEgd.get(email + '::' + period) : undefined;
                    newData[row][col] = String(cases?.size ?? 0);
                    if (cases && Array.from(cases.values()).some(isWithin24Hours)) recentlyChangedCells.push([row, col]);
                } else {
                    const matches = (regularLogs.get(email) ?? []).filter(log => {
                        const fileName = log.path.split('/').pop() || log.path;
                        if (cpxCase !== undefined) {
                            return getCpxReportCase(fileName) === cpxCase;
                        }
                        const result = extractLogField(log.text, 'Result').toLowerCase();
                        if (/^EMT(?:-L)?$/i.test(lectureTitle) && result && result !== 'pass') return false;
                        return logLectureTitleMatches(
                            fileName,
                            lectureTitle,
                            log.text,
                            extractLogField(log.text, 'Name') || getUserName(user),
                            extractLogField(log.text, 'Position') || getUserPosition(user)
                        );
                    });
                    const passedEmtL = lecture.isEmtAssessment && emtLPasses.has(email);
                    newData[row][col] = matches.length || passedEmtL ? 'yes' : 'no';
                    if (matches.some(log => isWithin24Hours(log.createdAt)) ||
                        (passedEmtL && isWithin24Hours(emtLPasses.get(email)))) {
                        recentlyChangedCells.push([row, col]);
                    }
                }
            }
        }

        const applicability=await readReportApplicability(adminDb,getAdminStorage().bucket(),users,newData);
        const catalogueFields = new Set(['id','카테고리','카테고리명','category','Category','강의제목','제목','title','Title','동영상','동영상여부','video','isVideo','타입','type', ...(orderFieldName ? [orderFieldName] : [])]);
        return NextResponse.json({
            success: true,
            message: '레포트 작성이 완료되었습니다.',
            tableData: newData,
            inapplicableCells: applicability.cells, reportWarnings: applicability.warnings,
            ...(access.isAdmin && requestBody.includeRecipientEmails === true ? { recipientEmails: users.map(user => normalizeLearnerEmail(getReportLearnerEmail(user))) } : {}),
            recentlyChangedCells,
            peachBackgroundNameCols,
            ...(includeBackupContext ? { backupContext: {
                schemaVersion: 1, joiningInfoVersion:1, applicability: applicability.context, categories: normalizedCategories, capturedAt: now, templateBase64: fileBuffer.toString('base64'),
                catalogue: lectureItems.map(item=>Object.fromEntries(Object.entries(item).filter(([key])=>catalogueFields.has(key)))),
                contents: backupContents, learners: allLearners.map(user=>({ email: getReportLearnerEmail(user), name: getUserName(user), hospital: getUserHospital(user),
                    position: getUserPosition(user), joining:rosterJoiningInfo(user), '3월 근무': String(user['3월 근무'] ?? user['3월근무'] ?? '') })), accounts: Object.fromEntries(uidToEmail),
            } } : {}),
        });

    } catch (error) {
        console.error('Error generating report:', error);
        return NextResponse.json(
            {
                success: false,
                error: getErrorDetails(error).message || '레포트 작성 중 오류가 발생했습니다.'
            },
            { status: 500 }
        );
    }
}
