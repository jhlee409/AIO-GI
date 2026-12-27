export type CpxClosingQuestion = {
    question: number;
    total: number;
};

export type CpxInterviewMessage = {
    role: 'user' | 'assistant';
    content: string;
    needsClarification?: boolean;
    closing?: CpxClosingQuestion;
};

export type CpxInterviewReply = {
    message: string;
    isEnded: boolean;
    needsClarification?: boolean;
    closingStarted?: boolean;
    closing?: CpxClosingQuestion;
    countsAsQuestion?: boolean;
    validQuestionCount?: number;
    requiredQuestions?: number;
    completionEligible?: boolean;
};

export type CpxFeedbackStatus = 'covered' | 'partial' | 'missed' | 'uncertain';

export type CpxFeedbackItem = {
    id: string;
    label: string;
    status: CpxFeedbackStatus;
    evidence: string[];
    missingQuestions: string[];
    unansweredQuestions?: string[];
    uncertainQuestions?: string[];
};
