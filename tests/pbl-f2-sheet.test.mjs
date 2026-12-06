import assert from 'node:assert/strict';
import test from 'node:test';
import { utils, write } from 'xlsx';
import { parsePblF2Workbook } from '../lib/pbl-f2-sheet.ts';

function workbook(change) {
    const model = Array.from({ length: 9 }, () => []);
    model[4] = ['', '증례 ID', 'PBL_F2_01'];
    model[5] = ['', '증례 제목', '갱신할 증례'];
    model[8] = ['', '단계·유형', '학습자에게 보여줄 내용', '공개 자료 파일명', '정답·해설', '힌트·다음 단계'];
    model.push(
        ['', '1. 환자 파악\n증례 소개', '환자 정보', '01. 내시경.png', '', '다음 단계\n검사 선택하기'],
        ['', '2. 검사 선택\n복수 선택', '검사를 고르세요\n1. 첫 검사\n2. 둘째 검사\n3. 셋째 검사', '', '정답: 첫 검사, 셋째 검사\n\n해설: 원문 해설'],
        ['', '', '', '', '계속되는 해설'],
        ['', '3. 과제\n제출 안내', 'PBL_amc_F2_01_이름.docx를 제출하세요.'],
    );
    change?.(model);
    const file = utils.book_new();
    utils.book_append_sheet(file, utils.aoa_to_sheet(model), 'Sheet1');
    utils.book_append_sheet(file, utils.aoa_to_sheet([['갱신 대상 밖의 지식']]), '핵심지식');
    return write(file, { bookType: 'xlsx', type: 'array' });
}

test('Stretta workbook import preserves continuation, questions, titles, and publication images', () => {
    const result = parsePblF2Workbook(workbook(), 'PBL_F2_01');
    assert.equal(result.title, '갱신할 증례');
    assert.equal(result.steps[0].images[0].fileName, '01. 내시경.png');
    assert.equal(result.steps[0].action, '검사 선택하기');
    assert.deepEqual(result.steps[1].question.correct, ['1', '3']);
    assert.deepEqual(result.steps[1].question.feedback, ['원문 해설', '계속되는 해설']);
    assert.equal(result.steps[2].fileName, 'PBL_amc_F2_01_이름.docx');
    assert(!JSON.stringify(result).includes('갱신 대상 밖의 지식'));
});

test('Stretta workbook import rejects foreign IDs, external paths, and invalid answer keys', () => {
    assert.throws(() => parsePblF2Workbook(workbook(), 'PBL_F2_02'), /증례 ID/);
    assert.throws(() => parsePblF2Workbook(workbook(rows => rows[9][3] = '../사진.png'), 'PBL_F2_01'), /PNG 파일명/);
    assert.throws(() => parsePblF2Workbook(workbook(rows => rows[10][4] = '정답: 9'), 'PBL_F2_01'), /보기 번호/);
});

test('New list questions import one authored wrong option and keep single text questions', () => {
    const make = (answers, extra) => workbook(rows => {
        rows[4][2] = 'PBL_F2_15';
        rows[10] = ['', '2. 검사 선택\n직접 입력', '무엇을 확인하나요?', '', answers, extra];
        rows[11] = [];
    });
    const parse = (answers, extra) => parsePblF2Workbook(make(answers, extra), 'PBL_F2_15').steps[1].question;
    const answers = '정답: 첫 검사 / 1번 검사\n셋째 검사';
    const question = parse(answers, '힌트: 원문 근거\n오답 보기: 둘째 검사\n다음: 정리');
    assert.equal(question.kind, 'multiple');
    assert.equal(question.hint, '원문 근거');
    assert.deepEqual(question.choices.map(choice => choice.label), ['첫 검사', '셋째 검사', '둘째 검사']);
    assert.deepEqual(question.correct, ['answer-1', 'answer-2']);
    assert.throws(() => parse(answers, ''), /오답 보기/);
    assert.throws(() => parse(answers, '오답 보기: 1번 검사'), /동의어/);
    assert.throws(() => parse(answers, '오답 보기: 둘째 검사\n오답 보기: 넷째 검사'), /한 줄/);
    assert.equal(parse('정답: 첫 검사', '').kind, 'text');
});
