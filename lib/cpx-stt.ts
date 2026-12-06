const DEFAULT_STT_MODEL = 'gpt-4o-mini-transcribe';

const SUPPORTED_AUDIO_MIME_PREFIXES = [
    'audio/webm',
    'audio/wav',
    'audio/mpeg',
    'audio/mp4',
    'audio/mp3',
    'audio/mpga',
    'audio/m4a',
    'audio/ogg',
    'video/webm',
    'video/mp4',
];

const AUDIO_EXTENSIONS: Record<string, string> = {
    'audio/webm': 'webm',
    'video/webm': 'webm',
    'audio/wav': 'wav',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'mp4',
    'video/mp4': 'mp4',
    'audio/mpga': 'mpga',
    'audio/m4a': 'm4a',
    'audio/ogg': 'ogg',
};

type CpxSttKeywordItem = {
    keywords?: unknown;
};

export type CpxSttPromptScenario = {
    title?: string;
    chiefComplaint?: string;
    historyItems?: CpxSttKeywordItem[];
    negativeFindings?: CpxSttKeywordItem[];
    medications?: CpxSttKeywordItem[];
    pastHistory?: CpxSttKeywordItem[];
    socialHistory?: CpxSttKeywordItem[];
    examHistory?: CpxSttKeywordItem[];
};

const CPX_STT_SCENARIO_SECTIONS = [
    'historyItems',
    'negativeFindings',
    'medications',
    'pastHistory',
    'socialHistory',
    'examHistory',
] as const;

const MAX_SCENARIO_STT_KEYWORDS = 80;

export function getCpxSttModel(env: Record<string, string | undefined> = process.env as Record<string, string | undefined>): string {
    return env.CPX_STT_MODEL?.trim() || DEFAULT_STT_MODEL;
}

export function normalizeAudioMimeType(mimeType: string): string {
    return mimeType.split(';')[0]?.trim().toLowerCase() || '';
}

export function isSupportedAudioMimeType(mimeType: string): boolean {
    const normalized = normalizeAudioMimeType(mimeType);
    return SUPPORTED_AUDIO_MIME_PREFIXES.includes(normalized);
}

export function getSafeAudioFileName(mimeType: string): string {
    const normalized = normalizeAudioMimeType(mimeType);
    const extension = AUDIO_EXTENSIONS[normalized] || 'webm';
    return `cpx-recording.${extension}`;
}

function addUniqueKeyword(keywords: string[], seen: Set<string>, value: unknown): void {
    if (typeof value !== 'string') return;
    const keyword = value.trim();
    if (!keyword || seen.has(keyword)) return;
    seen.add(keyword);
    keywords.push(keyword);
}

export function collectCpxSttKeywords(
    scenario?: CpxSttPromptScenario | null,
    limit = MAX_SCENARIO_STT_KEYWORDS
): string[] {
    if (!scenario) return [];

    const keywords: string[] = [];
    const seen = new Set<string>();

    addUniqueKeyword(keywords, seen, scenario.title);
    addUniqueKeyword(keywords, seen, scenario.chiefComplaint);

    for (const section of CPX_STT_SCENARIO_SECTIONS) {
        const items = scenario[section];
        if (!Array.isArray(items)) continue;

        for (const item of items) {
            if (!Array.isArray(item?.keywords)) continue;

            for (const keyword of item.keywords) {
                addUniqueKeyword(keywords, seen, keyword);
                if (keywords.length >= limit) return keywords;
            }
        }
    }

    return keywords;
}

const CPX_TRANSCRIPTION_TERMS: Record<string, readonly string[]> = {
    cpx_01: ['연하곤란', '사레', '고형식', '연하통', '음식 역류', '진통소염제', '아스피린'],
    cpx_02: ['황달', '우상복부', '소양감', '회색 변', '지방변', '담석', '담낭염', '담낭절제술', '오한'],
    cpx_03: ['소화불량', '명치 통증', '조기 포만감', '복부팽만', '잔변감', '위내시경', '헬리코박터 제균 치료'],
    cpx_04: ['혈변', '선홍색', '점액변', '배변 절박감', '잔변감', '야간 배변', '구내염', '대장내시경'],
    cpx_05: ['우상복부 통증', '명치', '오한', '식은땀', '복부 초음파', '진통제', '삼겹살', '위내시경'],
    cpx_06: ['변비', '배변 곤란', '변비약', '완하제', '잔변감', '복부팽만', '딱딱한 변', '손가락으로 눌러'],
    cpx_07: ['토혈', '흑변', '아스피린', '진통소염제', '항응고제', '헬리코박터', '제균 치료', '헬리코박터 제균 치료', '위내시경', '간염'],
    cpx_08: ['설사', '배변 절박감', '잔변감', '복부팽만', '야간 설사', '유제품', '변비', '배변 후 복통'],
    cpx_09: ['구토', '오심', '분출성 구토', '위내시경', '체중 감소', '구토량', '음식물', '헬리코박터 제균 치료'],
    cpx_10: ['명치 통증', '옆구리', '등쪽 통증', '지방변', '황달', '혈당', '당뇨', '위내시경'],
};

const CPX_DURATION_TERMS = ['하루', '이틀', '사흘', '사흘 전', '나흘', '일주일', '두 주', '석 달'];

export function getCpxStructuredTranscriptionContext(caseId: string): { prompt: string; keywords: string[] } {
    const caseTerms = CPX_TRANSCRIPTION_TERMS[caseId] ?? [];
    const usesEradicationTerm = caseTerms.includes('헬리코박터 제균 치료');
    return {
        prompt: '한국어 환자 병력청취입니다. 들리는 질문만 전사하고 약품명, 시각, 수량, 기간과 부정어를 그대로 유지하세요. ' +
            '이틀, 사흘, 나흘, 일주일, 두 주, 석 달 같은 기간 표현을 발화 뜻대로 기록하세요.' +
            (usesEradicationTerm ? ' 들리는 경우 의학용어는 헬리코박터 제균 치료로 표기하세요.' : ''),
        keywords: [...caseTerms, ...CPX_DURATION_TERMS],
    };
}

export function normalizeCpxStructuredTranscript(caseId: string, text: string): string {
    return CPX_TRANSCRIPTION_TERMS[caseId]?.includes('헬리코박터 제균 치료')
        ? text.replace(/(?<![\p{L}\p{N}])재균(?=[ \t]*치료)/gu, '제균')
        : text;
}

export function buildCpxSttPrompt(scenario?: CpxSttPromptScenario | null): string {
    const scenarioKeywords = collectCpxSttKeywords(scenario);
    return [
        '한국어 CPX 환자 병력청취 훈련 중 의사가 말한 질문을 전사합니다.',
        '의학 문진 용어와 소화기 증상 표현을 정확히 보존하세요.',
        '자주 나오는 표현: 연하곤란, 삼킴곤란, 황달, 소화불량, 혈변, 흑변, 복통, 변비, 토혈, 설사, 구토, 상복부 통증, 명치 통증, 체중 감소, 발열, 오심, 복부팽만.',
        scenarioKeywords.length ? `현재 선택된 증례 관련 표현: ${scenarioKeywords.join(', ')}.` : '',
        '말하지 않은 내용을 추가하지 말고, 들린 질문만 자연스러운 한국어 문장으로 전사하세요.',
    ].filter(Boolean).join(' ');
}
