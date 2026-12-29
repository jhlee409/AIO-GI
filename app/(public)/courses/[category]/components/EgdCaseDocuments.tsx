'use client';

import { useId, useState, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';

const panel = 'rounded-lg border border-white/20 bg-white/10 backdrop-blur-sm';

export default function EgdCaseDocuments({ question, progress, answer, questionToggleIcon = false }: {
    question: ReactNode;
    progress: ReactNode;
    answer: ReactNode;
    questionToggleIcon?: boolean;
}) {
    const questionId = useId();
    const [questionHidden, setQuestionHidden] = useState(false);
    const answerVisible = answer !== null;
    const showQuestion = !answerVisible || !questionHidden;

    return (
        <div className="flex h-full min-h-0 w-1/2 flex-col gap-4 p-4">
            <section id={questionId} aria-label="질문" hidden={!showQuestion}
                className={panel + ' overflow-y-auto p-4 ' + (answerVisible ? 'max-h-[45%] shrink-0' : 'min-h-0 flex-1')}>
                {question}
            </section>
            {answerVisible ? (
                <section aria-label="대답" className={panel + ' flex min-h-0 flex-1 flex-col'}>
                    <div className="flex shrink-0 justify-end px-4 pt-3">
                        <button type="button" title={showQuestion ? '질문창 숨기기' : '질문 다시보기'} aria-controls={questionId} aria-expanded={showQuestion}
                            className="rounded-md border border-white/40 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
                            onClick={() => setQuestionHidden(value => !value)}>
                            {questionToggleIcon ? <><span className="sr-only">{showQuestion ? '질문창 숨기기' : '질문 다시보기'}</span>{showQuestion ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</> : showQuestion ? '질문창 숨기기' : '질문 다시보기'}
                        </button>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto p-4">{answer}</div>
                </section>
            ) : progress}
        </div>
    );
}
