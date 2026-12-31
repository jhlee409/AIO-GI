import {rosterJoiningInfo} from '@/lib/user-roster';
import { captureResetAccountPlan } from '@/lib/training-cycle-accounts';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { getAdminDb, getAdminStorage, getAdminAuth } from '@/lib/firebase-admin';
import { activeCycleWriters, cancelUndeletedCycleReset, isActiveEmtJob, readTrainingCycle, requestCycleReset,
    requireOwnedReset, resumeTrainingCycle, rosterAcademicYear } from '@/lib/training-cycle';
import { archiveRosterForReset } from '@/lib/roster-history';
import { getReportAccountIds, getReportLearners } from '@/lib/report-learners';
import { readEgdCompletionFile } from '@/lib/egd-completion';
import { GENERAL_VIDEO_REPORT_CATEGORY } from '@/lib/report-watch-time';
import { POST as generateReport } from '@/app/api/instructor/generate-report/route';
export const maxDuration = 480;

export async function GET(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    const state = await readTrainingCycle(getAdminDb());
    return NextResponse.json({ state: { ...state, rosterYear: rosterAcademicYear(state) }, viewerUid: access.uid, backupProtocolVersion: 4 }, { headers: { 'Cache-Control': 'no-store' } });
}
export async function POST(request: NextRequest) {
    const access = await requireAdmin(request);
    if (access instanceof NextResponse) return access;
    try {
        const body = await request.json();
        const db = getAdminDb();
        if (body.action === 'pause') {
            if (body.confirmation !== '교육주기 초기화' || typeof body.label !== 'string' || body.label.length > 60) {
                return NextResponse.json({ error: '교육주기 이름과 초기화 확인 문구를 입력해 주세요.' }, { status: 400 });
            }
            return NextResponse.json({ state: await requestCycleReset(db, access.uid, body.label) });
        }
        if (body.action === 'resume') { await resumeTrainingCycle(db); return NextResponse.json({ state: await readTrainingCycle(db) }); }
        if (body.action === 'cancel') { await cancelUndeletedCycleReset(db); return NextResponse.json({ state: await readTrainingCycle(db) }); }
        if (body.action !== 'report' || typeof body.resetId !== 'string') return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
        const state = await requireOwnedReset(db, body.resetId, access.uid);
        if (state.deletionStarted) return NextResponse.json({ error: '삭제가 시작된 작업은 최초 전체 백업으로만 재개할 수 있습니다.' }, { status: 409 });
        if (await activeCycleWriters(db)) return NextResponse.json({ error: '진행 중인 학습 저장이 끝나기를 기다리고 있습니다.', code: 'ACTIVE_WRITERS' }, { status: 409 });
        const jobs = await db.collection('emtJobs').where('status', 'in', ['pending','processing']).get();
        const hasActiveJob = Array.isArray(jobs.docs)
            ? jobs.docs.some(doc => isActiveEmtJob(doc.data()))
            : !jobs.empty;
        if (hasActiveJob) return NextResponse.json({ error: 'EMT/EMT-L 분석이 끝나기를 기다리고 있습니다.', code: 'ACTIVE_WRITERS' }, { status: 409 });
        await archiveRosterForReset(db, body.resetId, access.uid);
        const catalogue = await db.collection('lecture_list').get();
        const categories = new Set<string>(['EGD lesion Dx F1', 'EGD lesion Dx F2', GENERAL_VIDEO_REPORT_CATEGORY]);
        for (const doc of catalogue.docs) {
            const row = doc.data();
            const category = row['카테고리'] || row['카테고리명'] || row.category || row.Category;
            if (typeof category === 'string' && category.trim()) categories.add(category.trim());
        }
        const reportResponse = await generateReport(new NextRequest(new URL('/api/instructor/generate-report', request.url), {
            method: 'POST', headers: { Authorization: request.headers.get('authorization')!, 'Content-Type': 'application/json' },
            body: JSON.stringify({ categories: [...categories], includeBackupContext: true }),
        }));
        if (!reportResponse.ok) return reportResponse;
        const report = await reportResponse.json();
        const learners = await getReportLearners(db);
        const [logs] = await getAdminStorage().bucket().getFiles({ prefix: 'log_EGD_Lesion_Dx/' });
        const uids = logs.flatMap(file => { const uid = readEgdCompletionFile(file.name)?.uid; return uid ? [uid] : []; });
        const accounts = await getReportAccountIds(db, getAdminAuth(), uids);
        // Preserve only identity fields required to interpret the report, never roster passwords or Auth secrets.
        const identities = { joiningInfoVersion:1, rosterYear: rosterAcademicYear(state), resetAccounts: await captureResetAccountPlan(db, getAdminAuth()), accounts: Object.fromEntries(accounts), learners: learners.map(row => ({
            email: String(row['이메일'] || row.email || row.Email || row.EMAIL || ''),
            name: String(row['이름'] || row['성명'] || row.name || ''),
            hospital: String(row['병원'] || row['병원명'] || row.hospital || ''), position: String(row['직위'] || row.position || ''), joining:rosterJoiningInfo(row),
        })) };
        return NextResponse.json({ state, report, identities }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : '초기화 상태를 확인하지 못했습니다.' }, { status: 409 });
    }
}
