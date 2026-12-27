import * as errorHandler from '../lib/error-handler.ts';
import * as providerCost from '../lib/cpx-provider-cost.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../app/api/cpx/chat/route.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});

async function runChat(choices, { rejectReservation = Infinity, rejectAdmission = false } = {}) {
  const requests = [];
  const reservations = [];
  const settled = [];
  let finished = false;
  const moduleStub = { exports: {} };
  class NextResponse {
    static json(body, options = {}) { return { body, status: options.status ?? 200 }; }
  }
  const sandbox = {
    exports: moduleStub.exports,
    module: moduleStub,
    process: { env: { OPENAI_API_KEY: 'test-key' } },
    AbortSignal,
    console,
    require(id) {
      if (id === '@/lib/error-handler') return errorHandler;
      if (id === 'next/server') return { NextResponse };
      if (id === '@/lib/firebase-admin') return { getAdminDb: () => ({}) };
      if (id === '@/lib/cpx-progress') return {
        CPX_MIN_VALID_QUESTIONS: 10,
        validCpxAttemptId: () => false,
        readCpxProgress: async () => ({ validQuestionCount: 0, closingStarted: false, closingAnswers: 0, completed: false }),
        recordCpxValidQuestion: async () => ({ validQuestionCount: 0, counted: false }),
        markCpxClosingStarted: async () => ({ ok: false, validQuestionCount: 0 }),
        recordCpxClosingAnswer: async () => ({ validQuestionCount: 0, closingStarted: false, closingAnswers: 0, completed: false }),
      };
      if (id === '@/lib/api-auth') return { withTrainingCycleWrite: action => action(), requireUser: async () => ({ uid: 'u1', email: 'learner@example.com' }) };
      if (id === '@/lib/cpx-broad-question') return { getCpxBroadQuestionOverride: () => null };
      if (id === '@/lib/cpx-chat-config') return { getCpxChatMaxTokens: () => 2048 };
      if (id === '@/lib/cpx-provider-cost') return providerCost;
      if (id === '@/lib/cpx-usage') return {
        async startCpxRequest(email, lane) {
          assert.equal(email, 'learner@example.com');
          assert.equal(lane, 'chat');
          if (rejectAdmission) throw Object.assign(new Error('limited'), { limited: true });
          return {
            async reserve(maximum) {
              if (reservations.length >= rejectReservation) throw Object.assign(new Error('limited'), { limited: true });
              reservations.push(maximum);
              return { complete: value => settled.push(value) };
            },
            async finish() { finished = true; },
          };
        },
        cpxQuotaResponse: error => error.limited ? NextResponse.json({ error: '한도에 도달했습니다.' }, { status: 429 }) : null,
      };
      if (id === '@/lib/cpx-chat-prompt') return { buildCpxChatSystemPrompt: () => 'scenario prompt' };
      if (id === '@/lib/cpx-interview-server') return { getCpxInterviewCase: () => null, CpxInterviewProviderError: Error };
      if (id === '@/lib/cpx-closing-flow') return {
        CPX_FINAL_CLOSING_MESSAGE: 'end marker',
        getCpxClosingFlowOverride: () => null,
      };
      throw new Error(`Unexpected import: ${id}`);
    },
    async fetch(url, options) {
      requests.push({ url, body: JSON.parse(options.body) });
      const choice = choices[requests.length - 1];
      assert.equal(reservations.length, requests.length, 'each provider attempt must be reserved first');
      return { ok: true, json: async () => ({ choices: [choice], usage: { prompt_tokens: 100, completion_tokens: 50 } }) };
    },
  };
  vm.runInNewContext(compiled.outputText, sandbox);
  const result = await moduleStub.exports.POST({
    json: async () => ({ scenario: 'scenario', messages: [{ role: 'user', content: 'question' }] }),
    headers: new Headers(), signal: new AbortController().signal,
  });
  return { result, requests, reservations, settled, finished };
}

const retried = await runChat([
  { message: { content: 'partial' }, finish_reason: 'length' },
  { message: { content: 'complete answer' }, finish_reason: 'stop' },
]);
assert.equal(retried.result.body.message, 'complete answer');
assert.equal(retried.requests.length, 2);
assert.equal(retried.requests[0].body.model, 'gpt-6-luna');
assert.equal(retried.requests[0].body.reasoning_effort, 'low');
assert.equal(retried.requests[0].body.max_completion_tokens, 2048);
assert.equal(retried.requests[1].body.max_completion_tokens, 8192);
assert.equal(retried.reservations.length, 2);
assert.equal(retried.settled.length, 2);
assert.ok(retried.finished);
assert.equal('temperature' in retried.requests[0].body, false);
assert.equal('max_tokens' in retried.requests[0].body, false);

const empty = await runChat([
  { message: { content: '' }, finish_reason: 'length' },
  { message: { content: 'answer after retry' }, finish_reason: 'stop' },
]);
assert.equal(empty.result.body.message, 'answer after retry');

const failed = await runChat([
  { message: { content: '' }, finish_reason: 'length' },
  { message: { content: 'still partial' }, finish_reason: 'length' },
]);
assert.equal(failed.result.status, 502);
assert.equal(failed.result.body.message, undefined);

const denied = await runChat([], { rejectAdmission: true });
assert.equal(denied.result.status, 429);
assert.equal(denied.requests.length, 0);

const retryDenied = await runChat([{ message: { content: 'partial' }, finish_reason: 'length' }], { rejectReservation: 1 });
assert.equal(retryDenied.result.status, 429);
assert.equal(retryDenied.requests.length, 1);
assert.ok(retryDenied.finished);
