import type { CpxFeedbackItem } from '../lib/cpx-interview';

export function CpxHematemesisFeedback({ feedback }: { feedback: CpxFeedbackItem[] }) {
    const missed = feedback.flatMap(item => item.missingQuestions);
    const unanswered = feedback.flatMap(item => item.unansweredQuestions ?? []);
    const uncertain = feedback.flatMap(item => item.uncertainQuestions ?? []);

    return (
        <>
            {missed.length ? (
                <>
                    <p>선생님께서는 다음과 같은 항목에 대해 질문하지 않으셨습니다.</p>
                    <ul className="list-disc space-y-1 pl-6">
                        {missed.map(question => <li key={question}>{question}</li>)}
                    </ul>
                </>
            ) : (
                <p>{uncertain.length || unanswered.length ? '미질문으로 확인된 항목은 없습니다.' : '필수 문진에서 빠진 항목이 없습니다.'}</p>
            )}
            {!!unanswered.length && (
                <div>
                    <p className="font-medium">물었으나 추가 확인 필요</p>
                    <ul className="list-disc space-y-1 pl-6">
                        {unanswered.map(question => <li key={question}>{question}</li>)}
                    </ul>
                </div>
            )}
            {!!uncertain.length && (
                <div>
                    <p className="font-medium">판정 보류</p>
                    <ul className="list-disc space-y-1 pl-6">
                        {uncertain.map(question => <li key={question}>{question}</li>)}
                    </ul>
                </div>
            )}
            <p>{missed.length ? '참고하시기 바랍니다. 감사합니다.' : '감사합니다.'}</p>
        </>
    );
}
