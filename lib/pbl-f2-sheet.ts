import { read, utils } from 'xlsx';
import { pblListDistractor, pblListQuestion, type PblCase, type PblQuestion, type PblStep } from '../components/pbl/pbl-case.ts';

const fields = ['단계·유형', '학습자에게 보여줄 내용', '공개 자료 파일명', '정답·해설', '힌트·다음 단계'];
const clean = (value: unknown) => typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
const safeImage = /^[^/\\\x00-\x1f]+\.png$/i;
const optionPattern = /^(\d+)\.\s+(.+)$/;
const sectionPattern = /^\d+\.\s+(.+)\n(증례 소개|단일 선택|복수 선택|직접 입력|의견 선택|자료 해설|정리문|제출 안내)$/;

function splitQuestion(text: string, row: number) {
    const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
    const optionCount = Number(optionPattern.exec(lines.at(-1) ?? '')?.[1]);
    const start = lines.length - optionCount;
    if (!Number.isInteger(optionCount) || optionCount < 2 || start < 1) {
        throw new Error(row + '행에 질문과 번호가 붙은 보기를 적어 주세요.');
    }
    const choices = lines.slice(start).map((line, index) => {
        const [, id, label] = optionPattern.exec(line) ?? [];
        if (id !== String(index + 1) || !label) throw new Error(row + '행의 보기 번호를 1부터 순서대로 적어 주세요.');
        return { id, label };
    });
    if (new Set(choices.map(choice => choice.label)).size !== choices.length) throw new Error(row + '행에 같은 보기가 있습니다.');
    return { prompt: lines.slice(0, start).join('\n\n'), choices };
}

function feedbackParts(text: string) {
    const [keys, feedback = ''] = text.split(/\n\s*해설\s*[:：]?\s*(?:\n|(?=\S))/u, 2);
    return {
        expected: keys.replace(/^정답\s*[:：]?\s*/u, '').trim(),
        feedback: feedback.split('\n').map(clean).filter(Boolean),
    };
}

function navigation(text: string) {
    const after = text.match(/(?:^|\n)다음(?: 단계)?\s*[:：]?\s*([^\n]+)/u)?.[1]?.trim();
    const hint = text.match(/(?:^|\n)힌트\s*[:：]?\s*([\s\S]+?)(?=\n\s*\n|\n정답|\n다음|\n오답 보기|$)/u)?.[1]?.trim();
    const distractors = [...text.matchAll(/(?:^|\n)오답 보기[ \t]*[:：][ \t]*([^\n]*)/gu)].map(match => match[1].trim());
    return { action: after || undefined, hint: hint || undefined, distractors };
}

function buildQuestion(id: string, type: string, content: string, answers: string, next: ReturnType<typeof navigation>, row: number): PblQuestion {
    const { expected, feedback } = feedbackParts(answers);
    const meaning = { hint: next.hint, feedback };
    if (type === '직접 입력') {
        const groups = expected.split('\n').map(line => line.split(/\s+\/\s+/).map(clean).filter(Boolean)).filter(group => group.length);
        if (!groups.length) throw new Error(row + '행에 인정할 답을 적어 주세요.');
        const question = { kind: 'text' as const, prompt: content, answers: groups, ...meaning };
        if (groups.length === 1) return question;
        const distractor = next.distractors[0] ?? pblListDistractor(id, question);
        if (!distractor || next.distractors.length > 1 || distractor.length > 150) {
            throw new Error(row + '행의 힌트·다음 단계 열에 「오답 보기: 항목」 한 줄을 적어 주세요.');
        }
        return pblListQuestion(question, distractor);
    }
    const { prompt, choices } = splitQuestion(content, row);
    if (type === '의견 선택') {
        return { kind: 'poll', prompt, choices, correct: [], ...meaning };
    }
    const correct = (expected.split('\n').map(clean).filter(Boolean)).flatMap(answer => {
        const match = (value: string) => choices.find(choice => choice.label === value || choice.id === value);
        const exact = match(answer);
        return exact ? [exact.id] : answer.split(',').map(part => {
            const result = match(part.trim());
            if (!result) throw new Error(row + '행의 정답을 보기 번호나 보기 문장으로 적어 주세요.');
            return result.id;
        });
    });
    const multiple = type === '복수 선택';
    if (new Set(correct).size !== correct.length || (multiple ? correct.length < 2 : correct.length !== 1)) {
        throw new Error(row + '행의 정답 수와 문제 유형을 확인해 주세요.');
    }
    return { kind: multiple ? 'multiple' : 'single', prompt, choices, correct, ...meaning };
}

export function parsePblF2Workbook(bytes: ArrayBuffer | Uint8Array, id: string): PblCase {
    if (bytes.byteLength > 2_000_000) throw new Error('문제지는 2 MB 이하의 XLSX 파일을 사용해 주세요.');
    const workbook = read(bytes, { type: 'array', sheets: 'Sheet1', sheetRows: 180, cellFormula: false, cellHTML: false });
    const sheet = workbook.Sheets.Sheet1;
    if (!sheet) throw new Error('엑셀의 Sheet1을 찾을 수 없습니다.');
    const table = utils.sheet_to_json<unknown[]>(sheet, { header: 1, range: 0, blankrows: true, defval: '', raw: false });
    if (clean(table[4]?.[2]) !== id || !fields.every((field, index) => clean(table[8]?.[index + 1]) === field)) {
        throw new Error(id + '의 증례 ID와 Stretta 양식의 제목 행을 확인해 주세요.');
    }
    const title = clean(table[5]?.[2]);
    if (!title || title.length > 150) throw new Error('증례 제목을 150자 이내로 적어 주세요.');

    const blocks: { row: number; title: string; type: string; cells: string[] }[] = [];
    for (const [index, line] of table.slice(9).entries()) {
        const [, heading, ...rest] = Array.from({ length: 6 }, (_, i) => clean(line[i]));
        if (!heading && rest.every(value => !value)) continue;
        if (!heading) {
            const previous = blocks.at(-1);
            if (!previous) throw new Error('단계 이름이 없는 내용이 있습니다.');
            previous.cells = previous.cells.map((value, i) => [value, rest[i]].filter(Boolean).join('\n'));
            continue;
        }
        const match = sectionPattern.exec(heading);
        if (!match) throw new Error(index + 10 + '행의 단계 이름과 유형을 확인해 주세요.');
        blocks.push({ row: index + 10, title: match[1], type: match[2], cells: rest });
    }

    const assets = new Map<string, string>();
    const steps = blocks.map(({ row, title: heading, type, cells }): PblStep => {
        const [content, files, answers, next] = cells;
        if (!content || content.length > 16000 || answers.length > 16000) throw new Error(row + '행의 내용을 확인해 주세요.');
        const commands = navigation(next);
        const { action } = commands;
        const images = files.split('\n').map(clean).filter(Boolean).map(localFile => {
            if (!safeImage.test(localFile) || localFile.includes('..')) throw new Error(row + '행에는 같은 증례 폴더의 PNG 파일명만 적어 주세요.');
            const reused = assets.get(localFile);
            if (reused) throw new Error(localFile + '의 첫 공개 단계만 적어 주세요.');
            const imageId = 'image-' + (assets.size + 1);
            assets.set(localFile, imageId);
            return {
                id: imageId,
                title: localFile.replace(/^\d+\.\s*/, '').replace(/(?:\s+image)?\.png$/i, ''),
                fileName: localFile,
                localFile,
            };
        });
        const base = { title: heading, images, ...(action ? { action } : {}) };
        if (type === '증례 소개') {
            const [prompt, ...facts] = content.split('\n').filter(Boolean);
            return { ...base, type: 'introduction', prompt, facts };
        }
        if (type === '자료 해설' || type === '정리문') {
            return { ...base, type: type === '정리문' ? 'summary' : 'reading', summary: content.split(/\n+/).filter(Boolean) };
        }
        if (type === '제출 안내') {
            const fileName = content.match(/[^\s,()]+\.docx?/i)?.[0] ?? '';
            return { ...base, type: 'assignment', items: content.split(/\n\n+/).filter(Boolean), fileName, instructionsIncluded: true };
        }
        return { ...base, type: 'question', question: buildQuestion(id, type, content, answers, commands, row) };
    });
    if (steps.length < 2 || steps.length > 30 || steps[0].type !== 'introduction' ||
        steps.at(-1)?.type !== 'assignment' || steps.slice(0, -1).some(step => step.type === 'assignment') ||
        new Set(steps.map(step => step.title)).size !== steps.length) {
        throw new Error('첫 단계는 증례 소개, 마지막 단계는 과제로 두고 단계 이름을 구분해 주세요.');
    }
    if (assets.size > 30 || JSON.stringify(steps).length > 150000) throw new Error('단계와 자료 수가 너무 많습니다.');
    // Optional cells must be omitted before persistence in Firestore.
    return JSON.parse(JSON.stringify({ id, title, steps })) as PblCase;
}
