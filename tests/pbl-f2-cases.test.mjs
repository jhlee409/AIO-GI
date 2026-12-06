import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isCorrectPblSelection, preparePblLesson, scorePblText, shuffledPblChoices } from '../components/pbl/pbl-case.ts';

const cases = JSON.parse(readFileSync(new URL('../data/pbl/f2-cases.json', import.meta.url), 'utf8'));

test('F2 PBL migrated cases have valid question keys, materials, and a final assignment', () => {
    assert.equal(Object.keys(cases).length, 13);
    for (const [number, lesson] of Object.entries(cases)) {
        assert.equal(lesson.id, 'PBL_F2_' + number);
        assert.equal(lesson.steps[0].type, 'introduction');
        assert.equal(lesson.steps.at(-1).type, 'assignment');
        assert(lesson.steps.some(step => step.type === 'summary' && step.summary.length));
        const images = lesson.steps.flatMap(step => step.images ?? []);
        assert(images.length);
        assert.equal(new Set(images.map(image => image.id)).size, images.length);
        for (const { question } of lesson.steps.filter(step => step.type === 'question')) {
            if (question.kind === 'text' || question.kind === 'poll') continue;
            assert.equal(question.kind === 'multiple', question.correct.length > 1);
            assert(question.correct.every(id => question.choices.some(choice => choice.id === id)));
        }
    }
});

test('F2 PBL preserves source multi-answer, accepted synonyms and open discussion', () => {
    const questions = number => cases[number].steps.filter(step => step.type === 'question').map(step => step.question);
    const expected = { '07': ['3','4','5'], '10': ['3','4','5','6'], '12': ['1','5'] };
    for (const [number, correct] of Object.entries(expected)) {
        const selection = questions(number).find(item => item.kind === 'multiple');
        assert.deepEqual(selection.correct, correct);
        assert.equal(isCorrectPblSelection([...correct].reverse(), selection.correct), true);
        assert.equal(isCorrectPblSelection(correct.slice(1), selection.correct), false);
    }
    const biomarkers = questions('01').find(question => question.kind === 'text');
    assert.deepEqual(scorePblText('HER2, PD-L1 22C3\n이비브이\nmicrosatellite instability\nCLDN18', biomarkers.answers), { missing: 0, unknown: 0 });
    assert.deepEqual(scorePblText('HER2\nEBV', biomarkers.answers), { missing: 3, unknown: 0 });
    assert.deepEqual(questions('06')[0].correct, ['4']);
    assert(questions('10').some(question => question.kind === 'poll'));
});

test('The legacy biomarker question shows five correct choices and one shuffled distractor', () => {
    const question = preparePblLesson(cases['01']).steps.find(step => step.title === '면역화학염색').question;
    assert.equal(question.kind, 'multiple');
    assert.equal(question.shuffleChoices, true);
    assert.equal(question.correct.length, 5);
    assert.deepEqual(question.choices.filter(choice => !question.correct.includes(choice.id)).map(choice => choice.label), ['HER3 (ERBB3)']);
    assert.equal(isCorrectPblSelection([...question.correct].reverse(), question.correct), true);
    assert.equal(isCorrectPblSelection([...question.correct, 'distractor'], question.correct), false);
    assert.equal(isCorrectPblSelection(question.correct.slice(1), question.correct), false);
    assert.equal(shuffledPblChoices(question.choices, () => 0).findIndex(choice => choice.id === 'distractor'), 4);
    assert.equal(shuffledPblChoices(question.choices, () => 0.999).findIndex(choice => choice.id === 'distractor'), 5);
});
