import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');

function load(name, globals = {}, cache = new Map()) {
  const filename = path.join(root, name);
  if (cache.has(filename)) return cache.get(filename);
  if (name.endsWith('.json')) return JSON.parse(fs.readFileSync(filename, 'utf8'));
  const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  cache.set(filename, exports);
  vm.runInNewContext(compiled.outputText, {
    exports, process, AbortSignal, console, Buffer, URL, setTimeout, clearTimeout, ...globals,
    require(id) {
      if (id === 'ws') return {};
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
          output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(output) }] }],
        }),
      };
    },
  });
  return { server, requests };
}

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

test('Practice feedback uses narrowed replies and discards evidence from a deferred compound turn', async () => {
  const compound = '언제부터 걸렸고 점점 심해졌나요?';
  const onset = '처음 음식이 걸리기 시작한 건 언제예요?';
  const progression = '예전보다 지금 더 힘드세요?';
  const { server, requests } = loadWithPatientResponses({
    items: [
      { id: 'onset', status: 'checked', evidence: { turn: 2, quote: onset } },
      { id: 'progression', status: 'checked', evidence: { turn: 1, quote: compound } },
    ],
  }, {
    items: [
      { id: 'onset', status: 'checked', evidence: { turn: 2, quote: onset } },
      { id: 'progression', status: 'checked', evidence: { turn: 3, quote: progression } },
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
  assert.deepEqual([...partial.evidence], [onset]);
  const sent = JSON.parse(requests[0].input);
  assert.deepEqual(sent.learnerTurns.map(({ needsClarification }) => needsClarification), [true, false]);
  assert.equal(sent.requiredChecks.length, 17);
  const covered = (await server.getCpxInterviewFeedback('test-key', server.getCpxInterviewCase('cpx_01'), [
    ...messages, { role: 'user', content: progression }, { role: 'assistant', content: '네, 점점 심해졌어요.' },
  ]))[0];
  assert.equal(covered.status, 'covered');
  assert.deepEqual([...covered.evidence], [onset, progression]);
  assert.equal(covered.missingQuestions.length, 0);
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
      const expected = ['혹시 이게 심각한 병인가요?', interviewCase.scenario.closingQuestions[1], '알겠습니다. 감사합니다. 선생님.'];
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
      assert.equal(reply.message, '혹시 이게 심각한 병인가요?', caseId + ' ' + content);
      assert.equal(reply.closing.question, 1, caseId);
      assert.equal(reply.isEnded, false, caseId);
    }
    const messages = [...history];
    const closingReplies = ['네 알겠습니다', '검사로 원인을 확인해 보겠습니다.', '감사합니다.'];
    for (const [step, content] of closingReplies.entries()) {
      messages.push({ role: 'user', content });
      const reply = await server.getCpxInterviewTurn('test-key', interviewCase, messages);
      assert.equal(reply.message, interviewCase.closingQuestions[step] ?? '알겠습니다. 감사합니다. 선생님.', caseId);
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
  const { pcmToCpxWav, matchesCpxAudioTranscript } = load('lib/cpx-dysphagia-voice.ts');
  assert.equal(matchesCpxAudioTranscript('3개월 사이 4kg이 줄었습니다.', '세 달 사이 네 킬로그램이 줄었습니다'), true);
  assert.equal(matchesCpxAudioTranscript('사래는 없었습니다.', '사래는 있었습니다.'), false);
  const wave = pcmToCpxWav(Buffer.alloc(2400));
  assert.equal(wave.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wave.readUInt32LE(24), 24000);
  assert.equal(wave.readUInt32LE(40), 2400);
});
