import assert from 'node:assert/strict';
import test from 'node:test';
import { isCorrectPblSelection } from '../components/pbl/pbl-case.ts';
import { strettaCase } from '../components/pbl/pbl-f202-case.ts';

test('Stretta requires both source exam codes in any order, with no extra selection', () => {
    const [{ question }] = strettaCase.steps.filter(step => step.type === 'question');
    assert.equal(question.kind, 'multiple');
    assert.equal(isCorrectPblSelection(['GF0009', 'GF0008'], question.correct), true);
    for (const attempt of [[], ['GF0008'], ['GF0009', 'GF0006'], ['GF0008', 'GF0008'], ['GF0008', 'GF0009', 'GF0004']]) {
        assert.equal(isCorrectPblSelection(attempt, question.correct), false);
    }
});

test('Stretta opens diagnostic materials after the exam choice and ends at the assignment', () => {
    const [introduction, choice, interpretation, treatment, summary, assignment] = strettaCase.steps;
    assert.equal(strettaCase.id, 'PBL_F2_02');
    assert.equal(introduction.images, undefined);
    assert.deepEqual(choice.images.map(image => image.id), ['menu']);
    assert.deepEqual(interpretation.images.map(image => image.id), ['egd', 'manometry', 'ph']);
    assert.deepEqual(interpretation.question.correct, ['non-acid']);
    assert.deepEqual(treatment.question.correct, ['expected']);
    assert.equal(summary.type, 'summary');
    assert.equal('prompt' in summary, false);
    assert.equal(summary.summary.length, 3);
    assert.match(summary.summary[0], /6개월 이상 PPI/);
    assert.match(summary.summary[1], /25hr pH monitoring \(impedence\)/);
    assert.match(summary.summary[2], /약 390만원/);
    assert.equal(assignment.type, 'assignment');
    assert.deepEqual(assignment.images.map(image => image.id), ['assignment']);
    assert.equal(assignment.fileName, 'PBS_amc_F2_02_이름.docx');
});
