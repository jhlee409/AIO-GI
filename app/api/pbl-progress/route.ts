import { NextRequest, NextResponse } from 'next/server';
import { requireUser, withTrainingCycleWrite } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { localPblDirectory, resolvePblCase } from '@/lib/pbl-f2-publication';
import { advancePblProgress, validPblAttemptId } from '@/lib/pbl-progress';

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    return withTrainingCycleWrite(async () => {
        try {
            const { caseNumber, revision, attemptId, step } = await request.json();
            if (typeof caseNumber !== 'string' || !/^\d{2}$/.test(caseNumber) || !validPblAttemptId(attemptId) || !Number.isSafeInteger(step))
                return NextResponse.json({ error: '증례 진행 정보를 확인해주세요.' }, { status: 400 });
            const published = await resolvePblCase(caseNumber, localPblDirectory(request));
            if (!published || published.revision !== revision)
                return NextResponse.json({ error: '증례 내용이 변경되었습니다. 다시 열어주세요.' }, { status: 409 });
            if (!await advancePblProgress(getAdminDb(), access.uid, attemptId, published.lesson.id, revision, published.lesson.steps.length, step))
                return NextResponse.json({ error: '이전 학습 단계를 완료해주세요.' }, { status: 409 });
            return NextResponse.json({ success: true });
        } catch {
            return NextResponse.json({ error: '증례 진행을 저장하지 못했습니다. 다시 시도해주세요.' }, { status: 503 });
        }
    });
}
