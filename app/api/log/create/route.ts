/**
 * API Route: Create Log File
 * Creates a log file and saves it to Firebase Storage
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminStorage, getAdminDb } from '@/lib/firebase-admin';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { getVerifiedUserProfile } from '@/lib/verified-user-profile';
import { isAdminEmail } from '@/lib/auth-server';
import { EGD_VARIATION_ITEMS } from '@/lib/egd-variation';
import { localPblDirectory, resolvePblCase } from '@/lib/pbl-f2-publication';
import { hasPblProgress } from '@/lib/pbl-progress';
import { CPX_MIN_VALID_QUESTIONS, hasCpxCompletionProgress, normalizeCpxCaseId } from '@/lib/cpx-progress';
import { writeOwnedLearningLog } from '@/lib/owned-learning-log';

// Only client-initiated CPX, F2 PBL completion, and EGD variation playback logs are accepted here.
// Server-evaluated modules (EMT/EMT-L/MT/SHT/LHT) and 80% video completions must use their dedicated routes.
const variationCodes = new Set(EGD_VARIATION_ITEMS.flatMap(item => item.codes));

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    return withTrainingCycleWrite(async () => {
    try {
        const { fileName, content, pblAttemptId, cpxAttemptId } = await request.json();

        if (typeof fileName !== 'string' || !fileName || fileName.length > 200 || /[\\/\x00-\x1f]/.test(fileName) ||
            fileName.includes('..') || typeof content !== 'string' || !content || content.length > 20000) {
            return NextResponse.json(
                { error: 'Valid file name and content are required' },
                { status: 400 }
            );
        }
        const logEmail = /^Email:\s*(.+)$/im.exec(content)?.[1]?.trim();
        if (!logEmail || logEmail.toLowerCase() !== access.email.toLowerCase()) {
            return NextResponse.json({ error: 'Log identity does not match the signed-in user' }, { status: 403 });
        }
        const profile = access.profile ?? await getVerifiedUserProfile(access.email);
        if (!profile?.position || !profile.name) {
            if (await isAdminEmail(access.email)) return NextResponse.json({ error: '관리자 미리보기 계정에는 학습 수료 기록이 생성되지 않습니다.' }, { status: 403 });
            return NextResponse.json({ error: 'User profile is incomplete or inactive' }, { status: 403 });
        }
        const expectedPrefix = profile.position + '-' + profile.name + '-';
        if (!fileName.startsWith(expectedPrefix))
            return NextResponse.json({ error: 'Log file name does not belong to the signed-in user' }, { status: 403 });
        const suffix = fileName.slice(expectedPrefix.length);
        const cpx = /^CPX_(0?[1-9]|10)$/.exec(suffix);
        const pbl = /^PBL_F2_(\d{2})-Completed$/.exec(suffix);
        const variation = variationCodes.has(suffix);

        // Only a server-built single-event record is persisted. Never accept Item,
        // Case, Result, Name or Timestamp fields supplied in arbitrary client text.
        const singleLine = (value: string) => value.replace(/[\r\n\x00-\x1f]/g, ' ').trim();
        const identity = [
            'Position: ' + singleLine(profile.position), 'Name: ' + singleLine(profile.name),
            'Hospital: ' + singleLine(profile.hospital), 'Email: ' + singleLine(access.email),
        ];
        let event: string[];
        if (cpx) {
            const cpxCaseId = normalizeCpxCaseId('cpx_' + cpx[1]);
            const progress = cpxCaseId
                ? await hasCpxCompletionProgress(getAdminDb(), access.uid, cpxAttemptId, cpxCaseId, CPX_MIN_VALID_QUESTIONS)
                : { ok: false, validQuestionCount: 0, closingAnswers: 0 };
            if (!progress.ok) {
                return NextResponse.json(
                    { error: `유효한 문진 ${CPX_MIN_VALID_QUESTIONS}회 이상 및 [면담 마무리] 환자 질문 2개 응답 완료 기록을 확인하지 못했습니다.` },
                    { status: 409 }
                );
            }
            event = [
                'Category: CPX 환자 병력청취 훈련 프로그램',
                'Case: CPX_' + cpx[1],
                'Action: CPX Completed',
                'Evidence Type: cpx-completed',
                'Valid Questions: ' + progress.validQuestionCount,
                'Closing Questions Answered: ' + progress.closingAnswers,
            ];
        } else if (pbl) {
            const published = await resolvePblCase(pbl[1], localPblDirectory(request));
            if (!published || published.lesson.id !== 'PBL_F2_' + pbl[1])
                return NextResponse.json({ error: '현재 공개된 PBL 증례가 아닙니다.' }, { status: 403 });
            if (!await hasPblProgress(getAdminDb(), access.uid, pblAttemptId, published.lesson.id, published.revision, published.lesson.steps.length))
                return NextResponse.json({ error: 'PBL 증례의 순차 진행 기록을 확인하지 못했습니다.' }, { status: 409 });
            event = ['Category: Advanced course for F2', 'Section: Problem-Based Learning (PBL) for F2',
                'Case: PBL_F2_' + pbl[1] + ' - ' + singleLine(published.lesson.logTitle),
                'Action: PBL Completed', 'Evidence Type: pbl-completed'];
        } else if (variation) {
            event = ['Category: Advanced course for F1', 'Section: EGD variation',
                'Code: ' + suffix, 'Action: Video Play', 'Evidence Type: variation-play'];
        } else {
            return NextResponse.json({ error: 'Log file type is not allowed through this endpoint' }, { status: 403 });
        }
        const now = new Date();
        const fileContent = [...identity, ...event, 'Timestamp: ' + now.toISOString(),
            'Date: ' + now.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })].join('\n');

        const buffer = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(fileContent, 'utf-8')]);
        const path = await writeOwnedLearningLog(getAdminStorage().bucket(), fileName, expectedPrefix, access.email, buffer);
        return NextResponse.json({ success: true, path });
    } catch (error) {
        console.error('Error creating log file:', error);
        return NextResponse.json(
            { error: error instanceof Error ? error.message : 'Failed to create log file' },
            { status: 500 }
        );
    }
    });
}

