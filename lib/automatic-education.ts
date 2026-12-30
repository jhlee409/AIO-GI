import type { EducationScheduleSheet } from './education-schedule.ts';
import { EGD_VARIATION_REQUIRED_CODES } from './egd-variation.ts';
import { displayEgdMonthCode } from './egd-completion.ts';

export const PILOT_INSTITUTION = 'AMC';
export const AUTOMATIC_SCOPES = ['AMC', '세브란스', '한림대성심병원', 'all-centers'] as const;
export type AutomaticScope = typeof AUTOMATIC_SCOPES[number];
export const scopeLabel: Record<AutomaticScope, string> = { AMC: 'AMC', 세브란스: '세브란스', 한림대성심병원: '한림대성심병원', 'all-centers': '전 센터 관리자 종합' };
export function isAutomaticScope(value: unknown): value is AutomaticScope {
    return AUTOMATIC_SCOPES.some(scope => scope === value);
}
export function scopeInstitution(scope: AutomaticScope) {
    return scope === 'all-centers' ? PILOT_INSTITUTION : scope;
}
export const EDUCATION_AUDIENCES = ['learner', 'educator', 'administrator'] as const;
export type EducationAudience = typeof EDUCATION_AUDIENCES[number];
export const PREVIEW_MODES = ['start', 'progress', 'reminder', 'final', 'summary'] as const;
export type PreviewMode = typeof PREVIEW_MODES[number];
export const AUTOMATIC_MAIL_NOTICE = '본 메일은 AIO-GI 자동 교육관리 시스템에서 발송되었습니다. 교육기관의 사정에 따라 실제 일정이 변경될 수 있으므로 해당 교육기관 담당 교육자의 안내를 참고하시기 바랍니다.';
export const modeAudience: Record<PreviewMode, EducationAudience> = {
    start: 'learner', progress: 'learner', reminder: 'learner', final: 'educator', summary: 'administrator',
};
export const modeLabel: Record<PreviewMode, string> = {
    start: '시작 안내', progress: '중간 진도 안내', reminder: '마감 전 안내', final: '교육자 마감일 보고', summary: '관리자 전 센터 종합',
};
export interface EducationPeriod {
    id: string;
    month: number;
    half: 'first' | 'second';
    label: string;
    deadline: string;
    startDate: string;
}
interface ModuleMapping { category: string; titles: string[]; scope?: string; monthly?: boolean; }
export interface AutomaticModule {
    id: string;
    name: string;
    target: string;
    periodIds: string[];
    mapping?: ModuleMapping;
    note: string;
}
export interface AutomaticPlan { year: string; institution: string; version: string; periods: EducationPeriod[]; modules: AutomaticModule[]; }
export interface PreviewLearner { email: string; name: string; position: string; }
export interface PreviewRequest { periodId: string; mode: PreviewMode; moduleIds: string[]; }
export interface PendingMailGroup extends PreviewRequest {
    scope: AutomaticScope;
    periodLabel: string;
    dates: string[];
    count: number;
    approvalDigest: string;
}
export interface PreviewReport { tableData: unknown[][]; recipientEmails: string[]; }
export interface PreviewMail { audience: EducationAudience; to: string; plannedDate: string; subject: string; intro: string; columns: string[]; rows: string[][]; note: string; }
export interface PreviewModuleSummary { institution: string; moduleId: string; name: string; target: string; eligible: number; complete: number; incomplete: number; unknown: number; scope: string; deadline: string; untracked?: boolean; }
export interface DeliveryPreview { enabled: boolean; date: string; mails: PreviewMail[]; recordedCount: number; uncertainCount: number; approvalDigest: string; settingsRevision: string; retryVersions?: Record<string,string>; }
export interface AutomaticPreview { delivery?: DeliveryPreview; planVersion: string; period: EducationPeriod; mode: PreviewMode; asOf: string; summaries: PreviewModuleSummary[]; mails: PreviewMail[]; warnings: string[]; }

const BASIC = 'Simulator Basic Course';
const ADVANCED = 'Simulator Advanced Course';
const lecture = (category: string, titles: string[], scope?: string): ModuleMapping => ({ category, titles, ...(scope ? { scope } : {}) });
const practiceScope = '온라인 강의만 판정 · 실습은 교육자 확인';
const pblMapping = lecture('PBL F2', Array.from({ length: 14 }, (_, index) => 'PBL_F2_' + String(index + 1).padStart(2, '0')));
const MAPPINGS: Record<string, ModuleMapping> = {
    'memory test': lecture(BASIC, ['MT']),
    mt: lecture(BASIC, ['MT']),
    'basic orientation': lecture(BASIC, ['Sim']),
    '신임 전임의 orientation 및 emt시뮬레이터 교육': lecture(BASIC, ['Sim', 'EMT'], 'Basic orientation 시청·EMT 합격 판정 · 현장 교육은 교육자 확인'),
    sht: lecture(BASIC, ['SHT']),
    emt: lecture(BASIC, ['EMT']),
    'emt-l': lecture(BASIC, ['EMT']),
    'pbl f2': pblMapping,
    'f2 pbl': pblMapping,
    pbl: pblMapping,
    'dx egd 실전 강의 동영상': lecture('Dx EGD 실전 강의', ['SET', 'Stomach_malignant', 'Description_Impression', 'Duodenum', 'Biopsy_NBI', 'Photo_Report', 'Complication_Sedation', 'Stomach_benign', 'Lx_Phx_Esophagus']),
    'bx_or_no_bx 동영상': lecture('other lecture', ['Bx_or_no_Bx']),
    'egd variation 강의 동영상': lecture('EGD variation', EGD_VARIATION_REQUIRED_CODES,
        '각 영문 항목의 1번 영상 필수 · 2번 이후 선택 시청'),
    lht: lecture(ADVANCED, ['LHT']),
    'egd hemostasis 강의 및 실습: hemoclip': lecture(ADVANCED, ['Hemoclip'], practiceScope),
    'egd hemostasis 강의 및 실습: injecction': lecture(ADVANCED, ['Injection'], practiceScope),
    'egd hemostasis 강의 및 실습: injection': lecture(ADVANCED, ['Injection'], practiceScope),
    'egd hemostasis 강의 및 실습: evl': lecture(ADVANCED, ['EVL'], practiceScope),
    'egd hemostasis 강의 및 실습: apc': lecture(ADVANCED, ['APC'], practiceScope),
    'egd hemostasis 강의 및 실습: nexpowder': lecture(ADVANCED, ['NexPowder'], practiceScope),
    'peg 강의 및 실습': lecture(ADVANCED, ['PEG'], practiceScope),
    'ai patient hx taking 훈련 (10 cases)': lecture('AI Hx. taking training', Array.from({ length: 10 }, (_, index) => `CPX_${String(index + 1).padStart(2, '0')}`)),
    'egd lesion dx. 훈련 (매월 업로드)': { category: 'EGD lesion Dx', titles: [], monthly: true, scope: '리포트 증례 건수 · 교육월 마감 시 지정된 증례 수 기준' },
};

const normalized = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const hospitalAliases = [
    ['amc', '서울아산병원', '아산병원', 'asan medical center'],
    ['세브란스', '세브란스병원', '신촌세브란스', '신촌세브란스병원', '연세대학교 세브란스병원', 'severance'],
    ['한림대성심', '한림대평촌성심', '한림대성심병원', '한림대학교성심병원', '한림대학교 성심병원', '한림성심', '한림성심병원'],
];
export function isInstitutionHospital(institution: string, hospital: string) {
    const a = normalized(institution), b = normalized(hospital);
    return a === b || hospitalAliases.some(aliases => aliases.includes(a) && aliases.includes(b));
}
export function isAmcHospital(value: string) { return isInstitutionHospital(PILOT_INSTITUTION, value); }
function dateString(date: Date) { return date.toISOString().slice(0, 10); }
function shiftDate(date: Date, days: number) { return dateString(new Date(date.getTime() + days * 86400000)); }
function makePeriod(year: number, month: number, half: 'first' | 'second'): EducationPeriod {
    const deadline = half === 'first' ? new Date(Date.UTC(year, month - 1, 15)) : new Date(Date.UTC(year, month, 0));
    return { id: `${month}-${half}`, month, half, label: `${String(month).padStart(2, '0')}월 ${half === 'first' ? '전반' : '후반'}`,
        deadline: dateString(deadline), startDate: dateString(new Date(Date.UTC(year, month - 1, half === 'first' ? 1 : 16))) };
}

/** Read only explicit x marks in the published annual worksheet. */
export function buildAutomaticPlan(year: string, version: string, sheet: EducationScheduleSheet, institution = PILOT_INSTITUTION): AutomaticPlan {
    if (!sheet.isAnnualSchedule || !/^\d{4}$/.test(year)) throw new Error('연간 일정표의 형식을 확인해 주세요.');
    const byColumn = new Map<number, EducationPeriod>();
    for (const cell of sheet.rows[0]?.cells ?? []) {
        if (cell.column < 4) continue;
        const match = /^(\d{1,2})\s*월\s*(전|후)(?:반)?$/.exec(cell.text.trim());
        const month = Number(match?.[1]);
        if (match && month >= 2 && month <= 14) byColumn.set(cell.column, makePeriod(Number(year), month, match[2] === '전' ? 'first' : 'second'));
    }
    const periods = [...byColumn.values()].sort((a, b) => a.deadline.localeCompare(b.deadline));
    if (!periods.length) throw new Error('반월별 일정을 찾지 못했습니다.');
    const modules = sheet.rows.slice(1).flatMap(row => {
        const field = (column: number) => row.cells.find(cell => cell.column === column)?.text.trim() ?? '';
        const name = field(3), target = field(2);
        if (!name) return [];
        const marked = new Set(row.cells.flatMap(cell => normalized(cell.text) === 'x' && byColumn.has(cell.column) ? [byColumn.get(cell.column)!.id] : []));
        const recognized = Object.hasOwn(MAPPINGS, normalized(name)) && ['F1', 'F2', 'R3', '공통'].includes(target.toUpperCase()) ? MAPPINGS[normalized(name)] : undefined;
        const mapping = recognized?.category === 'PBL F2' && target.toUpperCase() !== 'F2' ? undefined : recognized;
        const periodIds = periods.filter(period => marked.has(period.id)).map(period => period.id);
        return [{ id: String(row.number), name, target, periodIds, mapping,
            note: mapping?.scope ?? (mapping ? '' : '리포트 대응 또는 현장 이수 확인 필요') }];
    });
    // Severance lists two continuation rows under the same F1 hemostasis block.
    // Inherit only an adjacent, explicitly identified hemostasis target with identical dates.
    if (isInstitutionHospital('세브란스', institution)) {
        for (let index = 1; index < modules.length; index++) {
            const current = modules[index], previous = modules[index - 1];
            const continuation = /^egd hemostasis 강의 및 실습: (injecction|injection|evl)$/.test(normalized(current.name));
            if (!current.target && continuation && /^egd hemostasis 강의 및 실습:/.test(normalized(previous.name)) &&
                previous.target === 'F1' && Number(current.id) === Number(previous.id) + 1 &&
                current.periodIds.length > 0 && current.periodIds.join(',') === previous.periodIds.join(',')) {
                const mapping = MAPPINGS[normalized(current.name)];
                if (!mapping) continue;
                current.target = previous.target;
                current.mapping = { ...mapping, scope: `${mapping.scope} · 동일 지혈술 일정 F1 배정` };
                current.note = current.mapping.scope!;
            }
        }
    }
    return { year, institution, version, periods, modules };
}

export function categoryNames(modules: AutomaticModule[], levels: ReadonlySet<'F1' | 'F2'> = new Set(['F1', 'F2'])) {
    return [...new Set(modules.flatMap(module => module.mapping?.monthly ? [...levels].map(level => `EGD lesion Dx ${level}`) : module.mapping ? [module.mapping.category] : []))];
}
export interface ModuleTiming {
    short: boolean;
    start: string;
    progress?: string;
    reminder: string;
    final: string;
}

// Each contiguous block is one occurrence. Monthly EGD is reset at the month boundary.
export function moduleTiming(plan: AutomaticPlan, module: AutomaticModule, periodId: string): ModuleTiming | undefined {
    const index = plan.periods.findIndex(period => period.id === periodId);
    if (index < 0 || !module.periodIds.includes(periodId)) return undefined;
    const adjacent = (left: EducationPeriod, right: EducationPeriod) =>
        module.periodIds.includes(left.id) && module.periodIds.includes(right.id) &&
        shiftDate(new Date(left.deadline), 1) === right.startDate &&
        (!module.mapping?.monthly || left.month === right.month);
    let first = index, last = index;
    while (first > 0 && adjacent(plan.periods[first - 1], plan.periods[first])) first--;
    while (last + 1 < plan.periods.length && adjacent(plan.periods[last], plan.periods[last + 1])) last++;
    const start = plan.periods[first].startDate, final = plan.periods[last].deadline;
    const short = first === last;
    return { short, start, final, reminder: shiftDate(new Date(final), short ? -1 : -2),
        ...(short ? {} : { progress: shiftDate(new Date(start), Math.floor((Date.parse(final) - Date.parse(start)) / 172800000)) }) };
}

export function eligibleModules(plan: AutomaticPlan, period: EducationPeriod, mode: PreviewMode) {
    return plan.modules.filter(module => {
        const timing = moduleTiming(plan, module, period.id);
        if (!timing) return false;
        if (mode === 'summary') return true;
        const date = timing[mode];
        return Boolean(module.mapping && date && date >= period.startDate && date <= period.deadline);
    });
}
export function dueEducationModes(plan: AutomaticPlan, date: string) {
    const period = plan.periods.find(period => period.startDate <= date && period.deadline >= date);
    if (!period) return [];
    return PREVIEW_MODES.flatMap(mode => {
        const modules = mode === 'summary' ? [] : eligibleModules(plan, period, mode).filter(module => moduleTiming(plan, module, period.id)?.[mode] === date);
        if (mode === 'summary' ? period.deadline !== date : !modules.length) return [];
        return [{ periodId: period.id, mode, moduleIds: modules.map(module => module.id) }];
    });
}

// Include every elapsed event in the active educational year, including today's events.
export function elapsedEducationModes(plan: AutomaticPlan, today: string, scope: AutomaticScope): PreviewRequest[] {
    return plan.periods.flatMap<PreviewRequest>(period => {
        if (period.startDate > today) return [];
        if (scope === 'all-centers') return period.deadline <= today ? [{ periodId: period.id, mode: 'summary' as const, moduleIds: [] }] : [];
        return PREVIEW_MODES.filter(mode => mode !== 'summary').flatMap(mode => {
            const moduleIds = eligibleModules(plan, period, mode).filter(module => {
                const date = moduleTiming(plan, module, period.id)?.[mode];
                return date !== undefined && date <= today;
            }).map(module => module.id);
            return moduleIds.length ? [{ periodId: period.id, mode, moduleIds }] : [];
        });
    });
}

export function scheduledModules(plan: AutomaticPlan, request: PreviewRequest) {
    const period = plan.periods.find(item => item.id === request.periodId);
    if (!period) throw new Error('교육기간을 선택해 주세요.');
    const eligible = eligibleModules(plan, period, request.mode);
    if (request.mode === 'summary') return { period, modules: eligible };
    const modules = eligible.filter(module => request.moduleIds.includes(module.id));
    if (!modules.length || modules.length !== new Set(request.moduleIds).size) throw new Error('선택한 발송 시점에 자동 판정할 모듈을 선택해 주세요.');
    return { period, modules };
}

const f2 = (position: string) => ['F2', 'F2C', 'F2D', 'FCD'].includes(position.toUpperCase());
function matchesTarget(target: string, person: PreviewLearner, monthly?: boolean) {
    const position = person.position.toUpperCase();
    if (monthly && position !== 'F1' && !f2(position)) return false;
    if (target === '공통') return position === 'R3' || position === 'F1' || f2(position);
    return target === 'F2' ? f2(position) : target === position;
}
interface Result { status: 'complete' | 'incomplete' | 'unknown'; detail: string; }
interface ResultRow { learner: PreviewLearner; module: AutomaticModule; deadline: string; plannedDate: string; result: Result; }
function reportLookup(report: PreviewReport) {
    const columns = new Map<string, number>();
    report.recipientEmails.forEach((email, index) => { if (!columns.has(email)) columns.set(email, index); });
    const key = (category: string, title: string) => {
        const group = normalized(category);
        const label = normalized(title);
        const monthTitle = /^egd lesion dx f[12]$/.test(group)
            ? displayEgdMonthCode(label) : label;
        return JSON.stringify([group, monthTitle]);
    };
    const rows = new Map<string, unknown[]>();
    for (const row of report.tableData.slice(3)) {
        const id = key(String(row[0] ?? ''), String(row[1] ?? ''));
        if (!rows.has(id)) rows.set(id, row);
    }
    return { columns, value: (category: string, title: string, column: number) =>
        String(rows.get(key(category, title))?.[column + 2] ?? '').trim().toLowerCase() };
}

function evaluate(module: AutomaticModule, person: PreviewLearner, period: EducationPeriod, report: ReturnType<typeof reportLookup>, counts: Record<string, number>): Result {
    const mapping = module.mapping!;
    const col = report.columns.get(person.email.toLowerCase());
    if (col === undefined) return { status: 'unknown', detail: '리포트 대상 확인 필요' };
    const value = (category: string, title: string) => report.value(category, title, col);
    if (mapping.monthly) {
        const level = f2(person.position) ? 'F2' : 'F1';
        const key = `${level}_${period.month}월`;
        const count = value(`EGD lesion Dx ${level}`, key);
        const target = counts[key];
        if (!/^\d+$/.test(count) || !target) return { status: 'unknown', detail: `${count ? count + '건 · ' : ''}등록 증례 수 또는 리포트 확인 필요` };
        return { status: Number(count) >= target ? 'complete' : 'incomplete', detail: `${count}/${target} 증례` };
    }
    const values = mapping.titles.map(title => ({ title, status: value(mapping.category, title) }));
    const completed = values.filter(item => item.status === 'yes').length;
    const unknown = values.filter(item => !/^(?:yes|no|\d+%)$/.test(item.status));
    const missing = values.filter(item => /^(?:no|\d+%)$/.test(item.status));
    if (unknown.length) return { status: 'unknown', detail: `${completed}/${values.length} 이수 · 항목 확인 필요 (${unknown.map(item => item.title).join(', ')})` };
    if (!missing.length) return { status: 'complete', detail: `${completed}/${values.length} 이수` };
    return { status: 'incomplete', detail: values.length === 1 ? (missing[0].status === 'no' ? '미이수' : missing[0].status) : `${completed}/${values.length} 이수 · ${missing.map(item => `${item.title} ${item.status === 'no' ? '' : item.status}`.trim()).join(', ')}` };
}

const resultLabel: Record<Result['status'], string> = { complete: '이수', incomplete: '미이수', unknown: '확인 필요' };

export function summarizeEducation(plan: AutomaticPlan, request: PreviewRequest, roster: PreviewLearner[],
    report: PreviewReport, counts: Record<string, number>) {
    const { period, modules } = scheduledModules(plan, request);
    const lookup = reportLookup(report);
    const rows: ResultRow[] = modules.flatMap(module => {
        const timing = moduleTiming(plan, module, period.id)!;
        return roster.filter(person => matchesTarget(module.target, person, module.mapping?.monthly)).map(learner => ({
            learner, module, deadline: timing.final, plannedDate: request.mode === 'summary' ? period.deadline : timing[request.mode]!,
            result: module.mapping ? evaluate(module, learner, period, lookup, counts) : { status: 'unknown' as const, detail: module.note },
        }));
    });
    const summaries: PreviewModuleSummary[] = modules.map(module => {
        const entries = rows.filter(row => row.module.id === module.id);
        return { institution: plan.institution, moduleId: module.id, name: module.name, target: module.target, eligible: entries.length,
            complete: entries.filter(row => row.result.status === 'complete').length,
            incomplete: entries.filter(row => row.result.status === 'incomplete').length,
            unknown: entries.filter(row => row.result.status === 'unknown').length,
            scope: module.mapping?.scope ?? (module.mapping ? '기존 리포트 판정' : module.note),
            deadline: moduleTiming(plan, module, period.id)!.final, untracked: !module.mapping };
    });
    return { period, rows, summaries };
}

function mailNote(date: string) {
    return `발송 예정일 ${date} · 현재 조회한 학습 기록 기준 미리보기
${AUTOMATIC_MAIL_NOTICE}
https://amcgi-bulletin.web.app/`;
}
function byDate(rows: ResultRow[]) {
    const dates = [...new Set(rows.map(row => row.plannedDate))].sort();
    return dates.map(date => ({ date, rows: rows.filter(row => row.plannedDate === date) }));
}

export function createAutomaticPreview(plan: AutomaticPlan, request: PreviewRequest, roster: PreviewLearner[],
    educators: string[], report: PreviewReport, counts: Record<string, number>, asOf: string): AutomaticPreview {
    const { period, rows, summaries } = summarizeEducation(plan, request, roster, report, counts);
    const mails: PreviewMail[] = [];
    const heading = `[AIO-GI][${plan.institution}] ${period.label} ${modeLabel[request.mode]}`;
    if (modeAudience[request.mode] === 'learner') {
        for (const person of roster) {
            const pending = rows.filter(row => row.learner.email === person.email &&
                (request.mode === 'start' || row.result.status === 'incomplete'));
            for (const group of byDate(pending)) mails.push({ audience: 'learner', to: person.email, plannedDate: group.date, subject: heading,
                intro: request.mode === 'start' ? `${person.name} 선생님, 오늘 시작하는 교육 모듈과 마감일을 안내드립니다.` :
                    `${person.name} 선생님, ${request.mode === 'progress' ? '교육 중간 진도를 확인해' : '마감 전에 남은 교육을 마쳐'} 주세요.`,
                columns: ['모듈', '판정', '현재 진행', '최종 마감', '판정 범위'],
                rows: group.rows.map(row => [row.module.name, resultLabel[row.result.status], row.result.detail, row.deadline, row.module.mapping?.scope ?? '기존 리포트']), note: mailNote(group.date) });
        }
    }
    if (request.mode === 'final') {
        for (const group of byDate(rows)) for (const to of [...new Set(educators)]) mails.push({
            audience: 'educator', to, plannedDate: group.date, subject: heading + ' · 소속 교육기관',
            intro: `${plan.institution} 교육 현황입니다. 오늘 종료되는 모듈의 피교육자별 이수 결과를 정리했습니다.`,
            columns: ['피교육자', '직위', '모듈', '판정', '진행', '마감', '판정 범위'],
            rows: group.rows.map(row => [row.learner.name, row.learner.position, row.module.name, resultLabel[row.result.status], row.result.detail, row.deadline, row.module.mapping?.scope ?? '기존 리포트']), note: mailNote(group.date) });
    }
    const warnings = summaries.filter(item => item.unknown).map(item => `${item.name}: ${item.unknown}명의 판정 확인 필요 · 개인 미이수 알림 대상에서 제외`);
    if (request.mode === 'final' && !educators.length) warnings.push(`${plan.institution} 메일수신여부 yes인 활성 교육자가 없습니다.`);
    if (!rows.length) warnings.push('선택한 모듈에 해당하는 활성 피교육자가 없습니다.');
    return { planVersion: plan.version, period, mode: request.mode, asOf, summaries, mails, warnings };
}

export function createAdministratorPreview(plan: AutomaticPlan, period: EducationPeriod, administrators: string[],
    centers: { institution: string; summaries: PreviewModuleSummary[]; note?: string }[], asOf: string): AutomaticPreview {
    const summaries = centers.flatMap(center => center.summaries);
    const rows = centers.flatMap(center => center.summaries.length
        ? center.summaries.map(row => [center.institution, row.name, row.target || '미지정', row.untracked && !row.eligible ? '확인 필요' : String(row.eligible),
            row.untracked ? '—' : String(row.complete), row.untracked ? '—' : String(row.incomplete),
            row.untracked ? '현장·대상 확인' : String(row.unknown), row.deadline, row.scope])
        : [[center.institution, center.note ?? '해당 기간 배정 없음', '—', '—', '—', '—', '—', '—', '—']]);
    const mails: PreviewMail[] = [...new Set(administrators)].map(to => ({
        audience: 'administrator', to, plannedDate: period.deadline, subject: `[AIO-GI] ${period.label} 전체 교육기관 종합 현황`,
        intro: '전체 교육기관의 반월 교육 현황을 정리했습니다. 진행 중인 모듈과 종료 모듈의 현재 이수 집계입니다.',
        columns: ['기관', '모듈', '직위', '대상', '이수', '미이수', '확인 필요', '모듈 마감', '판정 범위'], rows, note: mailNote(period.deadline),
    }));
    return { planVersion: plan.version, period, mode: 'summary', asOf, summaries, mails,
        warnings: centers.flatMap(center => center.note ? [`${center.institution}: ${center.note}`] : []) };
}
