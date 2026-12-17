import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { readAdministratorDirectory } from '@/lib/auth-server';
import { EducationScheduleReadError, listEducationScheduleCatalog, readEducationScheduleSheets, type EducationScheduleEntry } from '@/lib/education-schedule-storage';
import type { Bucket } from '@google-cloud/storage';
import { POST as generateReport } from '@/app/api/instructor/generate-report/route';
import { readTrainingCycle, rosterAcademicYear } from '@/lib/training-cycle';
import { readRoster } from '@/lib/roster-auth-sync';
import { getRosterEmail, getRosterMailReceipt, isValidRosterEmail } from '@/lib/user-roster';
import { listPublishedEgdCases } from '@/lib/egd-completion-storage';
import { parseEgdCaseId } from '@/lib/egd-completion';
import { buildAutomaticPlan, categoryNames, createAutomaticPreview, createAdministratorPreview, summarizeEducation,
    PREVIEW_MODES, dueEducationModes, elapsedEducationModes, isInstitutionHospital, PILOT_INSTITUTION, scheduledModules, AUTOMATIC_SCOPES, isAutomaticScope, scopeInstitution, type AutomaticScope,
    type AutomaticPlan, type AutomaticModule, type PendingMailGroup, type PreviewReport, type PreviewRequest } from '@/lib/automatic-education';

import { createAutomaticMailer, deliverApprovedMails, declineApprovedMails, declineApprovedMailGroups, bulkDeclineDigest, koreanDate, prepareDelivery, pendingDeliveryMails, readCycleDeliveryRecords, readAutomaticSettings, readAutomaticSettingsByScope, setAutomaticEnabled, type AutomaticSettingsByScope } from '@/lib/automatic-education-delivery';

export const maxDuration = 300;
const headers = { 'Cache-Control': 'private, no-store' };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers });

async function loadSchedule(bucket: Bucket, catalog: EducationScheduleEntry[], year: string, institution: string) {
    const entry = catalog.find(item => item.schedule.year === year && item.schedule.institution === institution);
    if (!entry) return json({ error: `${year}년도 ${institution} 연간 일정표가 없습니다.` }, 404);
    try {
        const sheets = await readEducationScheduleSheets(bucket, entry);
        const sheet = sheets.find(item => item.isAnnualSchedule);
        if (!sheet) return json({ error: `${year}년도 ${institution} 연간 일정표가 없습니다.` }, 404);
        return { plan: buildAutomaticPlan(year, entry.schedule.version, sheet, institution) };
    } catch (error) {
        if (error instanceof EducationScheduleReadError) return json({ error: error.message }, error.status);
        throw error;
    }
}

async function loadPlan(scope: AutomaticScope, bucket: Bucket) {
    const [state, catalog] = await Promise.all([readTrainingCycle(getAdminDb()), listEducationScheduleCatalog(bucket)]);
    const year = String(rosterAcademicYear(state));
    const loaded = await loadSchedule(bucket, catalog, year, scopeInstitution(scope));
    return loaded instanceof NextResponse ? loaded : { ...loaded, catalog, phase: state.phase, cycleId: state.cycleId };
}

function dueForScope(plan: AutomaticPlan, scope: AutomaticScope, today: string) {
    return dueEducationModes(plan, today).filter(item => (item.mode === 'summary') === (scope === 'all-centers'))
        .map(item => ({ ...item, scope }));
}

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    const today = koreanDate();
    const scope = request.nextUrl.searchParams.get('scope') ?? PILOT_INSTITUTION;
    if (!isAutomaticScope(scope)) return json({ error: '교육기관을 선택해 주세요.' }, 400);
    let settingsByScope;
    try {
        const db = getAdminDb();
        settingsByScope = await readAutomaticSettingsByScope(db);
        const settings = settingsByScope[scope];
        if (request.nextUrl.searchParams.get('pendingOnly') === '1') return await pendingStatus(request, settingsByScope, today);
        if (request.nextUrl.searchParams.get('statusOnly') === '1') {
            const activeScopes = AUTOMATIC_SCOPES.filter(item => settingsByScope![item].enabled);
            if (!activeScopes.length) return json({ settingsByScope, today, dueModes: [] });
            const cycle = await readTrainingCycle(db);
            if (cycle.phase !== 'active') return json({ settingsByScope, today, dueModes: [] });
            const year = String(rosterAcademicYear(cycle));
            const institutions = [...new Set(activeScopes.map(scopeInstitution))];
            const bucket = getAdminStorage().bucket();
            const catalog = await listEducationScheduleCatalog(bucket);
            const loaded = await Promise.all(institutions.map(institution => loadSchedule(bucket, catalog, year, institution)));
            const dueModes = activeScopes.flatMap(item => {
                const entry = loaded[institutions.indexOf(scopeInstitution(item))];
                return entry instanceof NextResponse ? [] : dueForScope(entry.plan, item, today);
            });
            return json({ settingsByScope, today, dueModes });
        }
        const bucket = getAdminStorage().bucket();
        const loaded = await loadPlan(scope, bucket);
        if (loaded instanceof NextResponse) return json({ settings, settingsByScope, scope, today, ...(await loaded.json()) }, loaded.status);
        const { plan, phase, cycleId, catalog } = loaded;
        const dueModes = settings.enabled && phase === 'active' ? dueForScope(plan, scope, today) : [];
        return json({ plan, phase, cycleId, scheduleRevision: revision(plan.year, catalog), settings, settingsByScope, scope, today, dueModes });
    } catch { return json({ settings: settingsByScope?.[scope], settingsByScope, scope, today, error: '자동관리 일정을 읽지 못했습니다.' }, 500); }
}

export async function PATCH(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const body = await request.json();
        const scope: unknown = body?.scope ?? PILOT_INSTITUTION;
        if (typeof body?.enabled !== 'boolean' || (!isAutomaticScope(scope) && scope !== 'all'))
            return json({ error: '교육기관과 활성화 상태를 확인해 주세요.' }, 400);
        const settingsByScope = await setAutomaticEnabled(getAdminDb(), body.enabled, access.uid, scope);
        return json({ settings: settingsByScope[scope === 'all' ? PILOT_INSTITUTION : scope], settingsByScope });
    } catch {
        return json({ error: '자동관리 상태를 저장하지 못했습니다.' }, 503);
    }
}

function revision(year: string, catalog: EducationScheduleEntry[]) {
    return JSON.stringify(catalog.filter(item => item.schedule.year === year)
        .map(item => [item.schedule.institution, item.schedule.version, item.path, item.generation ?? ''])
        .sort((a, b) => a[0].localeCompare(b[0])));
}

function isPreviewRequest(body: unknown): body is PreviewRequest & { year: string; version: string; scheduleRevision: string; action?: 'send' | 'decline'; approvalDigest?: string; scope?: AutomaticScope } {
    if (!body || typeof body !== 'object') return false;
    const value = body as Record<string, unknown>;
    return typeof value.year === 'string' && /^\d{4}$/.test(value.year) && typeof value.version === 'string' &&
        typeof value.scheduleRevision === 'string' && typeof value.periodId === 'string' &&
        (value.action === undefined || ((value.action === 'send' || value.action === 'decline') && typeof value.approvalDigest === 'string' && /^[a-f0-9]{64}$/.test(value.approvalDigest))) &&
        PREVIEW_MODES.some(item => item === value.mode) &&
        (value.scope === undefined || (isAutomaticScope(value.scope) && (value.scope === 'all-centers') === (value.mode === 'summary'))) &&
        Array.isArray(value.moduleIds) && value.moduleIds.length <= 200 &&
        (value.mode === 'summary' || value.moduleIds.length > 0) &&
        value.moduleIds.every(id => typeof id === 'string' && /^\d+$/.test(id));
}

async function loadPreviewData(request: NextRequest, bucket: Bucket, plans: AutomaticPlan[], modules: AutomaticModule[]) {
    const [roster, admins] = await Promise.all([readRoster(getAdminDb()), readAdministratorDirectory(getAdminDb())]);
    const records = roster.docs.map(doc => doc.data() ?? {}).map(data => ({ data,
        hospital: String(data['병원'] || data['병원명'] || data.hospital || '').trim(),
        email: getRosterEmail(data).toLowerCase(),
        position: String(data['직위'] || data['직책'] || data.position || '').trim(),
        name: String(data['이름'] || data['성명'] || data.name || '').trim(),
        active: ['yes', 'true', '1'].includes(String(data['활성상태'] ?? data.active ?? '').trim().toLowerCase()),
        educator: ['yes', 'true', '1'].includes(String(data['교육자'] ?? data.instructor ?? '').trim().toLowerCase()),
    })).filter(row => row.active);
    const scoped = records.filter(row => plans.some(center => isInstitutionHospital(center.institution, row.hospital)));
    const isTrainee = (row: typeof records[number]) => !row.educator && ['R3', 'F1', 'F2', 'F2C', 'F2D', 'FCD'].includes(row.position.toUpperCase());
    const candidates = scoped.filter(isTrainee);
    const learners = candidates.filter(row => row.name && isValidRosterEmail(row.email));
    if (new Set(learners.map(row => row.email)).size !== learners.length) return json({ error: '활성 피교육자 명단에 중복 이메일이 있습니다. 먼저 명단을 확인해 주세요.' }, 409);
    const levels = new Set(learners.flatMap(row => row.position.toUpperCase() === 'F1' ? ['F1' as const] : /^(?:F2|F2C|F2D|FCD)$/i.test(row.position) ? ['F2' as const] : []));
    const categories = categoryNames(modules, levels);
    let report: PreviewReport = { tableData: [], recipientEmails: [] };
    const [response, catalogues] = await Promise.all([
        learners.length && categories.length ? generateReport(new NextRequest(new URL('/api/instructor/generate-report', request.url), {
            method: 'POST', headers: { Authorization: request.headers.get('authorization') ?? '', 'Content-Type': 'application/json' },
            body: JSON.stringify({ hospitals: [...new Set(learners.map(row => row.hospital))], positions: [...new Set(learners.map(row => row.position))],
                categories, includeRecipientEmails: true }),
        })) : null,
        modules.some(module => module.mapping?.monthly)
            ? Promise.all([...levels].map(async level => ({ level, cases: await listPublishedEgdCases(bucket, level) }))) : [],
    ]);
    if (response) {
        if (!response.ok) return json({ error: '기존 리포트 작성에 실패하여 미이수 판정을 보류했습니다.' }, 503);
        report = await response.json() as PreviewReport;
        if (!Array.isArray(report.recipientEmails) || !Array.isArray(report.tableData)) return json({ error: '리포트 대상과 학습 기록을 대조할 수 없습니다.' }, 503);
    }
    const counts: Record<string, number> = {};
    for (const catalogue of catalogues) for (const item of catalogue.cases) {
        const lesion = parseEgdCaseId(catalogue.level, item.stem);
        if (lesion) counts[lesion.period] = (counts[lesion.period] ?? 0) + 1;
    }

    return { records, candidates, learners, report, counts, admins };
}

function buildPreview(plan: AutomaticPlan, body: PreviewRequest, plans: AutomaticPlan[], data: Exclude<Awaited<ReturnType<typeof loadPreviewData>>, NextResponse>, asOf: string) {
    const summary = body.mode === 'summary';
    const { records, admins, report, counts } = data;
    const inScope = (hospital: string) => plans.some(center => isInstitutionHospital(center.institution, hospital));
    const learners = data.learners.filter(row => inScope(row.hospital));
    const candidates = data.candidates.filter(row => inScope(row.hospital));
    const receivingEducators = records.filter(row => row.educator && getRosterMailReceipt(row.data) === 'yes' && isInstitutionHospital(plan.institution, row.hospital));
    const educators = receivingEducators.filter(row => isValidRosterEmail(row.email)).map(row => row.email);
    const preview = summary
        ? createAdministratorPreview(plan, scheduledModules(plan, body).period, admins.map(entry => entry.email), [
            ...plans.map(center => {
                const centerLearners = learners.filter(row => isInstitutionHospital(center.institution, row.hospital));
                if (!center.periods.some(period => period.id === body.periodId))
                    return { institution: center.institution, summaries: [], note: '해당 반월 일정 확인 필요' };
                return { institution: center.institution,
                    summaries: summarizeEducation(center, body, centerLearners, report, counts).summaries,
                    ...(!centerLearners.length ? { note: '활성 피교육자 없음' } : {}) };
            }),
            ...[...new Set(records.filter(row => !row.educator && ['R3', 'F1', 'F2', 'F2C', 'F2D', 'FCD'].includes(row.position.toUpperCase()) && !plans.some(center => isInstitutionHospital(center.institution, row.hospital))).map(row => row.hospital))]
                .map(institution => ({ institution: institution || '기관 미지정', summaries: [], note: '연간 일정표 또는 기관명 확인 필요' })),
        ], asOf)
        : createAutomaticPreview(plan, body, learners, educators, report, counts, asOf);
    if (candidates.length > learners.length) preview.warnings.push(`피교육자 ${candidates.length - learners.length}명의 이름 또는 이메일 확인 필요 · 발송 대상에서 제외`);
    if (!summary && receivingEducators.length > educators.length) preview.warnings.push(`${plan.institution} 수신 교육자 ${receivingEducators.length - educators.length}명의 이메일 확인 필요 · 발송 대상에서 제외`);
    return preview;
}

async function pendingStatus(request: NextRequest, settings: AutomaticSettingsByScope, today: string,
    bulk?: { digests: string[]; actor: { uid: string; email: string } }) {
    const noGroups = () => bulk ? json({ error: '현재 선택한 발송 제외 대상이 변경되었습니다. 다시 선택해 주세요.' }, 409) : json({ today, groups: [] });
    const active = AUTOMATIC_SCOPES.filter(scope => settings[scope].enabled);
    if (!active.length) return noGroups();
    const db = getAdminDb(), bucket = getAdminStorage().bucket();
    const cycle = await readTrainingCycle(db);
    if (cycle.phase !== 'active') return noGroups();
    const year = String(rosterAcademicYear(cycle));
    const catalog = await listEducationScheduleCatalog(bucket);
    const institutions = [...new Set([...active.map(scopeInstitution), ...(active.includes('all-centers')
        ? catalog.filter(entry => entry.schedule.year === year).map(entry => entry.schedule.institution) : [])])];
    const loaded = await Promise.all(institutions.map(institution => loadSchedule(bucket, catalog, year, institution)));
    const failure = loaded.find(entry => entry instanceof NextResponse);
    if (failure instanceof NextResponse) return failure;
    const plans = loaded.flatMap(entry => entry instanceof NextResponse ? [] : [entry.plan]);
    const events = active.flatMap(scope => {
        const plan = plans.find(item => item.institution === scopeInstitution(scope))!;
        const eventPlans = scope === 'all-centers' ? plans : [plan];
        return elapsedEducationModes(plan, today, scope).map(body => ({ scope, plan, plans: eventPlans, body }));
    });
    if (!events.length) return noGroups();
    const modules = [...new Set(events.flatMap(event => event.plans.flatMap(plan => plan.periods.some(period => period.id === event.body.periodId)
        ? scheduledModules(plan, event.body).modules : [])))];
    const [data, recorded] = await Promise.all([
        loadPreviewData(request, bucket, plans, modules),
        readCycleDeliveryRecords(db, cycle.cycleId),
    ]);
    if (data instanceof NextResponse) return data;
    const [currentCycle, currentCatalog, currentSettings] = await Promise.all([
        readTrainingCycle(db), listEducationScheduleCatalog(bucket), readAutomaticSettingsByScope(db),
    ]);
    const scheduleRevision = revision(year, catalog);
    if (currentCycle.cycleId !== cycle.cycleId || currentCycle.phase !== 'active' || revision(year, currentCatalog) !== scheduleRevision ||
        AUTOMATIC_SCOPES.some(scope => currentSettings[scope].revision !== settings[scope].revision))
        return json({ error: '조회 중 일정 또는 자동관리 상태가 변경되었습니다. 다시 조회해 주세요.' }, 409);
    const asOf = new Date().toISOString();
    const pending = events.flatMap(event => {
        const { scope, plan, body } = event;
        const preview = buildPreview(plan, body, event.plans, data, asOf);
        const context = { cycleId: cycle.cycleId, year, scheduleRevision, scope, mode: body.mode, periodId: body.periodId };
        const mails = pendingDeliveryMails(context, preview.mails, recorded, today);
        if (!mails.length) return [];
        const settingsRevision = settings[scope].revision;
        const group: PendingMailGroup = { ...body, scope, periodLabel: preview.period.label,
            dates: [...new Set(mails.map(mail => mail.plannedDate))].sort(), count: mails.length,
            approvalDigest: bulkDeclineDigest(context, settingsRevision, today, mails) };
        return [{ group, context, settingsRevision, mails }];
    });
    if (bulk) {
        const wanted = new Set(bulk.digests);
        const selected = pending.filter(entry => wanted.has(entry.group.approvalDigest));
        if (selected.length !== wanted.size)
            return json({ error: '선택한 메일의 수료·발송 기록 또는 일정이 변경되었습니다. 최신 목록에서 다시 선택해 주세요.' }, 409);
        return json({ result: await declineApprovedMailGroups(db, selected, bulk.actor) });
    }
    const groups = pending.map(entry => entry.group);
    groups.sort((a, b) => a.dates[0].localeCompare(b.dates[0]) || a.scope.localeCompare(b.scope));
    return json({ today, groups });
}

export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const body = await request.json();
        if (body?.action === 'bulk-decline') {
            const digests: unknown = body.approvalDigests;
            if (!Array.isArray(digests) || !digests.length || digests.length > 500 ||
                new Set(digests).size !== digests.length || !digests.every(digest => typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest)))
                return json({ error: '발송 제외할 메일 그룹을 선택해 주세요.' }, 400);
            return await pendingStatus(request, await readAutomaticSettingsByScope(getAdminDb()), koreanDate(), { digests, actor: access });
        }
        if (!isPreviewRequest(body)) return json({ error: '교육기간, 모듈 및 발송 유형 선택을 확인해 주세요.' }, 400);
        const scope = body.scope ?? (body.mode === 'summary' ? 'all-centers' : PILOT_INSTITUTION);
        if (body.action && !(await readAutomaticSettings(getAdminDb(), scope)).enabled)
            return json({ error: '자동관리가 비활성화되어 발송할 수 없습니다.' }, 409);
        const bucket = getAdminStorage().bucket();
        const loaded = await loadPlan(scope, bucket);
        if (loaded instanceof NextResponse) return loaded;
        const { plan, phase, cycleId, catalog } = loaded;
        if (plan.year !== body.year || plan.version !== body.version || revision(plan.year, catalog) !== body.scheduleRevision)
            return json({ error: '교육연도 또는 일정표 버전이 변경되었습니다. 최신 일정을 조회합니다.' }, 409);
        if (phase !== 'active') return json({ error: '교육주기 초기화 또는 명단 교체 중입니다. 학습이 재개된 뒤 확인해 주세요.' }, 409);
        let selected;
        try { selected = scheduledModules(plan, body); }
        catch (error) { return json({ error: error instanceof Error ? error.message : '모듈 선택을 확인해 주세요.' }, 400); }
        const db = getAdminDb();
        const summary = body.mode === 'summary';
        const otherInstitutions = summary ? catalog.filter(item => item.schedule.year === plan.year && item.schedule.institution !== plan.institution) : [];
        const otherPlans = await Promise.all(otherInstitutions.map(async item => {
            const result = await loadSchedule(bucket, catalog, plan.year, item.schedule.institution);
            if (result instanceof NextResponse) throw new Error('기관 일정 변경 또는 조회 실패');
            return result.plan;
        }));
        const plans = [plan, ...otherPlans];
        const modules = [...selected.modules, ...otherPlans.flatMap(center => center.periods.some(period => period.id === body.periodId) ? scheduledModules(center, body).modules : [])];
        const data = await loadPreviewData(request, bucket, plans, modules);
        if (data instanceof NextResponse) return data;
        const [current, verified] = await Promise.all([readTrainingCycle(db), listEducationScheduleCatalog(bucket)]);
        if (current.cycleId !== cycleId || current.phase !== 'active') return json({ error: '리포트 조회 중 교육주기가 변경되었습니다. 다시 확인해 주세요.' }, 409);
        if (revision(plan.year, verified) !== body.scheduleRevision)
            return json({ error: '리포트 조회 중 일정표가 변경되었습니다. 최신 일정을 조회합니다.' }, 409);
        const preview = buildPreview(plan, body, plans, data, new Date().toISOString());
        const context = { cycleId, year: plan.year, scheduleRevision: body.scheduleRevision, mode: body.mode, periodId: body.periodId, scope };
        const delivery = await prepareDelivery(db, context, preview.mails);
        preview.delivery = delivery;
        if (!body.action) return json(preview);
        if (!delivery.enabled || !delivery.approvalDigest || body.approvalDigest !== delivery.approvalDigest)
            return json({ error: '발송 상태 또는 문안이 변경되었습니다. 최신 미리보기를 다시 확인해 주세요.', preview }, 409);
        if (body.action === 'decline') return json({ result: await declineApprovedMails(db, context, delivery.settingsRevision, access, delivery) });
        let mailer;
        try { mailer = createAutomaticMailer(); }
        catch { return json({ error: '메일 서버 설정이 필요합니다.' }, 503); }
        try {
            const result = await deliverApprovedMails(db, context, delivery.settingsRevision, access, delivery, mailer.send);
            return json({ result });
        } finally { mailer.close(); }
    } catch (error) {
        console.error('Automatic education preview failed:', error instanceof Error ? error.name : 'Unknown');
        return json({ error: '일정 또는 학습 기록을 확인하지 못했습니다. 발송 예정 내용을 생성하지 않았습니다.' }, 503);
    }
}

