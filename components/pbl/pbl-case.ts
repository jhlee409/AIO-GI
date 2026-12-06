export type PblImage = {
    id: string;
    title: string;
    fileName: string;
    tabLabel?: string;
};

type PblChoice = {
    id: string;
    label: string;
};

export type PblQuestion = {
    kind: 'single' | 'multiple';
    prompt: string;
    choices: readonly PblChoice[];
    correct: readonly string[];
    hint: string;
    feedback: readonly string[];
};

type PblStepDetails = {
    title: string;
    images?: readonly PblImage[];
    action?: string;
};

export type PblStep = PblStepDetails & (
    | { type: 'introduction'; prompt: string; facts: readonly string[] }
    | { type: 'question'; question: PblQuestion }
    | { type: 'summary'; summary: readonly string[] }
    | { type: 'assignment'; items: readonly string[]; fileName: string; recipient: string }
);

export type PblCase = {
    id: string;
    title: string;
    steps: readonly PblStep[];
};

export function isCorrectPblSelection(selection: readonly string[], expected: readonly string[]) {
    return selection.length === expected.length && expected.every(answer => selection.includes(answer));
}
