export type PblImage = {
    id: string;
    title: string;
    fileName: string;
    tabLabel?: string;
    localFile?: string;
};

type PblChoice = {
    id: string;
    label: string;
};

type PblQuestionDetails = {
    prompt: string;
    hint?: string;
    feedback: readonly string[];
};

export type PblQuestion = PblQuestionDetails & (
    | { kind: 'single' | 'multiple' | 'poll'; choices: readonly PblChoice[]; correct: readonly string[]; shuffleChoices?: true }
    | { kind: 'text'; answers: readonly (readonly string[])[] }
);

type PblStepDetails = {
    title: string;
    images?: readonly PblImage[];
    action?: string;
};

export type PblStep = PblStepDetails & (
    | { type: 'introduction'; prompt: string; facts: readonly string[] }
    | { type: 'question'; question: PblQuestion }
    | { type: 'summary' | 'reading'; summary: readonly string[] }
    | { type: 'assignment'; items: readonly string[]; fileName: string; recipient?: string | null; instructionsIncluded?: boolean }
);

export type PblCase = {
    id: string;
    title: string;
    steps: readonly PblStep[];
};

export function isCorrectPblSelection(selection: readonly string[], expected: readonly string[]) {
    return selection.length === expected.length && expected.every(answer => selection.includes(answer));
}

const normalizeAnswer = (answer: string) => answer.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function pblListDistractor(id: string, question: PblQuestion) {
    if (id !== 'PBL_F2_01' || question.kind !== 'text') return undefined;
    const expected = ['cerbb2', 'pdl1', 'ebv', 'msi', 'claudin18'];
    if (question.answers.length === expected.length && expected.every(answer =>
        question.answers.some(group => group.some(alias => normalizeAnswer(alias) === answer)))) {
        return 'HER3 (ERBB3)';
    }
}

export function pblListQuestion(question: Extract<PblQuestion, { kind: 'text' }>, distractor: string): PblQuestion {
    const { answers, ...details } = question;
    const incorrect = normalizeAnswer(distractor);
    if (!incorrect || answers.some(group => group.some(alias => normalizeAnswer(alias) === incorrect))) {
        throw new Error('오답 보기는 정답이나 정답의 동의어와 다른 항목으로 적어 주세요.');
    }
    const choices = answers.map(([label], index) => ({ id: 'answer-' + (index + 1), label }));
    return {
        ...details,
        kind: 'multiple',
        choices: [...choices, { id: 'distractor', label: distractor }],
        correct: choices.map(choice => choice.id),
        shuffleChoices: true,
    };
}

export function preparePblLesson<T extends PblCase>(lesson: T): T {
    const steps = lesson.steps.map(step => {
        if (step.type !== 'question' || step.question.kind !== 'text') return step;
        const distractor = pblListDistractor(lesson.id, step.question);
        return distractor ? { ...step, question: pblListQuestion(step.question, distractor) } : step;
    });
    return { ...lesson, steps };
}

export function shuffledPblChoices(choices: readonly PblChoice[], random = Math.random) {
    const order = [...choices];
    for (let index = order.length - 1; index > 0; index--) {
        const next = Math.floor(random() * (index + 1));
        [order[index], order[next]] = [order[next], order[index]];
    }
    return order;
}

export function scorePblText(value: string, groups: readonly (readonly string[])[]) {
    const entries = value.split(/[\r\n,;]+/).map(answer => normalizeAnswer(answer.replace(/^\s*\d+[.)]\s*/, ''))).filter(Boolean);
    const matched = new Set<number>();
    let unknown = 0;
    for (const entry of entries) {
        const index = groups.findIndex(group => group.some(alias => normalizeAnswer(alias) === entry));
        if (index === -1) unknown++;
        else matched.add(index);
    }
    return { missing: groups.length - matched.size, unknown };
}
