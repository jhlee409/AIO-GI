'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, Lightbulb } from 'lucide-react';
import { isCorrectPblSelection, scorePblText, shuffledPblChoices, type PblCase, type PblQuestion } from './pbl-case';
import { PblEvidenceViewer, type PblImageResolver } from './PblEvidenceViewer';

const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-50';

type QuestionResponse = {
    selected?: string[];
    answerText?: string;
    missing?: number;
    result?: 'correct' | 'retry';
};

export function PblCasePlayer({ lesson, currentStep, onAdvance, onExit, headerActions, resolveImage, preview = false }: {
    lesson: PblCase;
    currentStep: number;
    onAdvance: () => void;
    onExit?: () => void;
    headerActions?: ReactNode;
    resolveImage: PblImageResolver;
    preview?: boolean;
}) {
    const [reviewStep, setReviewStep] = useState<number | null>(null);
    const [responses, setResponses] = useState<Partial<Record<number, QuestionResponse>>>({});
    const [choiceOrders, setChoiceOrders] = useState(() => new Map<number, ReturnType<typeof shuffledPblChoices>>());
    const displayedStep = reviewStep ?? currentStep;
    const step = lesson.steps[displayedStep - 1];
    const images = lesson.steps.slice(0, displayedStep).flatMap(item => item.images ?? []);
    const initialImage = step.images?.[0] ?? images.at(-1);
    const scrollArea = useRef<HTMLDivElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        const orders = new Map<number, ReturnType<typeof shuffledPblChoices>>();
        lesson.steps.forEach((item, index) => {
            if (item.type === 'question' && item.question.kind !== 'text' && item.question.shuffleChoices) {
                orders.set(index + 1, shuffledPblChoices(item.question.choices));
            }
        });
        setChoiceOrders(orders);
    }, [lesson]);

    useEffect(() => {
        scrollArea.current?.scrollTo(0, 0);
        if (displayedStep > 1) heading.current?.focus({ preventScroll: true });
    }, [displayedStep]);

    const selectStep = (index: number) => {
        if (index <= currentStep) setReviewStep(index === currentStep ? null : index);
    };

    const advance = () => {
        if (displayedStep < currentStep) selectStep(displayedStep + 1);
        else onAdvance();
    };

    return (
        <div className="fixed inset-0 z-50 flex min-w-0 flex-col bg-slate-100 text-slate-900">
            <header className="border-b border-slate-800 bg-slate-950 text-white">
                <div className="mx-auto flex max-w-[1800px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
                    <div className="flex min-w-0 items-center gap-3">
                        <div className="hidden rounded-lg bg-teal-400/15 p-2.5 text-teal-200 sm:block"><BookOpen aria-hidden="true" className="h-5 w-5" /></div>
                        <div className="min-w-0">
                            <p className="text-xs font-semibold tracking-wide text-teal-200">F2 PBL · 증례 {lesson.id.slice(-2)}{preview ? ' · 로컬 체험' : ''}</p>
                            <h1 className="mt-0.5 text-base font-semibold sm:text-lg">{lesson.title}</h1>
                        </div>
                    </div>
                    {headerActions}
                </div>
            </header>
            <div ref={scrollArea} className="min-h-0 flex-1 overflow-y-auto">
                <main className="mx-auto max-w-[1800px] px-3 pb-6 pt-3 sm:px-6">
                    <nav aria-label="학습 진행 단계" className="mb-3">
                        <ol className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 sm:gap-2">
                            {lesson.steps.map((item, index) => (
                                <li key={item.title}>
                                    <button type="button" aria-current={index + 1 === displayedStep ? 'step' : undefined}
                                        disabled={index + 1 > currentStep} onClick={() => selectStep(index + 1)}
                                        className="flex w-full min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-2 text-left text-xs font-semibold text-slate-700 enabled:hover:border-teal-800 disabled:bg-slate-100 disabled:text-slate-500 aria-[current=step]:border-teal-800 aria-[current=step]:bg-teal-800 aria-[current=step]:text-white sm:gap-2 sm:px-3 sm:text-sm">
                                        {index + 1 < currentStep ? <Check aria-hidden="true" className="h-4 w-4 shrink-0" /> : <span aria-hidden="true" className="tabular-nums">{index + 1}</span>}
                                        <span>{item.title}</span>
                                    </button>
                                </li>
                            ))}
                        </ol>
                    </nav>
                    <div className={initialImage ? 'grid items-start gap-3 lg:grid-cols-[minmax(0,1.95fr)_minmax(300px,1fr)]' : 'mx-auto max-w-3xl'}>
                        {initialImage && <PblEvidenceViewer key={'evidence-' + displayedStep} images={images} initialImage={initialImage} resolveImage={resolveImage} />}
                        <section key={'step-' + displayedStep} aria-labelledby="pbl-step-title" className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                            <h2 ref={heading} tabIndex={-1} id="pbl-step-title" className="mb-4 text-xl font-bold outline-none sm:text-2xl">{step.title}</h2>
                            {step.type === 'introduction' && <>
                                <p className="text-lg font-semibold leading-relaxed text-slate-800">{step.prompt}</p>
                                <ul className="my-5 space-y-3 border-l-2 border-teal-200 pl-4 text-sm leading-relaxed text-slate-700 sm:text-base">
                                    {step.facts.map(fact => <li key={fact}>{fact}</li>)}
                                </ul>
                                <Advance label={step.action} onAdvance={advance} />
                            </>}
                            {step.type === 'question' && <Question question={step.question} action={step.action} onAdvance={advance}
                                choiceOrder={choiceOrders.get(displayedStep)}
                                response={responses[displayedStep]}
                                onResponse={response => setResponses(previous => ({ ...previous, [displayedStep]: response }))} />}
                            {step.type === 'summary' && <>
                                <ul className="mb-5 list-disc space-y-2 rounded-lg bg-teal-50 py-4 pl-8 pr-4 text-sm leading-relaxed text-teal-950">
                                    {step.summary.map((point, index) => <li key={index} className="whitespace-pre-line">{point}</li>)}
                                </ul>
                                <Advance label={step.action} onAdvance={advance} />
                            </>}
                            {step.type === 'reading' && <>
                                <div className="mb-5 space-y-3 text-sm leading-relaxed text-slate-800">
                                    {step.summary.map((paragraph, index) => <p key={index} className="whitespace-pre-line">{paragraph}</p>)}
                                </div>
                                <Advance label={step.action} onAdvance={advance} />
                            </>}
                            {step.type === 'assignment' && <>
                                <div role="status" className="mb-5 flex items-center gap-2 rounded-lg bg-teal-50 px-3 py-2.5 text-sm font-semibold text-teal-900">
                                    <Check aria-hidden="true" className="h-4 w-4" /> {preview ? '시험 학습 완료' : '학습 완료'}
                                </div>
                                <div className="my-4 space-y-2 text-sm leading-relaxed text-slate-700">
                                    {step.items.map((item, index) => <p key={index} className="whitespace-pre-line">{item}</p>)}
                                </div>
                                {!step.instructionsIncluded && <dl className="my-5 space-y-2 rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
                                    <div><dt className="font-semibold">파일 이름</dt><dd className="mt-1 break-all">{step.fileName}</dd></div>
                                    {step.recipient && <div><dt className="font-semibold">제출처</dt><dd className="mt-1">{step.recipient}에게 별도 제출</dd></div>}
                                </dl>}
                                {onExit && <button type="button" onClick={onExit} className={primaryButton}><ArrowLeft aria-hidden="true" className="h-4 w-4" /> 증례 목록으로</button>}
                            </>}
                        </section>
                    </div>
                </main>
            </div>
        </div>
    );
}

function Advance({ label, onAdvance }: { label?: string; onAdvance: () => void }) {
    return <button type="button" onClick={onAdvance} className={primaryButton}>{label ?? '다음 단계'} <ArrowRight aria-hidden="true" className="h-4 w-4" /></button>;
}

function Question({ question, action, onAdvance, response, onResponse, choiceOrder }: {
    question: PblQuestion;
    action?: string;
    onAdvance: () => void;
    response?: QuestionResponse;
    onResponse: (response: QuestionResponse) => void;
    choiceOrder?: ReturnType<typeof shuffledPblChoices>;
}) {
    const { selected = [], answerText = '', result, missing } = response ?? {};
    const multiple = question.kind === 'multiple';
    const textQuestion = question.kind === 'text';
    const poll = question.kind === 'poll';
    const canSubmit = textQuestion ? answerText.trim().length > 0 : selected.length > 0;

    const toggle = (id: string) => {
        const next = !multiple ? [id] : selected.includes(id) ? selected.filter(choice => choice !== id) : [...selected, id];
        onResponse({ selected: next });
    };

    return (
        <form onSubmit={event => {
            event.preventDefault();
            if (!canSubmit || result === 'correct') return;
            if (question.kind === 'text') {
                const score = scorePblText(answerText, question.answers);
                onResponse({ answerText, missing: score.missing, result: score.missing || score.unknown ? 'retry' : 'correct' });
            } else {
                onResponse({ selected, result: poll || isCorrectPblSelection(selected, question.correct) ? 'correct' : 'retry' });
            }
        }}>
            <fieldset disabled={result === 'correct'}>
                <legend className="mb-4 whitespace-pre-line text-base font-semibold leading-relaxed text-slate-800">{question.prompt}</legend>
                {multiple && <p className="mb-2 text-sm text-slate-600">해당하는 항목을 모두 선택하세요.</p>}
                {textQuestion ? (
                    <div>
                        <label htmlFor="pbl-answer" className="mb-2 block text-sm text-slate-700">답을 입력하세요.</label>
                        <textarea id="pbl-answer" rows={3} maxLength={1000} value={answerText}
                            onChange={event => onResponse({ answerText: event.target.value })}
                            className="w-full rounded-lg border border-slate-300 p-3 text-sm" />
                    </div>
                ) : <div className={multiple && question.choices.every(choice => choice.label.length < 10) ? 'grid grid-cols-2 gap-2' : 'grid gap-2'}>
                    {(choiceOrder ?? question.choices).map(choice => (
                        <label key={choice.id} className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5 text-sm leading-snug text-slate-800 hover:bg-slate-50 has-[:checked]:border-teal-600 has-[:checked]:bg-teal-50">
                            <input type={multiple ? 'checkbox' : 'radio'} name="pbl-answer" value={choice.id} checked={selected.includes(choice.id)}
                                onChange={() => toggle(choice.id)} className="mt-0.5 h-4 w-4 shrink-0 accent-teal-800" />
                            {choice.label}
                        </label>
                    ))}
                </div>}
            </fieldset>
            {result !== 'correct' && question.hint && <details className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                <summary className="cursor-pointer font-semibold text-teal-900"><Lightbulb aria-hidden="true" className="mr-1.5 inline-block h-4 w-4" /> 힌트</summary>
                <p className="mt-2 leading-relaxed">{question.hint}</p>
            </details>}
            {result === 'retry' && <p role="status" className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                {missing ? `아직 확인되지 않은 항목이 ${missing}개 있습니다. 다시 생각해 보고 답해 주세요.`
                    : multiple && selected.length < question.correct.length ? '빠진 항목이 있습니다. 자료에서 추가할 항목을 다시 찾아보세요.'
                    : '제출한 답을 자료와 대조해 다시 시도해 보세요.'}
            </p>}
            {result === 'correct' ? <>
                <div role="status" className="my-4 space-y-2 rounded-lg bg-teal-50 p-4 text-sm leading-relaxed text-teal-950">
                    <p className="font-bold">{poll ? '선택을 기록했습니다' : '맞았습니다'}</p>
                    {question.feedback.map((paragraph, index) => <p className="whitespace-pre-line" key={index}>{paragraph}</p>)}
                </div>
                <Advance label={action} onAdvance={onAdvance} />
            </> : <button type="submit" disabled={!canSubmit} className={primaryButton + ' mt-4'}>답 제출</button>}
        </form>
    );
}
