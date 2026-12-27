import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import ts from 'typescript';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

const root = path.resolve(import.meta.dirname, '..');

function load(name, globals = {}, cache = new Map()) {
  const filename = path.join(root, name);
  if (cache.has(filename)) return cache.get(filename);
  if (name.endsWith('.json')) return JSON.parse(fs.readFileSync(filename, 'utf8'));
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    fileName: filename,
  });
  const exports = {};
  cache.set(filename, exports);
  vm.runInNewContext(compiled.outputText, {
    exports, process, AbortSignal, console, Buffer, URL, TextEncoder, setTimeout, clearTimeout, ...globals,
    require(id) {
      if (id === 'ws') return globals.WebSocket || {};
      if (id === 'react/jsx-runtime') return jsxRuntime;
      if (!id.startsWith('.')) throw new Error('Unexpected import ' + id);
      const resolved = path.relative(root, path.resolve(path.dirname(filename), id));
      return load(resolved.endsWith('.json') ? resolved : resolved + '.ts', globals, cache);
    },
  });
  return exports;
}

test('Dysphagia-specific audio remains scoped to cpx_01', () => {
  const { isCpxDysphagiaPilot } = load('lib/cpx-dysphagia.ts');
  assert.equal(isCpxDysphagiaPilot('cpx_01'), true);
  for (let n = 2; n <= 10; n++) {
    assert.equal(isCpxDysphagiaPilot('cpx_' + String(n).padStart(2, '0')), false);
  }
});

test('Practice feedback accepts an equivalent question and lists only the missing part of a group', () => {
  const { validateCpxInterviewFeedback, getCpxInterviewCase } = load('lib/cpx-interview-server.ts');
  const learnerTurns = [{ turn: 1, text: '처음 음식이 걸린 게 언제쯤이었어요?', needsClarification: false }];
  const feedback = validateCpxInterviewFeedback(getCpxInterviewCase('cpx_01').checklist, learnerTurns, [
    { id: 'onset', status: 'checked', evidence: { turn: 1, quote: learnerTurns[0].text } },
    { id: 'progression', status: 'missed', evidence: null },
    { id: 'liquids', status: 'checked', evidence: { turn: 1, quote: '물도 어렵나요?' } },
    { id: 'intake_change', status: 'missed', evidence: null },
    { id: 'weight_change', status: 'missed', evidence: null },
  ]);
  const timeCourse = feedback.find(item => item.id === 'time_course');
  assert.equal(timeCourse.status, 'partial');
  assert.deepEqual([...timeCourse.evidence], [learnerTurns[0].text]);
  assert.deepEqual([...timeCourse.missingQuestions], ['처음에 비해 삼키는 불편함이 지금은 어떤가요?']);
  assert.equal(feedback.find(item => item.id === 'solid_liquid').status, 'uncertain');
  assert.equal(feedback.find(item => item.id === 'solid_liquid').missingQuestions.length, 0);
  assert.equal(feedback.find(item => item.id === 'oral_intake').status, 'missed');
});

function loadWithPatientResponses(...responses) {
  const requests = [];
  const server = load('lib/cpx-interview-server.ts', {
    async fetch(_url, options) {
      const output = responses[requests.length];
      requests.push(JSON.parse(options.body));
      assert.ok(output, 'Unexpected model request');
      return {
        ok: true,
        json: async () => ({
          status: 'completed',
          usage: { input_tokens: 1000, output_tokens: 100, input_tokens_details: { cached_tokens: 200, cache_write_tokens: 300 } },
          output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(output) }] }],
        }),
      };
    },
  });
  return { server, requests };
}

test('structured patient turns and missed-question feedback reserve usage while a local closing reply does not', async () => {
  const { server, requests } = loadWithPatientResponses(
    { intent: 'question', factIds: ['dysphagia_onset'], reply: '3개월 전부터였어요.' },
    { items: [] },
  );
  const reservations = [], reconciled = [];
  const meter = { async reserve(maximum) {
    assert.equal(requests.length, reservations.length);
    reservations.push(maximum);
    return { complete: actual => reconciled.push(actual) };
  } };
  const c = server.getCpxInterviewCase('cpx_01');
  const history = [{ role: 'user', content: '언제부터 삼키기 힘드셨나요?' }];
  const answer = await server.getCpxInterviewTurn('key', c, history, meter, new AbortController().signal);
  assert.equal(answer.message, '3개월 전부터였어요.');
  history.push({ role: 'assistant', content: answer.message });
  const closing = await server.getCpxInterviewTurn('key', c, [...history, { role: 'user', content: '마치겠습니다.' }], meter);
  assert.equal(closing.closingStarted, true);
  assert.equal(reservations.length, 1);
  await server.getCpxInterviewFeedback('key', c, history, meter);
  assert.equal(reservations.length, 2);
  assert.equal(reconciled.length, 2);
  assert.equal(requests[0].model, 'gpt-6.2-sol');
  assert.equal(requests[0].reasoning.effort, 'low');
  assert.equal(requests[1].model, 'gpt-6.2-sol');
  assert.equal(requests[1].reasoning.effort, 'medium');
  assert.ok(reservations.every(value => value > 2770));
  assert.deepEqual(reconciled, [2770, 2770]);
});

test('A compound turn is replaced with a clarifying question, then a narrowed question gets its own answer', async () => {
  const { server } = loadWithPatientResponses(
    { intent: 'compound', factIds: ['dysphagia_onset', 'dysphagia_progression'], reply: '3개월 전부터 심해졌어요.' },
    { intent: 'question', factIds: ['dysphagia_onset'], reply: '3개월 전이에요.' },
  );
  const messages = [{ role: 'user', content: '언제 시작했고 점점 심해지셨나요' }];
  const clarification = await server.getCpxInterviewTurn('test-key', server.getCpxInterviewCase('cpx_01'), messages);
  assert.equal(clarification.needsClarification, true);
  assert.match(clarification.message, /어느 것부터/);
  assert.doesNotMatch(clarification.message, /3개월|심해/);
  assert.equal(clarification.isEnded, false);
  messages.push({ role: 'assistant', content: clarification.message, needsClarification: true },
    { role: 'user', content: '처음 음식이 걸린 게 언제쯤이었어요?' });
  const answer = await server.getCpxInterviewTurn('test-key', server.getCpxInterviewCase('cpx_01'), messages);
  assert.equal(answer.message, '3개월 전이에요.');
  assert.notEqual(answer.needsClarification, true);
});

test('Practice feedback recognizes a deferred compound question but distinguishes its unanswered part', async () => {
  const compound = '언제부터 걸렸고 점점 심해졌나요?';
  const onset = '처음 음식이 걸리기 시작한 건 언제예요?';
  const progression = '예전보다 지금 더 힘드세요?';
  const { server, requests } = loadWithPatientResponses({
    items: [
      { id: 'onset', status: 'checked', evidence: { turn: 2, quote: onset, answerTurn: 2 } },
      { id: 'progression', status: 'asked', evidence: { turn: 1, quote: '점점 심해졌나요?', answerTurn: null } },
    ],
  }, {
    items: [
      { id: 'onset', status: 'checked', evidence: { turn: 2, quote: onset, answerTurn: 2 } },
      { id: 'progression', status: 'checked', evidence: { turn: 3, quote: progression, answerTurn: 3 } },
    ],
  });
  const messages = [
    { role: 'user', content: compound },
    { role: 'assistant', content: '어느 것부터 말씀드리면 될까요?', needsClarification: true },
    { role: 'user', content: onset },
    { role: 'assistant', content: '3개월 전이에요.' },
  ];
  const partial = (await server.getCpxInterviewFeedback('test-key', server.getCpxInterviewCase('cpx_01'), messages))[0];
  assert.equal(partial.status, 'partial');
  assert.deepEqual([...partial.evidence], [onset, '점점 심해졌나요?']);
  assert.deepEqual([...partial.unansweredQuestions], ['처음에 비해 삼키는 불편함이 지금은 어떤가요?']);
  assert.equal(partial.missingQuestions.length, 0);
  const sent = JSON.parse(requests[0].input[1].content);
  assert.deepEqual(sent.interview.filter(item => 'turn' in item).map(({ needsClarification }) => needsClarification), [true, false]);
  assert.equal(sent.interview[1].patient, messages[1].content);
  assert.equal(sent.interview.length, messages.length);
  assert.equal(sent.requiredChecks.length, 17);
  const covered = (await server.getCpxInterviewFeedback('test-key', server.getCpxInterviewCase('cpx_01'), [
    ...messages, { role: 'user', content: progression }, { role: 'assistant', content: '네, 점점 심해졌어요.' },
  ]))[0];
  assert.equal(covered.status, 'covered');
  assert.deepEqual([...covered.evidence], [onset, progression]);
  assert.equal(covered.missingQuestions.length, 0);
});

test('All ten CPX cases independently recheck only suspected omissions with medium reasoning and preserve confirmed evidence', async () => {
  for (let index = 1; index <= 10; index++) {
    const id = 'cpx_' + String(index).padStart(2, '0');
    const first = load('lib/cpx-interview-server.ts').getCpxInterviewCase(id).checklist.flatMap(group => group.checks);
    const [corrected, omitted, unanswered] = first;
    const { server, requests } = loadWithPatientResponses({ items: [
      { id: corrected.id, status: 'missed', evidence: null },
      { id: omitted.id, status: 'missed', evidence: null },
      { id: unanswered.id, status: 'asked', evidence: { turn: 2, quote: unanswered.question, answerTurn: null } },
    ] }, { items: [
      { id: corrected.id, status: 'checked', evidence: { turn: 1, quote: corrected.question, answerTurn: 1 } },
      { id: omitted.id, status: 'missed', evidence: null },
    ] });
    const messages = [
      { role: 'user', content: corrected.question }, { role: 'assistant', content: '그렇습니다.' },
      { role: 'user', content: unanswered.question }, { role: 'assistant', content: '어떤 질문을 말씀하시나요?', needsClarification: true },
    ];
    const charges = [];
    const feedback = await server.getCpxInterviewFeedback('key', server.getCpxInterviewCase(id), messages, {
      async reserve(maximum) { assert.ok(maximum > 0); return { complete: actual => charges.push(actual) }; },
    });
    assert.equal(requests.length, 2, id);
    assert.ok(requests.every(request => request.model === 'gpt-6.2-sol' && request.reasoning.effort === 'medium'), id);
    assert.equal(requests[1].text.format.name, 'cpx_omission_review', id);
    const initialInput = JSON.parse(requests[0].input[1].content);
    const reviewInput = JSON.parse(requests[1].input[1].content);
    assert.deepEqual(reviewInput.interview, initialInput.interview, id);
    assert.deepEqual(reviewInput.requiredChecks.map(row => row[0]), [corrected.id, omitted.id], id);
    assert.deepEqual([...feedback.flatMap(item => item.missingQuestions)], [omitted.question], id);
    assert.deepEqual([...feedback.flatMap(item => item.unansweredQuestions)], [unanswered.question], id);
    assert.ok(feedback.flatMap(item => item.evidence).includes(corrected.question), id);
    assert.deepEqual(charges, [2770, 2770], id);
  }
});

test('An invalid or unavailable omission review is uncertain instead of accusing the learner', async () => {
  const c = load('lib/cpx-interview-server.ts').getCpxInterviewCase('cpx_01');
  const [check] = c.checklist[0].checks;
  const messages = [{ role: 'user', content: check.question }, { role: 'assistant', content: '3개월 전이요.' }];
  const first = { items: [{ id: check.id, status: 'missed', evidence: null }] };
  const invalid = loadWithPatientResponses(first, { items: [{ id: check.id, status: 'checked', evidence: { turn: 99, quote: '잘못된 증거', answerTurn: 99 } }] });
  const invalidFeedback = await invalid.server.getCpxInterviewFeedback('key', invalid.server.getCpxInterviewCase('cpx_01'), messages);
  assert.equal(invalid.requests.length, 2);
  assert.equal(invalidFeedback[0].missingQuestions.length, 0);
  assert.ok(invalidFeedback[0].uncertainQuestions.includes(check.question));

  const limited = loadWithPatientResponses(first);
  let reserves = 0;
  const fallback = await limited.server.getCpxInterviewFeedback('key', limited.server.getCpxInterviewCase('cpx_01'), messages, {
    async reserve() { if (++reserves === 2) throw new Error('Budget limit'); return { complete() {} }; },
  });
  assert.equal(reserves, 2);
  assert.equal(limited.requests.length, 1);
  assert.equal(fallback[0].missingQuestions.length, 0);
  assert.ok(fallback[0].uncertainQuestions.includes(check.question));
});

test('A broad question gives no symptom details and an ambiguous follow-up can use a contextual clarification', async () => {
  const { server } = loadWithPatientResponses(
    { intent: 'broad', factIds: ['dysphagia_onset'], reply: '3개월 전부터였어요.' },
    { intent: 'clarify', factIds: [], reply: '음식이 어디에 걸리는지 물으시는 건가요?' },
  );
  const broad = await server.getCpxInterviewTurn('test-key', server.getCpxInterviewCase('cpx_01'), [{ role: 'user', content: '모든 증상을 말씀해 주세요.' }]);
  assert.equal(broad.message, '어떤 증상부터 말씀드리면 될까요?');
  assert.equal(broad.needsClarification, true);
  const followUp = await server.getCpxInterviewTurn('test-key', server.getCpxInterviewCase('cpx_01'), [{ role: 'user', content: '그건 어때요?' }]);
  assert.equal(followUp.message, '음식이 어디에 걸리는지 물으시는 건가요?');
  assert.equal(followUp.needsClarification, true);
});

test('All ten cases use their own checklist, a single severity question and the original test question', () => {
  const { getCpxInterviewCase, getCpxInterviewClosing, isCpxInterviewEnded, validateCpxInterviewFeedback } = load('lib/cpx-interview-server.ts');
  const expectedCounts = [17, 14, 17, 20, 17, 17, 15, 16, 16, 15];
  for (const [index, count] of expectedCounts.entries()) {
    const caseId = 'cpx_' + String(index + 1).padStart(2, '0');
    const interviewCase = getCpxInterviewCase(caseId);
    assert.equal(interviewCase.scenario.caseId, caseId);
    const checks = interviewCase.checklist.flatMap(group => group.checks);
    assert.equal(checks.length, count, caseId);
    assert.equal(new Set(checks.map(check => check.id)).size, count, caseId);
    const [done, next] = interviewCase.checklist[0].checks;
    const feedback = validateCpxInterviewFeedback(interviewCase.checklist,
      [{ turn: 1, text: done.question, needsClarification: false }],
      [{ id: done.id, status: 'checked', evidence: { turn: 1, quote: done.question } },
        { id: next.id, status: 'missed', evidence: null }]);
    assert.equal(feedback[0].status, 'partial', caseId);
    assert.deepEqual([...feedback[0].missingQuestions], [next.question], caseId);

    const messages = [];
    for (let step = 0; step < 3; step++) {
      const result = getCpxInterviewClosing(interviewCase, messages);
      assert.equal(result.isEnded, step === 2, caseId);
      const expected = caseId === 'cpx_07'
        ? ['제게 심각한 병이 생긴 건 아닌가요?', '앞으로 어떤 검사를 받게 되나요?', '네, 알겠습니다.']
        : ['혹시 이게 심각한 병인가요?', interviewCase.scenario.closingQuestions[1], '알겠습니다. 감사합니다. 선생님.'];
      assert.equal(result.message, expected[step], caseId);
      messages.push({ role: 'assistant', content: result.message });
    }
    assert.equal(isCpxInterviewEnded(interviewCase, messages), true, caseId);
  }
  assert.equal(getCpxInterviewCase('cpx_11'), null);
  assert.equal(getCpxInterviewCase(undefined), null);
});

test('Common spoken closings after history start a single severity question across all ten cases', async () => {
  for (let index = 1; index <= 10; index++) {
    const caseId = 'cpx_' + String(index).padStart(2, '0');
    const { server, requests } = loadWithPatientResponses();
    const interviewCase = server.getCpxInterviewCase(caseId);
    const [asked, missed] = interviewCase.checklist[0].checks;
    const history = [
      { role: 'user', content: asked.question },
      { role: 'assistant', content: '어제부터였어요.' },
    ];
    for (const content of ['알겠습니다', '감사합니다.', '더 궁금하신 점은 없으신가요?', '마치겠습니다']) {
      const reply = await server.getCpxInterviewTurn('test-key', interviewCase, [...history, { role: 'user', content }]);
      assert.equal(reply.message, caseId === 'cpx_07' ? '제게 심각한 병이 생긴 건 아닌가요?' : '혹시 이게 심각한 병인가요?', caseId + ' ' + content);
      assert.equal(reply.closing.question, 1, caseId);
      assert.equal(reply.isEnded, false, caseId);
    }
    const messages = [...history];
    const closingReplies = ['네 알겠습니다', '검사로 원인을 확인해 보겠습니다.', '감사합니다.'];
    for (const [step, content] of closingReplies.entries()) {
      messages.push({ role: 'user', content });
      const reply = await server.getCpxInterviewTurn('test-key', interviewCase, messages);
      const finalMessage = caseId === 'cpx_07' ? '네, 알겠습니다.' : '알겠습니다. 감사합니다. 선생님.';
      assert.equal(reply.message, interviewCase.closingQuestions[step] ?? finalMessage, caseId);
      assert.equal(reply.isEnded, step === 2, caseId);
      if (step < 2) {
        assert.equal(reply.closing.question, step + 1, caseId);
        assert.equal(reply.closing.total, 2, caseId);
      }
      messages.push({ role: 'assistant', content: reply.message, closing: reply.closing });
      assert.equal(server.isCpxInterviewEnded(interviewCase, messages), step === 2, caseId);
    }
    assert.equal(requests.length, 0, caseId);
    const feedback = server.validateCpxInterviewFeedback(interviewCase.checklist,
      [{ turn: 1, text: asked.question, needsClarification: false }],
      [
        { id: asked.id, status: 'checked', evidence: { turn: 1, quote: asked.question } },
        { id: missed.id, status: 'missed', evidence: null },
      ])[0];
    assert.deepEqual([...feedback.missingQuestions], [missed.question], caseId);
  }
});

test('Acknowledgement keeps the opening and pending clarification brief, and a following history question stays in the interview', async () => {
  const { server, requests } = loadWithPatientResponses({
    intent: 'question', factIds: ['dysphagia_onset'], reply: '3개월 전이에요.',
  }, {
    intent: 'question', factIds: ['current_medications'], reply: '먹는 약이 있어요.',
  });
  const interviewCase = server.getCpxInterviewCase('cpx_01');
  const acknowledgement = { role: 'user', content: '알겠습니다.' };
  const opening = await server.getCpxInterviewTurn('test-key', interviewCase, [
    { role: 'assistant', content: '안녕하세요.' }, acknowledgement,
  ]);
  assert.equal(opening.message, '네, 선생님.');
  const earlyThanks = await server.getCpxInterviewTurn('test-key', interviewCase, [
    { role: 'assistant', content: '안녕하세요.' }, { role: 'user', content: '감사합니다.' },
  ]);
  assert.equal(earlyThanks.message, '네, 선생님.');
  const clarification = '어떤 점을 물으시는 건가요?';
  const pending = await server.getCpxInterviewTurn('test-key', interviewCase, [
    { role: 'user', content: '그건 어떤가요?' },
    { role: 'assistant', content: clarification, needsClarification: true },
    acknowledgement,
  ]);
  assert.equal(pending.needsClarification, true);
  assert.equal(pending.message, clarification);
  assert.equal(requests.length, 0);
  const history = await server.getCpxInterviewTurn('test-key', interviewCase, [
    { role: 'assistant', content: interviewCase.closingQuestions[0] },
    { role: 'user', content: '알겠습니다. 음식이 처음 걸렸던 게 언제예요?' },
  ]);
  assert.equal(history.message, '3개월 전이에요.');
  assert.equal(history.isEnded, false);
  assert.equal(history.closing, undefined);
  const thanksBeforeHistory = await server.getCpxInterviewTurn('test-key', interviewCase, [
    { role: 'assistant', content: '3개월 전이에요.' },
    { role: 'user', content: '감사합니다. 마지막으로 드시는 약이 있나요?' },
  ]);
  assert.equal(thanksBeforeHistory.message, '먹는 약이 있어요.');
  assert.equal(thanksBeforeHistory.closing, undefined);
  assert.equal(requests.length, 2);
});

test('An interview opened before the update can finish with its original first question', async () => {
  const { server, requests } = loadWithPatientResponses();
  const interviewCase = server.getCpxInterviewCase('cpx_01');
  const messages = [
    { role: 'assistant', content: interviewCase.scenario.closingQuestions[0] },
    { role: 'user', content: '검사해서 원인을 확인해 보겠습니다.' },
  ];
  const next = await server.getCpxInterviewTurn('test-key', interviewCase, messages);
  assert.equal(next.closing.question, 2);
  assert.equal(next.message, interviewCase.scenario.closingQuestions[1]);
  assert.equal(requests.length, 0);
});

test('Distinct reviewed questions remain separate when one of them was already confirmed', () => {
  const { getCpxInterviewCase, validateCpxInterviewFeedback } = load('lib/cpx-interview-server.ts');
  for (const [caseId, groupId, askedId, missedId] of [
    ['cpx_04', 'bowel_pattern', 'tenesmus', 'nocturnal_defecation'],
    ['cpx_07', 'risk_medications', 'aspirin', 'anticoagulants'],
    ['cpx_08', 'bowel_associated', 'relief_after_defecation', 'urgency'],
    ['cpx_09', 'amount_and_color', 'vomitus_blood', 'bile'],
    ['cpx_10', 'stool_and_biliary', 'jaundice', 'pruritus'],
  ]) {
    const group = getCpxInterviewCase(caseId).checklist.find(item => item.id === groupId);
    const asked = group.checks.find(check => check.id === askedId);
    const missed = group.checks.find(check => check.id === missedId);
    const [feedback] = validateCpxInterviewFeedback([group],
      [{ turn: 1, text: asked.question, needsClarification: false }],
      [
        { id: asked.id, status: 'checked', evidence: { turn: 1, quote: asked.question } },
        { id: missed.id, status: 'missed', evidence: null },
      ]);
    assert.equal(feedback.status, 'partial', caseId);
    assert.deepEqual([...feedback.missingQuestions], [missed.question], caseId);
  }
});

test('Audio verification preserves Korean numbers and WAV PCM structure', () => {
  const { pcmToCpxWav, matchesCpxAudioTranscript } = load('lib/cpx-realtime-voice.ts');
  assert.equal(matchesCpxAudioTranscript('아침 8시쯤이었어요.', '아침 여덟 시쯤이었어요'), true);
  assert.equal(matchesCpxAudioTranscript('3일 전부터요.', '사흘 전부터요'), true);
  assert.equal(matchesCpxAudioTranscript('7일째 못 봤어요.', '칠 일째 못 봤어요'), true);
  assert.equal(matchesCpxAudioTranscript('7일째 못 봤어요.', '이레째 못 봤어요'), true);
  assert.equal(matchesCpxAudioTranscript('1주 전부터요.', '일주일 전부터요'), true);
  assert.equal(matchesCpxAudioTranscript('2개월 전부터요.', '두 달 전부터요'), true);
  assert.equal(matchesCpxAudioTranscript('3일 전부터요.', '나흘 전부터요'), false);
  assert.equal(matchesCpxAudioTranscript('2주 전부터요.', '두 달 전부터요'), false);
  assert.equal(matchesCpxAudioTranscript('8시경이었어요.', '일곱 시경이었어요'), false);
  assert.equal(matchesCpxAudioTranscript('3개월 사이 4kg이 줄었습니다.', '세 달 사이 네 킬로그램이 줄었습니다'), true);
  assert.equal(matchesCpxAudioTranscript('사래는 없었습니다.', '사래는 있었습니다.'), false);
  const wave = pcmToCpxWav(Buffer.alloc(2400));
  assert.equal(wave.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wave.readUInt32LE(24), 24000);
  assert.equal(wave.readUInt32LE(40), 2400);
});

test('CPX voice reuses verified audio only for the same person, case, profile, and exact reply', async () => {
  let connections = 0;
  let wrongTranscript = false;
  let rejectPipelinedRequest = false;
  const voiceRequests = [];
  const sockets = [];
  class WebSocket extends EventEmitter {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 3;
    constructor() {
      super();
      connections++;
      sockets.push(this);
      this.readyState = WebSocket.CONNECTING;
      queueMicrotask(() => {
        if (this.readyState !== WebSocket.CONNECTING) return;
        this.readyState = WebSocket.OPEN;
        this.emit('open');
      });
    }
    send(message) {
      const event = JSON.parse(message);
      const reply = value => this.emit('message', JSON.stringify(value));
      if (event.type === 'session.update') queueMicrotask(() => {
        this.configured = true;
        reply({ type: 'session.updated' });
      });
      if (event.type === 'conversation.item.create') this.text = event.item.content[0].text;
      if (event.type !== 'response.create') return;
      const inline = event.response.conversation === 'none';
      voiceRequests.push({ configured: !!this.configured, inline, effort: event.response.reasoning?.effort });
      this.text = event.response.input?.[0]?.content[0].text ?? this.text;
      queueMicrotask(() => {
        if (inline && rejectPipelinedRequest) {
          reply({ type: 'error', error: { type: 'invalid_request_error', code: 'invalid_value' } });
          return;
        }
        reply({ type: 'response.output_audio.delta', delta: Buffer.alloc(480).toString('base64') });
        reply({ type: 'response.output_audio_transcript.done', transcript: wrongTranscript ? '반대로 말했습니다.' : this.text });
        reply({ type: 'response.done', response: { status: 'completed' } });
      });
    }
    close() {
      if (this.readyState === WebSocket.CLOSED) return;
      this.readyState = WebSocket.CLOSED;
      this.emit('close');
    }
  }
  const { speakCpxPatient, prepareCpxPatientVoice } = load('lib/cpx-realtime-voice.ts', { WebSocket });
  const signal = new AbortController().signal;
  const profile = { voice: 'cedar', speed: 1.3, style: '차분하게 말합니다.' };
  const text = '아스피린은 먹지 않았어요.';
  const charges = [];
  const meter = { async reserve(maximum) { charges.push(maximum); return { complete() {} }; } };
  const play = (uid = 'learner-1', reply = text, voice = profile, caseId = 'cpx_07') => speakCpxPatient('key', uid, caseId, reply, signal, voice, undefined, meter);
  wrongTranscript = true;
  await assert.rejects(play());
  assert.equal(connections, 2);
  assert.equal(charges.length, 2, 'a failed verification retry also reserves usage');
  assert.deepEqual(voiceRequests, [
    { configured: false, inline: true, effort: 'minimal' },
    { configured: true, inline: false, effort: undefined },
  ]);
  wrongTranscript = false;
  const first = await play();
  assert.equal(first.reused, false);
  assert.equal(charges.length, 3);
  const repeated = await play();
  assert.equal(repeated.reused, true);
  assert.equal(repeated.wav, first.wav);
  assert.equal(connections, 3);
  assert.equal(charges.length, 3, 'verified cache reuse must not reserve a paid call');
  assert.equal((await play('learner-2')).reused, false);
  assert.equal((await play('learner-1', text, profile, 'cpx_04')).reused, false);
  assert.equal((await play('learner-1', '아스피린을 먹었어요.')).reused, false);
  assert.equal((await play('learner-1', text, { ...profile, speed: 1 })).reused, false);
  rejectPipelinedRequest = true;
  assert.equal((await play('learner-1', '아직 치료받은 적은 없어요.')).reused, false);
  assert.deepEqual(voiceRequests.slice(-2).map(request => request.inline), [true, false]);
  assert.equal((await play('learner-1', '아직 치료받은 적은 없어요.')).reused, true);

  rejectPipelinedRequest = false;
  const beforePrep = connections;
  const beforeRequests = voiceRequests.length;
  const warmId = 'prepared-turn';
  await prepareCpxPatientVoice('key', 'learner-1', 'cpx_07', warmId, signal);
  assert.equal(connections, beforePrep + 1);
  assert.equal(voiceRequests.length, beforeRequests);
  const speakPrepared = (uid, caseId, reply, id = warmId) => speakCpxPatient('key', uid, caseId, reply, signal, profile, id);
  await speakPrepared('learner-1', 'cpx_04', '처음 들었어요.');
  await speakPrepared('learner-2', 'cpx_07', '처음 들었어요.');
  assert.equal(connections, beforePrep + 3);
  const warmed = await speakPrepared('learner-1', 'cpx_07', '처음 들었어요.');
  assert.equal(connections, beforePrep + 3);
  assert.equal(warmed.reused, false);
  assert.equal((await speakPrepared('learner-1', 'cpx_07', '처음 들었어요.')).wav, warmed.wav);
  assert.equal(connections, beforePrep + 3);
  await speakPrepared('learner-1', 'cpx_07', '한 가지 더 말씀드릴게요.');
  assert.equal(connections, beforePrep + 4);

  const connectingId = 'connecting-turn';
  const preparing = prepareCpxPatientVoice('key', 'learner-1', 'cpx_07', connectingId, signal);
  await speakPrepared('learner-1', 'cpx_07', '어제부터였어요.', connectingId);
  await preparing;
  assert.equal(connections, beforePrep + 5);

  const failedId = 'failed-turn';
  await prepareCpxPatientVoice('key', 'learner-1', 'cpx_07', failedId, signal);
  sockets.at(-1).emit('error', new Error('test disconnect'));
  await speakPrepared('learner-1', 'cpx_07', '오늘은 괜찮아요.', failedId);
  assert.equal(connections, beforePrep + 7);

  const cachedId = 'prepared-for-cached-reply';
  await prepareCpxPatientVoice('key', 'learner-1', 'cpx_07', cachedId, signal);
  const unused = sockets.at(-1);
  const sent = voiceRequests.length;
  assert.equal((await speakPrepared('learner-1', 'cpx_07', '처음 들었어요.', cachedId)).wav, warmed.wav);
  assert.equal(unused.readyState, WebSocket.CLOSED);
  assert.equal(voiceRequests.length, sent);

  const cancelled = new AbortController();
  const cancellation = prepareCpxPatientVoice('key', 'learner-1', 'cpx_07', 'cancelled-turn', cancelled.signal);
  const cancelledSocket = sockets.at(-1);
  cancelled.abort();
  await cancellation;
  assert.equal(cancelledSocket.readyState, WebSocket.CLOSED);
  assert.equal(voiceRequests.length, sent);
});

test('Hematemesis focus selects one question and uses the selection after affirmative follow-up', async () => {
  const { server, requests } = loadWithPatientResponses(
    { intent: 'compound', factIds: [], reply: '시간부터 말씀드리면 될까요?' },
    { intent: 'question', factIds: ['hematemesis_time'], reply: '오늘 아침 8시쯤이었어요.' },
    { intent: 'question', factIds: ['coffee_ground_vs_fresh_blood'], reply: '선지처럼 빨갰어요.' },
  );
  const interview = server.getCpxInterviewCase('cpx_07');
  const messages = [{ role: 'user', content: '오늘 몇 시쯤 토하셨고 피는 얼마나 나왔어요?' }];
  const focus = await server.getCpxInterviewTurn('test-key', interview, messages);
  assert.equal(focus.message, '시간부터 말씀드리면 될까요?');
  assert.equal(focus.needsClarification, true);
  messages.push({ role: 'assistant', content: focus.message, needsClarification: true }, { role: 'user', content: '네.' });
  const time = await server.getCpxInterviewTurn('test-key', interview, messages);
  assert.equal(time.message, '오늘 아침 8시쯤이었어요.');
  assert.equal(JSON.parse(requests[1].input[1].content).pendingClarification, true);
  messages.push({ role: 'assistant', content: time.message }, { role: 'user', content: '선홍색이었나요, 커피 찌꺼기 같았나요?' });
  const color = await server.getCpxInterviewTurn('test-key', interview, messages);
  assert.equal(color.message, '선지처럼 빨갰어요.');
  assert.notEqual(color.needsClarification, true);
});

test('Hematemesis equivalent and deferred compound questions are not listed as missed', async () => {
  const compound = '몇 시쯤 토하셨고 양은 얼마나 나왔어요?';
  const melena = '짜장처럼 까만 변을 보셨어요?';
  const { server, requests } = loadWithPatientResponses({
    items: [
      { id: 'onset', status: 'checked', evidence: { turn: 1, quote: '몇 시쯤 토하셨고', answerTurn: 2 } },
      { id: 'amount', status: 'asked', evidence: { turn: 1, quote: '양은 얼마나 나왔어요?', answerTurn: null } },
      { id: 'melena', status: 'checked', evidence: { turn: 3, quote: melena, answerTurn: 3 } },
      { id: 'color', status: 'missed', evidence: null },
      { id: 'prior_retching', status: 'uncertain', evidence: null },
    ],
  }, { items: [{ id: 'color', status: 'missed', evidence: null }] });
  const interviewCase = server.getCpxInterviewCase('cpx_07');
  const messages = [
    { role: 'user', content: compound },
    { role: 'assistant', content: '시간부터 말씀드리면 될까요?', needsClarification: true },
    { role: 'user', content: '네.' },
    { role: 'assistant', content: '아침 8시였어요.' },
    { role: 'user', content: melena },
    { role: 'assistant', content: '네, 사흘 전부터 까맸어요.' },
  ];
  const feedback = await server.getCpxInterviewFeedback('test-key', interviewCase, messages);
  const amountGroup = feedback.find(item => item.id === 'appearance_and_amount');
  assert.deepEqual([...amountGroup.unansweredQuestions], ['피가 얼마나 나왔는지 기억나세요?']);
  assert.deepEqual([...amountGroup.missingQuestions], ['토한 피는 어떤 색이었나요?']);
  assert.deepEqual([...feedback[0].evidence], ['몇 시쯤 토하셨고']);
  assert.deepEqual([...feedback.find(item => item.id === 'melena_and_retching').evidence], [melena]);
  assert.ok(!feedback.flatMap(item => item.missingQuestions).some(question => /검은색 변/.test(question)));
  const sent = JSON.parse(requests[0].input[1].content);
  assert.equal(sent.interview[1].answerTurn, undefined);
  assert.equal(sent.interview[3].patient, '아침 8시였어요.');
  assert.equal(sent.interview[3].answerTurn, 2);
  assert.equal(sent.interview.length, messages.length);
  assert.equal(sent.requiredChecks.length, 15);
});

test('Hematemesis closes after the test explanation and renders missing questions before the thank-you', async () => {
  const { server, requests } = loadWithPatientResponses();
  const interviewCase = server.getCpxInterviewCase('cpx_07');
  const messages = [
    { role: 'user', content: '짜장처럼 까만 변을 보셨어요?' },
    { role: 'assistant', content: '네, 까맸어요.' },
  ];
  const expected = ['제게 심각한 병이 생긴 건 아닌가요?', '앞으로 어떤 검사를 받게 되나요?', '네, 알겠습니다.'];
  for (const [index, content] of ['오늘은 여기까지 여쭤볼게요.', '출혈 원인은 검사로 확인하겠습니다.', '피검사부터 하고 상태를 보면서 위내시경을 진행하겠습니다.'].entries()) {
    messages.push({ role: 'user', content });
    const reply = await server.getCpxInterviewTurn('test-key', interviewCase, messages);
    assert.equal(reply.message, expected[index]);
    assert.equal(reply.isEnded, index === 2);
    messages.push({ role: 'assistant', content: reply.message, closing: reply.closing });
  }
  assert.equal(server.isCpxInterviewEnded(interviewCase, messages), true);
  assert.equal(requests.length, 0);
  const oldSession = [
    { role: 'assistant', content: '혹시 이게 심각한 병인가요?' },
    { role: 'assistant', content: '그럼 저는 무슨 검사를 받게 되나요?' },
    { role: 'assistant', content: '알겠습니다. 감사합니다. 선생님.' },
  ];
  assert.equal(server.isCpxInterviewEnded(interviewCase, oldSession), true);

  const { CpxHematemesisFeedback } = load('components/CpxHematemesisFeedback.tsx');
  const html = renderToStaticMarkup(jsxRuntime.jsx(CpxHematemesisFeedback, { feedback: [{
    id: 'appearance_and_amount', label: '토혈 형태와 양', evidence: [], status: 'partial',
    missingQuestions: ['토한 피는 어떤 색이었나요?'], unansweredQuestions: ['피가 얼마나 나왔는지 기억나세요?'],
  }] }));
  assert.match(html, /질문하지 않으셨습니다\.<\/p><ul[^>]*><li>토한 피는 어떤 색이었나요\?<\/li><\/ul>/);
  assert.match(html, /물었으나 추가 확인 필요.*얼마나 나왔는지.*참고하시기 바랍니다\. 감사합니다\.<\/p>$/);
  const covered = renderToStaticMarkup(jsxRuntime.jsx(CpxHematemesisFeedback, { feedback: [] }));
  assert.equal(covered, '<p>필수 문진에서 빠진 항목이 없습니다.</p><p>감사합니다.</p>');
});

test('Hematemesis asks why an unrelated question matters and accepts a focused follow-up', async () => {
  const { server, requests } = loadWithPatientResponses(
    { intent: 'relevance_question', factIds: [], reply: '' },
    { intent: 'unknown', factIds: [], reply: '소변에 피가 섞였는지는 잘 모르겠어요.' },
    { intent: 'relevance_question', factIds: [], reply: '' },
    { intent: 'question', factIds: ['urine_output_thirst'], reply: '아니요, 평소와 비슷해요.' },
  );
  const interview = server.getCpxInterviewCase('cpx_07');
  const messages = [{ role: 'user', content: '빈뇨, 다뇨, 혈뇨를 보신 적이 있나요?' }];
  const focus = await server.getCpxInterviewTurn('test-key', interview, messages);
  assert.equal(focus.message, '제 증상의 원인을 찾는 데 중요한 질문인가요?');
  assert.equal(focus.needsClarification, true);
  messages.push({ role: 'assistant', content: focus.message, needsClarification: true }, { role: 'user', content: '네.' });
  const clarify = await server.getCpxInterviewTurn('test-key', interview, messages);
  assert.match(clarify.message, /어떤 점을 확인/);
  assert.equal(requests.length, 1);
  messages.push({ role: 'assistant', content: clarify.message, needsClarification: true },
    { role: 'user', content: '다른 곳에서 출혈했는지 보려고요. 소변에 피가 섞였나요?' });
  const uncertain = await server.getCpxInterviewTurn('test-key', interview, messages);
  assert.equal(uncertain.message, '소변에 피가 섞였는지는 잘 모르겠어요.');
  assert.equal(JSON.parse(requests[1].input[1].content).pendingRelevanceQuestion, true);

  const workplace = await server.getCpxInterviewTurn('test-key', interview, [{ role: 'user', content: '요즘 회사 복지제도는 어떤가요?' }]);
  assert.equal(workplace.message, focus.message);
  const urine = await server.getCpxInterviewTurn('test-key', interview, [{ role: 'user', content: '토혈 뒤 소변량이 줄었나요?' }]);
  assert.equal(urine.message, '아니요, 평소와 비슷해요.');
  assert.notEqual(urine.needsClarification, true);
});

test('Hematemesis keeps rapport brief and guides repeated reassurance back to the complaint', async () => {
  const { server, requests } = loadWithPatientResponses(
    { intent: 'rapport', factIds: [], reply: '' },
    { intent: 'rapport', factIds: [], reply: '' },
    { intent: 'question', factIds: ['stress'], reply: '네, 요즘 회사 일 때문에 스트레스를 받고 있어요.' },
  );
  const interview = server.getCpxInterviewCase('cpx_07');
  const messages = [{ role: 'user', content: '지금 기분이 어떠세요. 힘드시죠?' }];
  const empathy = await server.getCpxInterviewTurn('test-key', interview, messages);
  assert.equal(empathy.message, '피를 토해서 좀 걱정돼요.');
  assert.equal(empathy.isEnded, false);
  messages.push({ role: 'assistant', content: empathy.message }, { role: 'user', content: '많이 힘드시겠어요. 마음이 어떠세요?' });
  const bridge = await server.getCpxInterviewTurn('test-key', interview, messages);
  assert.equal(bridge.message, '피를 토한 일부터 말씀드려도 될까요?');
  assert.equal(bridge.needsClarification, true);
  assert.ok(requests[0].text.format.schema.properties.intent.enum.includes('rapport'));

  const stress = await server.getCpxInterviewTurn('test-key', interview, [{ role: 'user', content: '최근 회사 일로 스트레스를 받으셨어요?' }]);
  assert.match(stress.message, /스트레스를 받고/);
});

test('Each CPX uses its own symptom context, redirects repeated rapport and reopens a relevant question', async () => {
  const contexts = load('data/cpx-review/dialogue-contexts.json');
  assert.equal(Object.keys(contexts).length, 10);
  assert.equal(new Set(Object.values(contexts).map(profile => profile.redirect)).size, 10);
  for (const [caseId, profile] of Object.entries(contexts)) {
    const { server, requests } = loadWithPatientResponses(
      { intent: 'relevance_question', factIds: [], reply: '' },
      { intent: 'rapport', factIds: [], reply: '' },
      { intent: 'rapport', factIds: [], reply: '' },
      { intent: 'opening', factIds: [], reply: '' },
    );
    const interviewCase = server.getCpxInterviewCase(caseId);
    const outside = [{ role: 'user', content: '요즘 회사 복지제도는 어떤가요?' }];
    const relevance = await server.getCpxInterviewTurn('test-key', interviewCase, outside);
    assert.equal(relevance.message, '제 증상의 원인을 찾는 데 중요한 질문인가요?', caseId);
    assert.equal(relevance.needsClarification, true, caseId);
    const acknowledged = await server.getCpxInterviewTurn('test-key', interviewCase, [
      ...outside,
      { role: 'assistant', content: relevance.message, needsClarification: true },
      { role: 'user', content: '네.' },
    ]);
    assert.equal(acknowledged.message, '어떤 점을 확인하시려는 건지 알려주실래요?', caseId);
    assert.equal(requests.length, 1, caseId);
    const originalFacts = ['historyItems', 'negativeFindings', 'medications', 'pastHistory', 'socialHistory', 'examHistory']
      .flatMap(section => interviewCase.scenario[section])
      .map(({ category, answer, keywords }) => [category, answer, keywords]);
    const developer = requests[0].input[0];
    const prefix = developer.content[0];
    assert.equal(developer.role, 'developer', caseId);
    assert.equal(prefix.prompt_cache_breakpoint.mode, 'explicit', caseId);
    assert.ok(prefix.text.includes(profile.topics), caseId);
    const factText = prefix.text.slice(prefix.text.lastIndexOf('\n') + 1);
    assert.deepEqual(JSON.parse(factText).facts, JSON.parse(JSON.stringify(originalFacts)), caseId);
    assert.equal(prefix.text.includes(outside[0].content), false, caseId);

    const empathy = [{ role: 'user', content: '지금 기분이 어떠세요? 힘드시죠?' }];
    const rapport = await server.getCpxInterviewTurn('test-key', interviewCase, empathy);
    assert.equal(rapport.message, profile.rapportReply, caseId);
    empathy.push({ role: 'assistant', content: rapport.message }, { role: 'user', content: '많이 힘드시겠어요.' });
    const redirect = await server.getCpxInterviewTurn('test-key', interviewCase, empathy);
    assert.equal(redirect.message, profile.redirect, caseId);
    assert.equal(redirect.needsClarification, true, caseId);
    assert.equal(requests[2].input[0].content[0].text, prefix.text, caseId);
    assert.equal(requests[2].prompt_cache_key, requests[0].prompt_cache_key, caseId);
    assert.deepEqual(JSON.parse(requests[2].input[1].content).messages, empathy, caseId);
    empathy.push({ role: 'assistant', content: redirect.message, needsClarification: true }, { role: 'user', content: '네.' });
    const opening = await server.getCpxInterviewTurn('test-key', interviewCase, empathy);
    assert.equal(opening.message, caseId === 'cpx_07' ? '오늘 아침에 피를 토해서 왔어요.' : interviewCase.scenario.chiefComplaint);
    assert.equal(JSON.parse(requests[3].input[1].content).pendingRapportRedirect, true, caseId);
  }
});
