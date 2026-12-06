export const WATCH_TIME_COMPLETION_THRESHOLD_PERCENT = 80;
export const ELAPSED_PLAYBACK_TRACKING_METHOD = 'elapsed-playback-v1';
export const GENERAL_VIDEO_REPORT_CATEGORY = '일반 콘텐츠 동영상';

export const COURSE_DEMONSTRATION_REPORT_TITLES = {
    'Simulator Basic Course': [
        'Memory Training Demo',
        'SHT Orientation',
        'SHT Expert Demo',
        'EMT Orientation',
        'EMT Exemplary',
        'EMT-L Exemplary',
    ],
    'Simulator Advanced Course': ['LHT Orientation', 'LHT Expert Demo'],
} as const;

export type VideoCompletionMode = 'percentage' | 'onPlay' | 'none';

export interface VideoWatchRoutineTrackingOptions {
    completionMode?: VideoCompletionMode;
}

export const TRACKED_F1_WATCH_TIME_LECTURE_TITLES = [
    'Complication_Sedation',
    'Description_Impression',
    'Photo_Report',
    'Biopsy_NBI',
    'Stomach_benign',
    'Stomach_malignant',
    'Duodenum',
    'Lx_Phx_Esophagus',
    'SET',
    'Bx_or_no_Bx',
    '내과전공의를 위한 NVUGIB Mx의 기초',
    'Fundamentals_of_NVUGIB_Management',
    'Hemoclip',
    'Injection',
    'APC',
    'NexPowder',
    'EVL',
    'PEG',
    'NVUGIB 총론 강의',
    'Stent_Eso_GEjunction',
];

/** These lectures only earn an instructor log after 80% viewing. */
const COMPLETION_LOG_VIDEO_ITEMS: Record<string, string> = {
    PEG: 'PEG',
    'NVUGIB 총론 강의': 'NVUGIB_overview',
    '내과전공의를 위한 NVUGIB Mx의 기초': 'NVUGIB_Mx_basics_for_residents',
    EUS_basic: 'EUS_basic',
    EUS_SET: 'EUS_SET',
    EUS_case: 'EUS_case',
};

export function getWatchTimeCompletionLogItem(videoTitle?: string | null): string | null {
    if (!videoTitle) return null;
    const title = Object.keys(COMPLETION_LOG_VIDEO_ITEMS)
        .find(candidate => watchTimeTitlesMatch(candidate, videoTitle));
    return title ? COMPLETION_LOG_VIDEO_ITEMS[title] : null;
}

export const HEMOSTASIS_CASE_VIDEO_TITLES = [
    'angiodysplasia_01', 'angiodysplasia_02', 'barogenic_tear_01',
    'cancer_bleeding_01', 'cancer_bleeding_02',
    'Dieulafoy_01', 'Dieulafoy_02', 'Dieulafoy_03',
    'diffuse_oozing_01', 'MW_tear_01', 'MW_tear_02',
    'ESD_ulcer_01', 'ESD_ulcer_02',
    'ulcer_base_01', 'ulcer_base_02', 'ulcer_base_03',
];

export function resolveHemostasisCaseTitle(title?: string | null): string | undefined {
    const normalized = normalizeWatchTimeTitle(title);
    return HEMOSTASIS_CASE_VIDEO_TITLES.find(caseTitle =>
        normalized === normalizeWatchTimeTitle(caseTitle) ||
        normalized.includes(normalizeWatchTimeTitle(caseTitle))
    );
}

export function isHemostasisCaseVideo(title?: string | null): boolean {
    return Boolean(resolveHemostasisCaseTitle(title));
}

const WATCH_TIME_TITLE_ALIASES = [
    ['Sim', 'SIM Orientation', 'Basic orientation', '1. Basic orientation', 'simulation_center_orientation'],
    ['PEG', '7. PEG', 'PEG_orientation'],
    ['NVUGIB 총론 강의', 'NVUGIB_overview', '1. NVUGIB 총론 강의'],
    [
        '내과전공의를 위한 NVUGIB Mx의 기초',
        'Fundamentals_of_NVUGIB_Management',
        'Fundamentals_of_NVUGIB_Management.mp4',
        'NVUGIB_Mx_basics_for_residents',
    ],
];

function normalizeWatchTimeTitle(title?: string | null): string {
    return String(title || '')
        .toLowerCase()
        .replace(/\.(mp4|avi|mov|wmv|flv|webm)$/i, '')
        .replace(/::/g, ' ')
        .replace(/[_\s]+/g, ' ')
        .trim();
}

const canonicalWatchTimeTitles = new Map(
    WATCH_TIME_TITLE_ALIASES.flatMap(group =>
        group.map(title => [normalizeWatchTimeTitle(title), normalizeWatchTimeTitle(group[0])] as const)
    )
);

function watchTimeTitleKey(title?: string | null): string {
    const normalized = normalizeWatchTimeTitle(title);
    return canonicalWatchTimeTitles.get(normalized) ?? normalized;
}

export function isTrackedF1WatchTimeLecture(videoTitle?: string | null): boolean {
    const normalizedTitle = normalizeWatchTimeTitle(videoTitle);
    if (!normalizedTitle) return false;

    return TRACKED_F1_WATCH_TIME_LECTURE_TITLES.some(title => watchTimeTitlesMatch(normalizedTitle, title));
}

export function watchTimeTitlesMatch(a?: string | null, b?: string | null): boolean {
    const key = watchTimeTitleKey(a);
    return Boolean(key) && key === watchTimeTitleKey(b);
}

export function isAdvancedF1WatchTimeCategory(category?: string | null): boolean {
    const normalizedCategory = String(category || '').toLowerCase().replace(/\s+/g, ' ').trim();
    return normalizedCategory === 'advanced-f1' ||
        normalizedCategory.includes('advanced course for f1') ||
        normalizedCategory.includes('dx egd 실전 강의') ||
        normalizedCategory.includes('emergency egd') ||
        normalizedCategory.includes('other lecture') ||
        normalizedCategory.includes('nvugib') ||
        normalizedCategory.includes('simulator advanced course');
}

export function isTrackedF1WatchTimeVideo(videoTitle?: string | null, category?: string | null): boolean {
    return isAdvancedF1WatchTimeCategory(category) && isTrackedF1WatchTimeLecture(videoTitle);
}

/** Controls the existing course exit check. The shared player records every signed-in session. */
export function shouldVerifyVideoCompletionOnExit(
    videoTitle?: string | null,
    category?: string | null,
    options: VideoWatchRoutineTrackingOptions = {}
): boolean {
    if (options.completionMode === 'percentage') {
        return true;
    }

    if (options.completionMode === 'onPlay' || options.completionMode === 'none') {
        return false;
    }

    return isTrackedF1WatchTimeVideo(videoTitle, category);
}

/** The older lecture list omits the video flag on its existing course rows. */
export function isVideoReportRow(title: string, category: string, videoFlag: boolean): boolean {
    if (videoFlag) return true;
    const cat = normalizeWatchTimeCategory(category);
    if (cat === 'egd variation') return /^[a-z]\d+$/i.test(title.trim());
    if (cat === 'simulator basic course') {
        return watchTimeTitlesMatch(title, 'Sim') ||
            COURSE_DEMONSTRATION_REPORT_TITLES['Simulator Basic Course'].some(item => watchTimeTitlesMatch(item, title));
    }
    if (cat === 'advanced course for f2') {
        return ['EUS_basic', 'EUS_SET', 'EUS_case', 'Stent_Eso_GEjunction']
            .some(item => watchTimeTitlesMatch(title, item));
    }
    if (cat === 'advanced course for f1' || cat === 'simulator advanced course') {
        return isTrackedF1WatchTimeLecture(title) || isHemostasisCaseVideo(title) ||
            (cat === 'simulator advanced course' &&
                COURSE_DEMONSTRATION_REPORT_TITLES['Simulator Advanced Course'].some(item => watchTimeTitlesMatch(item, title)));
    }
    return false;
}

export interface WatchTimeReportEntry {
    totalPercentage: number;
    duration: number;
    category?: string;
    videoUrl?: string;
    lastUpdated?: Date;
}

export interface WatchTimeReportMatch<T extends WatchTimeReportEntry = WatchTimeReportEntry> {
    key: string;
    watchTime: T;
    score: number;
}

export function normalizeWatchTimeCategory(category?: string | null): string {
    const lower = String(category || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (lower === 'basic' || lower === 'basic course') return 'simulator basic course';
    if (lower.startsWith('advanced course for f1') ||
        ['advanced-f1', 'dx egd 실전 강의', 'emergency egd', 'other lecture', '치료 내시경 임상'].includes(lower)) {
        return 'advanced course for f1';
    }
    if (lower.startsWith('advanced course for f2') ||
        ['advanced-f2', 'eus', '진단 eus 강의'].includes(lower)) {
        return 'advanced course for f2';
    }
    return lower;
}

export function createWatchTimeReportMatcher<T extends WatchTimeReportEntry>(userWatchTimes: Map<string, T>) {
    const byTitle = new Map<string, Array<{
        key: string;
        watchTime: T;
        category: string;
        qualified: boolean;
    }>>();

    for (const [key, watchTime] of userWatchTimes) {
        const recordCategory = normalizeWatchTimeCategory(watchTime.category);
        if (recordCategory === GENERAL_VIDEO_REPORT_CATEGORY) continue;

        const separator = key.indexOf('::');
        const qualified = separator >= 0;
        const title = watchTimeTitleKey(qualified ? key.slice(separator + 2) : key.trim());
        if (!title) continue;
        if (!byTitle.has(title)) byTitle.set(title, []);
        byTitle.get(title)!.push({
            key,
            watchTime,
            category: qualified ? normalizeWatchTimeCategory(key.slice(0, separator)) : recordCategory,
            qualified,
        });
    }

    return (lectureTitle?: string | null, category?: string | null): WatchTimeReportMatch<T> | null => {
        const resolvedTitle = String(resolveHemostasisCaseTitle(lectureTitle) || lectureTitle || '').trim();
        if (!resolvedTitle) return null;

        const reportCategory = normalizeWatchTimeCategory(category);
        if (reportCategory === GENERAL_VIDEO_REPORT_CATEGORY) {
            const key = GENERAL_VIDEO_REPORT_CATEGORY + '::' + lectureTitle;
            const watchTime = userWatchTimes.get(key);
            return watchTime && lectureTitle ? { key, watchTime, score: 100 } : null;
        }

        const candidates = byTitle.get(watchTimeTitleKey(resolvedTitle));
        if (!candidates) return null;

        const permitsCategoryAlias = Boolean(getWatchTimeCompletionLogItem(resolvedTitle));
        let best: WatchTimeReportMatch<T> | null = null;
        for (const { key, watchTime, category: recordCategory, qualified } of candidates) {
            const sameCategory = recordCategory === reportCategory;
            if (!sameCategory && (qualified || recordCategory) && !permitsCategoryAlias) continue;
            const score = qualified ? (sameCategory ? 100 : 80) : (sameCategory ? 90 : 70);
            if (!best || watchTime.totalPercentage > best.watchTime.totalPercentage ||
                (watchTime.totalPercentage === best.watchTime.totalPercentage && score > best.score)) {
                best = { key, watchTime, score };
            }
        }
        return best;
    };
}

export function findWatchTimeReportMatch<T extends WatchTimeReportEntry>(
    userWatchTimes: Map<string, T>,
    lectureTitle?: string | null,
    category?: string | null
): WatchTimeReportMatch<T> | null {
    return createWatchTimeReportMatcher(userWatchTimes)(lectureTitle, category);
}

export function hasMetVideoWatchThreshold(watchedTime: number, duration: number): boolean {
    return Number.isFinite(duration) && duration > 0 && Number.isFinite(watchedTime) &&
        watchedTime * 100 >= duration * WATCH_TIME_COMPLETION_THRESHOLD_PERCENT;
}

export function formatWatchTimeReportValue(totalPercentage: number): string {
    if (!Number.isFinite(totalPercentage) || totalPercentage <= 0) {
        return '0%';
    }

    if (totalPercentage >= WATCH_TIME_COMPLETION_THRESHOLD_PERCENT) {
        return 'yes';
    }

    return `${Math.floor(totalPercentage)}%`;
}
