import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { readAdministratorDirectory } from '@/lib/auth-server';
import { GET as getEducationSchedule } from '@/app/api/admin/education-schedule/route';
import { POST as generateReport } from '@/app/api/instructor/generate-report/route';
import { readTrainingCycle, rosterAcademicYear } from '@/lib/training-cycle';
import { readRoster } from '@/lib/roster-auth-sync';
import { getRosterEmail, getRosterMailReceipt, isValidRosterEmail } from '@/lib/user-roster';
import { listPublishedEgdCases } from '@/lib/egd-completion-storage';
import { parseEgdCaseId } from '@/lib/egd-completion';
import type { EducationScheduleView } from '@/lib/education-schedule';
import { buildAutomaticPlan, categoryNames, createAutomaticPreview, createAdministratorPreview, summarizeEducation,
    PREVIEW_MODES, dueEducationModes, isInstitutionHospital, PILOT_INSTITUTION, scheduledModules,
    type AutomaticPlan, type PreviewReport, type PreviewRequest } from '@/lib/automatic-education';

import { createAutomaticMailer, deliverApprovedMails, koreanDate, prepareDelivery, readAutomaticSettings, setAutomaticEnabled } from '@/lib/automatic-education-delivery';

export const maxDuration = 300;
const headers = { 'Cache-Control': 'private, no-store' };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });

async function loadSchedule(request: NextRequest, year: string, institution: string) {
    const query = new URLSearchParams({ year, institution });
    const response = await getEducationSchedule(new NextRequest(new URL(`/api/admin/education-schedule?${query}`, request.url), { headers: request.headers }));
    if (!response.ok) return response;
    const view = await response.json() as EducationScheduleView;
    const sheet = view.sheets.find(item => item.isAnnualSchedule);
    if (!view.schedule || !sheet) return json({ error: `${year}년도 ${institution} 연간 일정표가 없습니다.` }, 404);
    return { plan: buildAutomaticPlan(year, view.schedule.version, sheet, institution), schedules: view.schedules };
}

async function loadPlan(request: NextRequest) {
    const state = await readTrainingCycle(getAdminDb());
    const year = String(rosterAcademicYear(state));
    const loaded = await loadSchedule(request, year, PILOT_INSTITUTION);
    return loaded instanceof NextResponse ? loaded : { ...loaded, phase: state.phase, cycleId: state.cycleId };
}

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    const today = koreanDate();
    let settings;
    try {
        settings = await readAutomaticSettings(getAdminDb());
        const statusOnly = request.nextUrl.searchParams.get('statusOnly') === '1';
        if (statusOnly && !settings.enabled) return json({ settings, today, dueModes: [] });
        const loaded = await loadPlan(request);
        if (loaded instanceof NextResponse) {
            if (statusOnly) return json({ settings, today, dueModes: [] });
            return json({ settings, today, ...(await loaded.json()) }, loaded.status);
        }
        const { plan, phase, cycleId, schedules } = loaded;
        const dueModes = settings.enabled && phase === 'active' ? dueEducationModes(plan, today) : [];
        if (statusOnly) return json({ settings, today, dueModes });
        return json({ plan, phase, cycleId, scheduleRevision: revision(plan.year, schedules), settings, today, dueModes });
    } catch { return json({ settings, today, error: 'AMC 자동관리 일정을 읽지 못했습니다.' }, 500); }
}

export async function PATCH(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const body = await request.json();
        if (typeof body?.enabled !== 'boolean') return json({ error: '활성화 상태를 확인해 주세요.' }, 400);
        const settings = await setAutomaticEnabled(getAdminDb(), body.enabled, access.uid);
        return json({ settings });
    } catch {
        return json({ error: '자동관리 상태를 저장하지 못했습니다.' }, 503);
    }
}

function revision(year: string, schedules: EducationScheduleView['schedules']) {
    return JSON.stringify((schedules ?? []).filter(item => item.year === year)
        .map(item => [item.institution, item.version]).sort((a, b) => a[0].localeCompare(b[0])));
}

function isPreviewRequest(body: unknown): body is PreviewRequest & { year: string; version: string; scheduleRevision: string; action?: 'send'; approvalDigest?: string } {
    if (!body || typeof body !== 'object') return false;
    const value = body as Record<string, unknown>;
    return typeof value.year === 'string' && /^\d{4}$/.test(value.year) && typeof value.version === 'string' &&
        typeof value.scheduleRevision === 'string' && typeof value.periodId === 'string' &&
        (value.action === undefined || (value.action === 'send' && typeof value.approvalDigest === 'string' && /^[a-f0-9]{64}$/.test(value.approvalDigest))) &&
        PREVIEW_MODES.some(item => item === value.mode) && Array.isArray(value.moduleIds) && value.moduleIds.length <= 200 &&
        (value.mode === 'summary' || value.moduleIds.length > 0) &&
        value.moduleIds.every(id => typeof id === 'string' && /^\d+$/.test(id));
}

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const body = await request.json();
        if (!isPreviewRequest(body)) return json({ error: '교육기간, 모듈 및 발송 유형 선택을 확인해 주세요.' }, 400);
        if (body.action === 'send' && !(await readAutomaticSettings(getAdminDb())).enabled)
            return json({ error: '자동관리가 비활성화되어 발송할 수 없습니다.' }, 409);
        const loaded = await loadPlan(request);
        if (loaded instanceof NextResponse) return loaded;
        const { plan, phase, cycleId, schedules } = loaded;
        if (plan.year !== body.year || plan.version !== body.version || revision(plan.year, schedules) !== body.scheduleRevision)
            return json({ error: '교육연도 또는 일정표 버전이 변경되었습니다. 최신 일정을 조회합니다.' }, 409);
        if (phase !== 'active') return json({ error: '교육주기 초기화 또는 명단 교체 중입니다. 학습이 재개된 뒤 확인해 주세요.' }, 409);
        let selected;
        try { selected = scheduledModules(plan, body); }
        catch (error) { return json({ error: error instanceof Error ? error.message : '모듈 선택을 확인해 주세요.' }, 400); }
        const db = getAdminDb();
        const [roster, admins] = await Promise.all([readRoster(db), readAdministratorDirectory(db)]);
        const records = roster.docs.map(doc => doc.data() ?? {}).map(data => ({ data,
            hospital: String(data['병원'] || data['병원명'] || data.hospital || '').trim(),
            email: getRosterEmail(data).toLowerCase(),
            position: String(data['직위'] || data['직책'] || data.position || '').trim(),
            name: String(data['이름'] || data['성명'] || data.name || '').trim(),
            active: ['yes', 'true', '1'].includes(String(data['활성상태'] ?? data.active ?? '').trim().toLowerCase()),
            educator: ['yes', 'true', '1'].includes(String(data['교육자'] ?? data.instructor ?? '').trim().toLowerCase()),
        })).filter(row => row.active);
        const summary = body.mode === 'summary';
        const otherInstitutions = summary ? (schedules ?? []).filter(item => item.year === plan.year && item.institution !== PILOT_INSTITUTION) : [];
        const otherPlans = await Promise.all(otherInstitutions.map(async item => {
            const result = await loadSchedule(request, plan.year, item.institution);
            if (result instanceof NextResponse || result.plan.version !== item.version)
                throw new Error('기관 일정 변경 또는 조회 실패');
            return result.plan;
        }));
        const plans: AutomaticPlan[] = [plan, ...otherPlans];
        const scoped = records.filter(row => plans.some(center => isInstitutionHospital(center.institution, row.hospital)));
        const isTrainee = (row: typeof records[number]) => !row.educator && ['R3', 'F1', 'F2', 'F2C', 'F2D', 'FCD'].includes(row.position.toUpperCase());
        const candidates = scoped.filter(isTrainee);
        const learners = candidates.filter(row => row.name && isValidRosterEmail(row.email));
        if (new Set(learners.map(row => row.email)).size !== learners.length) return json({ error: '활성 피교육자 명단에 중복 이메일이 있습니다. 먼저 명단을 확인해 주세요.' }, 409);
        const receivingEducators = scoped.filter(row => row.educator && getRosterMailReceipt(row.data) === 'yes' && isInstitutionHospital(PILOT_INSTITUTION, row.hospital));
        const educators = receivingEducators.filter(row => isValidRosterEmail(row.email)).map(row => row.email);
        const levels = new Set(learners.flatMap(row => row.position.toUpperCase() === 'F1' ? ['F1' as const] : /^(?:F2|F2C|F2D|FCD)$/i.test(row.position) ? ['F2' as const] : []));
        const modules = [ ...selected.modules, ...otherPlans.flatMap(center => center.periods.some(period => period.id === body.periodId) ? scheduledModules(center, body).modules : []) ];
        const categories = categoryNames(modules, levels);
        let report: PreviewReport = { tableData: [], recipientEmails: [] };
        if (learners.length && categories.length) {
            const response = await generateReport(new NextRequest(new URL('/api/instructor/generate-report', request.url), {
                method: 'POST', headers: { Authorization: request.headers.get('authorization') ?? '', 'Content-Type': 'application/json' },
                body: JSON.stringify({ hospitals: [...new Set(learners.map(row => row.hospital))], positions: [...new Set(learners.map(row => row.position))],
                    categories, includeRecipientEmails: true }),
            }));
            if (!response.ok) return json({ error: '기존 리포트 작성에 실패하여 미이수 판정을 보류했습니다.' }, 503);
            report = await response.json() as PreviewReport;
            if (!Array.isArray(report.recipientEmails) || !Array.isArray(report.tableData)) return json({ error: '리포트 대상과 학습 기록을 대조할 수 없습니다.' }, 503);
        }
        const counts: Record<string, number> = {};
        if (modules.some(module => module.mapping?.monthly)) {
            const bucket = getAdminStorage().bucket();
            const catalogues = await Promise.all([...levels].map(async level => ({ level, cases: await listPublishedEgdCases(bucket, level) })));
            for (const catalogue of catalogues) for (const item of catalogue.cases) {
                const lesion = parseEgdCaseId(catalogue.level, item.stem);
                if (lesion) counts[lesion.period] = (counts[lesion.period] ?? 0) + 1;
            }
        }
        const current = await readTrainingCycle(db);
        if (current.cycleId !== cycleId || current.phase !== 'active') return json({ error: '리포트 조회 중 교육주기가 변경되었습니다. 다시 확인해 주세요.' }, 409);
        const catalog = await getEducationSchedule(new NextRequest(new URL('/api/admin/education-schedule', request.url), { headers: request.headers }));
        if (!catalog.ok) return json({ error: '최신 일정표 목록을 확인하지 못했습니다.' }, 503);
        const verified = await catalog.json() as EducationScheduleView;
        if (revision(plan.year, verified.schedules) !== body.scheduleRevision)
            return json({ error: '리포트 조회 중 일정표가 변경되었습니다. 최신 일정을 조회합니다.' }, 409);
        const asOf = new Date().toISOString();
        const preview = summary
            ? createAdministratorPreview(plan, selected.period, admins.map(entry => entry.email), [
                ...plans.map(center => {
                    const centerLearners = learners.filter(row => isInstitutionHospital(center.institution, row.hospital));
                    if (!center.periods.some(period => period.id === body.periodId))
                        return { institution: center.institution, summaries: [], note: '해당 반월 일정 확인 필요' };
                    return { institution: center.institution,
                        summaries: summarizeEducation(center, body, centerLearners, report, counts).summaries,
                        ...(!centerLearners.length ? { note: '활성 피교육자 없음' } : {}) };
                }),
                ...[...new Set(records.filter(row => isTrainee(row) && !plans.some(center => isInstitutionHospital(center.institution, row.hospital))).map(row => row.hospital))]
                    .map(institution => ({ institution: institution || '기관 미지정', summaries: [], note: '연간 일정표 또는 기관명 확인 필요' })),
            ], asOf)
            : createAutomaticPreview(plan, body, learners, educators, report, counts, asOf);
        if (candidates.length > learners.length) preview.warnings.push(`피교육자 ${candidates.length - learners.length}명의 이름 또는 이메일 확인 필요 · 발송 대상에서 제외`);
        if (!summary && receivingEducators.length > educators.length) preview.warnings.push(`AMC 수신 교육자 ${receivingEducators.length - educators.length}명의 이메일 확인 필요 · 발송 대상에서 제외`);
        const context = { cycleId, year: plan.year, scheduleRevision: body.scheduleRevision, mode: body.mode, periodId: body.periodId };
        const delivery = await prepareDelivery(db, context, preview.mails);
        preview.delivery = delivery;
        if (body.action !== 'send') return json(preview);
        if (!delivery.enabled || !delivery.approvalDigest || body.approvalDigest !== delivery.approvalDigest)
            return json({ error: '발송 상태 또는 문안이 변경되었습니다. 최신 미리보기를 다시 확인해 주세요.', preview }, 409);
        let mailer;
        try { mailer = createAutomaticMailer(); }
        catch { return json({ error: '메일 서버 설정이 필요합니다.' }, 503); }
        try {
            const result = await deliverApprovedMails(db, context, delivery.settingsRevision, access, delivery, mailer.send);
            return json({ result });
        } finally { mailer.close(); }
    } catch (error) {
        console.error('AMC automatic education preview failed:', error instanceof Error ? error.name : 'Unknown');
        return json({ error: '일정 또는 학습 기록을 확인하지 못했습니다. 발송 예정 내용을 생성하지 않았습니다.' }, 503);
    }
}

