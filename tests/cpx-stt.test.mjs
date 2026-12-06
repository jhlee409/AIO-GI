import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../lib/cpx-stt.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
});
const moduleStub = { exports: {} };
const sandbox = {
  exports: moduleStub.exports,
  module: moduleStub,
  process: { env: {} },
};
vm.runInNewContext(compiled.outputText, sandbox);
const {
  buildCpxSttPrompt,
  collectCpxSttKeywords,
  getCpxSttModel,
  getSafeAudioFileName,
  isSupportedAudioMimeType,
  getCpxStructuredTranscriptionContext,
  normalizeCpxStructuredTranscript,
} = sandbox.module.exports;

assert.equal(normalizeCpxStructuredTranscript('cpx_07', '헬리코박터 재균 치료를 받지 않으셨나요?'), '헬리코박터 제균 치료를 받지 않으셨나요?');
assert.equal(normalizeCpxStructuredTranscript('cpx_07', '재균치료는 3개월 전에 받으셨어요?'), '제균치료는 3개월 전에 받으셨어요?');
assert.equal(normalizeCpxStructuredTranscript('cpx_07', '재균 검사를 받으셨어요? 내재균 치료 중인가요?'), '재균 검사를 받으셨어요? 내재균 치료 중인가요?');
assert.equal(normalizeCpxStructuredTranscript('cpx_07', '아침 8시에 제균 치료를 하지 않으셨나요?'), '아침 8시에 제균 치료를 하지 않으셨나요?');

assert.equal(getCpxSttModel({}), 'gpt-4o-mini-transcribe');
assert.equal(getCpxSttModel({ CPX_STT_MODEL: 'gpt-4o-mini-transcribe' }), 'gpt-4o-mini-transcribe');
assert.equal(getCpxSttModel({ CPX_STT_MODEL: 'whisper-1' }), 'whisper-1');

assert.equal(isSupportedAudioMimeType('audio/webm;codecs=opus'), true);
assert.equal(isSupportedAudioMimeType('audio/wav'), true);
assert.equal(isSupportedAudioMimeType('text/plain'), false);

assert.equal(getSafeAudioFileName('audio/webm;codecs=opus'), 'cpx-recording.webm');
assert.equal(getSafeAudioFileName('audio/mp4'), 'cpx-recording.mp4');

const prompt = buildCpxSttPrompt();
assert.match(prompt, /한국어/);
assert.match(prompt, /혈변/);
assert.match(prompt, /연하곤란/);

const scenario = {
  title: 'CPX_05_abdominal_pain',
  chiefComplaint: '배가 너무 아파 병원을 방문하게 되었습니다.',
  historyItems: [
    { keywords: ['오른쪽 윗배', '삼겹살', '통증'] },
    { keywords: ['삼겹살', '우측 어깨'] },
  ],
  negativeFindings: [
    { keywords: ['황달', '흑변'] },
  ],
};

assert.equal(
  JSON.stringify(collectCpxSttKeywords(scenario).slice(0, 7)),
  JSON.stringify(['CPX_05_abdominal_pain', '배가 너무 아파 병원을 방문하게 되었습니다.', '오른쪽 윗배', '삼겹살', '통증', '우측 어깨', '황달'])
);

const scenarioPrompt = buildCpxSttPrompt(scenario);
assert.match(scenarioPrompt, /현재 선택된 증례 관련 표현/);
assert.match(scenarioPrompt, /CPX_05_abdominal_pain/);
assert.match(scenarioPrompt, /오른쪽 윗배/);
assert.match(scenarioPrompt, /삼겹살/);

assert.equal(normalizeCpxStructuredTranscript('cpx_04', '재균 치료를 받지 않으셨나요?'), '재균 치료를 받지 않으셨나요?');
assert.equal(normalizeCpxStructuredTranscript('cpx_09', '재균 치료를 받지 않으셨나요?'), '제균 치료를 받지 않으셨나요?');
const expectedCaseTerms = ['연하곤란','황달','소화불량','혈변','우상복부 통증','변비','토혈','설사','분출성 구토','명치 통증'];
for (const [i, term] of expectedCaseTerms.entries()) {
  const caseId = 'cpx_' + String(i + 1).padStart(2, '0');
  const { keywords, prompt } = getCpxStructuredTranscriptionContext(caseId);
  assert.ok(keywords.includes(term), caseId);
  assert.ok(keywords.includes('사흘 전'), caseId);
  assert.match(prompt, /부정어/);
}
assert.ok(!getCpxStructuredTranscriptionContext('cpx_02').keywords.includes('제균 치료'));
assert.ok(getCpxStructuredTranscriptionContext('cpx_07').keywords.includes('헬리코박터 제균 치료'));
