/**
 * API Route: CPX Chat with ChatGPT
 * Handles conversation with ChatGPT for patient history taking
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { getCpxBroadQuestionOverride } from '@/lib/cpx-broad-question';
import { getCpxChatMaxTokens } from '@/lib/cpx-chat-config';
import { cpxTextUsageCost, reserveCpxTextCost } from '@/lib/cpx-provider-cost';
import { cpxQuotaResponse, startCpxRequest, type CpxUsageSession } from '@/lib/cpx-usage';
import { buildCpxChatSystemPrompt } from '@/lib/cpx-chat-prompt';
import { CPX_FINAL_CLOSING_MESSAGE, getCpxClosingFlowOverride } from '@/lib/cpx-closing-flow';
import type { CpxInterviewMessage } from '@/lib/cpx-interview';
import {
    CpxInterviewProviderError,
    getCpxClosingStep,
    getCpxInterviewCase,
    getCpxInterviewClosing,
    getCpxInterviewFeedback,
    getCpxInterviewTurn,
    isCpxInterviewEnded,
} from '@/lib/cpx-interview-server';
import {
    CPX_MIN_VALID_QUESTIONS,
    markCpxClosingStarted,
    readCpxProgress,
    recordCpxClosingAnswer,
    recordCpxValidQuestion,
    validCpxAttemptId,
} from '@/lib/cpx-progress';
import { getErrorDetails } from '@/lib/error-handler';

interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

export async function POST(request: NextRequest) {
    const access = await requireUser(request);
    if (access instanceof NextResponse) return access;
    let quota: CpxUsageSession | undefined;
    try {
        quota = await startCpxRequest(access.email, 'chat');
        if (Number(request.headers.get('content-length')) > 512 * 1024) {
            return NextResponse.json({ error: '면담 기록이 너무 큽니다.' }, { status: 413 });
        }
        const body = await request.json();
        const { messages: rawMessages, scenario, caseId, action, cpxAttemptId } = body;

        if (!Array.isArray(rawMessages) || rawMessages.length > 100 || rawMessages.some(
            (message: unknown) => !message || typeof message !== 'object' ||
                !('content' in message) || typeof message.content !== 'string' || message.content.length > 10000 ||
                !('role' in message) || (message.role !== 'user' && message.role !== 'assistant')
        ) || rawMessages.reduce((sum: number, message: CpxInterviewMessage) => sum + message.content.length, 0) > 40000) {
            return NextResponse.json(
                { error: '면담 기록을 확인해 주세요.' },
                { status: 400 }
            );
        }
        // Forward only the existing interview fields. Arbitrary attached JSON
        // cannot inflate the provider prompt or change its role.
        const messages: CpxInterviewMessage[] = rawMessages.map((message: CpxInterviewMessage) => ({
            role: message.role, content: message.content,
            ...(message.needsClarification === true ? { needsClarification: true } : {}),
            ...(message.closing && Number.isSafeInteger(message.closing.question) && Number.isSafeInteger(message.closing.total)
                ? { closing: { question: message.closing.question, total: message.closing.total } } : {}),
        }));

        const interviewCase = getCpxInterviewCase(caseId);
        if (interviewCase) {
            if (messages.some((message: CpxInterviewMessage) =>
                message.role !== 'user' && message.role !== 'assistant') ||
                messages.reduce((sum: number, message: CpxInterviewMessage) => sum + message.content.length, 0) > 24000 ||
                ![undefined, 'turn', 'start_closing', 'feedback'].includes(action)) {
                return NextResponse.json({ error: '면담 기록을 확인해 주세요.' }, { status: 400 });
            }
            const apiKey = process.env.OPENAI_API_KEY;
            if (action === 'feedback') {
                if (!isCpxInterviewEnded(interviewCase, messages)) {
                    return NextResponse.json({ error: '면담을 마친 뒤 피드백을 확인해 주세요.' }, { status: 400 });
                }
                if (!apiKey) return NextResponse.json({ error: 'AI 설정을 확인해 주세요.' }, { status: 503 });
                return NextResponse.json({ feedback: await getCpxInterviewFeedback(apiKey, interviewCase, messages, quota, request.signal) });
            }
            if (isCpxInterviewEnded(interviewCase, messages)) {
                return NextResponse.json({ error: '이미 종료된 면담입니다.' }, { status: 409 });
            }
            const db = getAdminDb();
            const hasAttempt = validCpxAttemptId(cpxAttemptId);
            const currentStep = getCpxClosingStep(interviewCase, messages);
            const currentProgress = hasAttempt
                ? await readCpxProgress(db, access.uid, cpxAttemptId, interviewCase.scenario.caseId)
                : { validQuestionCount: 0, closingStarted: false, closingAnswers: 0, completed: false };

            if (action === 'start_closing') {
                if (currentStep > 0) {
                    return NextResponse.json(
                        { code: 'CPX_ANSWER_CLOSING_REQUIRED', error: '환자의 마무리 질문에 직접 답변을 입력해 주세요.' },
                        { status: 400 }
                    );
                }
                if (!hasAttempt) {
                    return NextResponse.json(
                        { code: 'CPX_MIN_QUESTIONS_REQUIRED', error: `유효한 문진 질문을 ${CPX_MIN_VALID_QUESTIONS}개 이상 진행한 뒤 [면담 마무리] 버튼을 눌러 주세요.` },
                        { status: 409 }
                    );
                }
                const started = await markCpxClosingStarted(db, access.uid, cpxAttemptId, interviewCase.scenario.caseId, CPX_MIN_VALID_QUESTIONS);
                if (!started.ok) {
                    return NextResponse.json(
                        {
                            code: 'CPX_MIN_QUESTIONS_REQUIRED',
                            error: `유효한 문진 질문을 ${CPX_MIN_VALID_QUESTIONS}개 이상 진행한 뒤 [면담 마무리] 버튼을 눌러 주세요. (현재 ${started.validQuestionCount}/${CPX_MIN_VALID_QUESTIONS})`,
                            validQuestionCount: started.validQuestionCount,
                            requiredQuestions: CPX_MIN_VALID_QUESTIONS,
                        },
                        { status: 409 }
                    );
                }
                const closingReply = getCpxInterviewClosing(interviewCase, messages);
                return NextResponse.json({
                    ...closingReply,
                    validQuestionCount: started.validQuestionCount,
                    requiredQuestions: CPX_MIN_VALID_QUESTIONS,
                });
            }
            if (messages.at(-1)?.role !== 'user') {
                return NextResponse.json({ error: '환자에게 할 질문을 입력해 주세요.' }, { status: 400 });
            }
            if (!apiKey) return NextResponse.json({ error: 'AI 설정을 확인해 주세요.' }, { status: 503 });
            const reply = await getCpxInterviewTurn(apiKey, interviewCase, messages, quota, request.signal, {
                requireExplicitClosing: true,
                validQuestionCount: currentProgress.validQuestionCount,
                minQuestionsForClosing: CPX_MIN_VALID_QUESTIONS,
            });
            let validQuestionCount = currentProgress.validQuestionCount;
            let completionEligible = false;
            if (hasAttempt) {
                if (currentStep === 0 && reply.countsAsQuestion === true && !reply.needsClarification && !reply.closingStarted && !reply.isEnded) {
                    const recorded = await recordCpxValidQuestion(
                        db,
                        access.uid,
                        cpxAttemptId,
                        interviewCase.scenario.caseId,
                        messages.at(-1)!.content
                    );
                    validQuestionCount = recorded.validQuestionCount;
                } else if (currentStep > 0 && (reply.closingStarted || reply.isEnded)) {
                    const closingProgress = await recordCpxClosingAnswer(
                        db,
                        access.uid,
                        cpxAttemptId,
                        interviewCase.scenario.caseId,
                        currentStep,
                        interviewCase.closingQuestions.length,
                        reply.isEnded,
                        CPX_MIN_VALID_QUESTIONS
                    );
                    validQuestionCount = closingProgress.validQuestionCount;
                    completionEligible = closingProgress.completed;
                }
            }
            return NextResponse.json({
                ...reply,
                validQuestionCount,
                requiredQuestions: CPX_MIN_VALID_QUESTIONS,
                ...(reply.isEnded ? { completionEligible } : {}),
            });
        }

        if (typeof scenario !== 'string' || !scenario.trim() || scenario.length > 20000) {
            return NextResponse.json(
                { error: 'Scenario is required', received: scenario ? 'empty string' : 'undefined' },
                { status: 400 }
            );
        }

        const closingFlowOverride = getCpxClosingFlowOverride({ messages, scenario });
        if (closingFlowOverride) {
            return NextResponse.json(closingFlowOverride);
        }

        const broadQuestionOverride = getCpxBroadQuestionOverride(messages);
        if (broadQuestionOverride) {
            return NextResponse.json(broadQuestionOverride);
        }

        const apiKey = process.env.OPENAI_API_KEY;
        if (!apiKey) {
            return NextResponse.json(
                { error: 'OpenAI API key is not configured' },
                { status: 500 }
            );
        }

        // Prepare messages for ChatGPT
        // System message includes the scenario and instructions
        const systemMessage: ChatMessage = {
            role: 'system',
            content: buildCpxChatSystemPrompt(scenario)
        };

        // Convert user messages to ChatGPT format
        const chatMessages: ChatMessage[] = [
            systemMessage,
            ...messages.map((msg: { role: string; content: string }) => ({
                role: msg.role === 'user' ? 'user' as const : 'assistant' as const,
                content: msg.content
            }))
        ];

        const initialTokenLimit = getCpxChatMaxTokens();
        const tokenLimits = [initialTokenLimit, Math.max(8192, initialTokenLimit * 2)];
        let assistantMessage = '';

        // Reasoning tokens count toward the completion limit. Retry once if they
        // consume the answer budget or the visible response is cut short.
        for (const maxCompletionTokens of tokenLimits) {
            request.signal.throwIfAborted();
            const providerBody = JSON.stringify({
                model: 'gpt-6-luna',
                messages: chatMessages,
                reasoning_effort: 'low',
                max_completion_tokens: maxCompletionTokens,
            });
            const charge = await quota.reserve(reserveCpxTextCost('gpt-6-luna', providerBody, maxCompletionTokens));
            if (request.signal.aborted) { charge.complete(0); request.signal.throwIfAborted(); }
            const response = await fetch('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`,
                },
                body: providerBody,
                signal: AbortSignal.any([request.signal, AbortSignal.timeout(25000)]),
            });

            if (!response.ok) {
                console.error('CPX chat provider returned status', response.status);
                return NextResponse.json(
                    { error: 'AI 응답을 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.' },
                    { status: response.status }
                );
            }

            const data = await response.json();
            charge.complete(cpxTextUsageCost('gpt-6-luna', data.usage));
            const choice = data.choices?.[0];
            assistantMessage = choice?.message?.content?.trim() || '';
            if (assistantMessage && choice?.finish_reason === 'stop') {
                break;
            }
            assistantMessage = '';
        }

        if (!assistantMessage) {
            console.error('OpenAI API returned no complete CPX chat response');
            return NextResponse.json(
                { error: '환자 답변을 완성하지 못했습니다. 다시 시도해 주세요.' },
                { status: 502 }
            );
        }

        // Check if conversation should end
        const isEnded = assistantMessage.includes(CPX_FINAL_CLOSING_MESSAGE) ||
                       assistantMessage.includes('대화 종료') ||
                       assistantMessage.toLowerCase().includes('conversation ended');

        return NextResponse.json({
            message: assistantMessage,
            isEnded,
        });
    } catch (error) {
        const limited = cpxQuotaResponse(error);
        if (limited) return limited;
        const errorDetails = getErrorDetails(error);
        if (error instanceof CpxInterviewProviderError || errorDetails.name === 'TimeoutError') {
            return NextResponse.json({ error: 'AI 응답을 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.' }, { status: 503 });
        }
        console.error('Error in CPX chat:', error);
        return NextResponse.json(
            { error: errorDetails.message || 'Failed to process chat request' },
            { status: 500 }
        );
    } finally {
        await quota?.finish();
    }
}

