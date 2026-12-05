export const CPX_CLOSING_SERIOUSNESS_QUESTION = '혹시 이게 심각한 병인가요?';
export const CPX_CLOSING_NEXT_TEST_QUESTION = '그럼 저는 무슨 검사를 받게 되나요?';

interface CpxChatMessage {
    role: string;
    content: string;
}

interface CpxClosingFlowInput {
    scenario: string;
    messages: CpxChatMessage[];
}

interface CpxClosingFlowOverride {
    message: string;
    isEnded: boolean;
}

function normalizeInterviewSpeech(text: string): string {
    return normalizeText(text.replace(/[,.!?，。？！]/g, ' '));
}

export function isInterviewAcknowledgement(text: string): boolean {
    const words = normalizeInterviewSpeech(text).replace(/^(?:(?:네|예)\s+)+/, '');
    const understood = /^(?:잘\s*)?(?:알겠습니다|알겠어요|알았어요|알았습니다|이해했습니다|이해했어요)(?:\s|$)/;
    const remaining = words.replace(understood, '');
    return (remaining === '' && words !== '') ||
        /^(?:(?:말씀해\s*주셔서|말씀|설명)\s*)?(?:감사합니다|고맙습니다|감사했어요|고마워요|수고하셨습니다|고생하셨어요)$/.test(remaining);
}

export function isInterviewClosingIntent(text: string): boolean {
    const words = normalizeInterviewSpeech(text)
        .replace(/^(?:(?:네|예|알겠습니다|감사합니다|고맙습니다|그럼|그러면|이제|오늘은?|일단|환자분|자)\s+)+/, '')
        .replace(/\s+(?:감사합니다|고맙습니다|수고하셨습니다)$/, '');
    const transition = words.replace(/^(?:문진|면담|인터뷰|진료|질문)(?:은|는|을|를)?\s*/, '');
    const closingVerb = transition.replace(/^(?:이만|여기까지|여기서|이 정도로)\s*/, '');
    if (/^(?:마치겠습니다|마칠게요|마치도록 하겠습니다|마무리하겠습니다|마무리할게요|마무리하죠|종료하겠습니다|끝내겠습니다)$/.test(closingVerb)) {
        return true;
    }
    if (/^(?:이상입니다|여기까지(?:입니다|\s*하겠습니다|\s*할게요)?|이만\s*(?:하겠습니다|할게요)|이 정도면\s*(?:됐습니다|충분합니다))$/.test(transition) ||
        /^(?:제가\s*)?(?:더|추가로)\s*(?:여쭐|여쭤볼|물어볼)\s*(?:것|게|질문)(?:은|이|도)?\s*없(?:습니다|네요|어요)$/.test(words)) {
        return true;
    }

    const invitation = words.replace(/^(?:(?:더|또|혹시|추가로|마지막으로)\s*)+/, '');
    const subject = /^(?:궁금(?:하신|한)\s*(?:점|사항|것|게|거)|(?:여쭤보실|물어보실)\s*(?:점|것|게|거)|(?:추가\s*)?질문)/;
    if (!subject.test(invitation)) return false;
    const response = invitation.replace(subject, '').replace(/^(?:이|은|는|도)?\s*(?:더\s*)?/, '');
    return /^(?:있|없)(?:으신가요|으세요|으실까요|나요|어요|죠)$/.test(response) ||
        /^있(?:으시면|으면)\s*말씀해\s*(?:주세요|주시겠어요)$/.test(response);
}

function isCpx07Scenario(scenario: string): boolean {
    return /케이스 ID:\s*cpx_07/.test(scenario) || /CPX_07_hematemesis/.test(scenario);
}

export function parseScenarioClosingQuestions(scenario: string): string[] {
    const questions: string[] = [];
    let isInClosingQuestionSection = false;

    for (const line of scenario.split('\n')) {
        const sectionMatch = line.match(/^##\s+(.+?)\s*$/);
        if (sectionMatch) {
            isInClosingQuestionSection = normalizeText(sectionMatch[1] || '') === '종료 후 환자 질문';
            continue;
        }

        if (!isInClosingQuestionSection) continue;

        const questionMatch = line.match(/^-\s*(?:\d+\.\s*)?(.+?)\s*$/);
        const question = normalizeText(questionMatch?.[1] || '');
        if (question) {
            questions.push(question);
        }
    }

    return questions;
}

function getScenarioClosingQuestions(scenario: string): string[] {
    const parsedQuestions = parseScenarioClosingQuestions(scenario);
    if (parsedQuestions.length) {
        return parsedQuestions;
    }

    return isCpx07Scenario(scenario)
        ? [CPX_CLOSING_SERIOUSNESS_QUESTION, CPX_CLOSING_NEXT_TEST_QUESTION]
        : [];
}

function lastMessage(messages: CpxChatMessage[]): CpxChatMessage | undefined {
    return messages[messages.length - 1];
}

function hasAssistantMessage(messages: CpxChatMessage[], content: string): boolean {
    return messages.some((message) => message.role === 'assistant' && message.content.includes(content));
}

function normalizeText(text: string): string {
    return text.trim().replace(/\s+/g, ' ');
}

export const CPX_FINAL_CLOSING_MESSAGE = '알겠습니다. 감사합니다. 선생님.';

export function getCpxClosingFlowOverride(input: CpxClosingFlowInput): CpxClosingFlowOverride | null {
    const latestMessage = lastMessage(input.messages);
    if (!latestMessage || latestMessage.role !== 'user') return null;

    const closingQuestions = getScenarioClosingQuestions(input.scenario);
    if (!closingQuestions.length) return null;

    const askedQuestionCount = closingQuestions.filter(question =>
        hasAssistantMessage(input.messages, question)
    ).length;

    if (askedQuestionCount >= closingQuestions.length) {
        return {
            message: CPX_FINAL_CLOSING_MESSAGE,
            isEnded: true,
        };
    }

    if (askedQuestionCount > 0) {
        return {
            message: closingQuestions[askedQuestionCount],
            isEnded: false,
        };
    }

    if (isInterviewClosingIntent(latestMessage.content)) {
        return {
            message: closingQuestions[0],
            isEnded: false,
        };
    }

    return null;
}
