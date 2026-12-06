import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { getPblF2Case } from '@/components/pbl/pbl-f2-cases';
import { parsePblF2Workbook } from '@/lib/pbl-f2-sheet';
import { isPblWorkbook, pblSourceNumber } from '@/lib/pbl-f2-source';

const imageLimit = 12 * 1024 * 1024;
const caseLimit = 24 * 1024 * 1024;
const pngHeader = [137,80,78,71,13,10,26,10];

function ensureImage(name: string, bytes: Uint8Array) {
    if (bytes.byteLength > imageLimit || !pngHeader.every((value,index) => bytes[index] === value)) {
        throw new Error(name + '은 12 MB 이하의 PNG 파일이어야 합니다.');
    }
}

export async function importPblWorkbook(number: string, workbook: Uint8Array, read: (name: string) => Promise<Uint8Array>) {
    const lesson = parsePblF2Workbook(workbook, 'PBL_F2_' + number);
    const descriptions = new Map(getPblF2Case(number)?.steps.flatMap(step => step.images ?? [])
        .map(image => [image.localFile, image]));
    let total = workbook.byteLength;
    const images = new Map<string, Uint8Array>();
    for (const image of lesson.steps.flatMap(step => step.images ?? [])) {
        const bytes = await read(image.fileName);
        ensureImage(image.fileName, bytes);
        total += bytes.byteLength;
        if (total > caseLimit) throw new Error('증례 자료 한 건은 24 MB 이하여야 합니다.');
        images.set(image.id, bytes);
        const original = descriptions.get(image.localFile);
        if (original) {
            image.title = original.title;
            if (original.tabLabel) image.tabLabel = original.tabLabel;
        }
    }
    return { lesson, images };
}

async function within(root: string, candidate: string) {
    const full = await realpath(candidate);
    const path = relative(root, full);
    if (!path || path === '..' || path.startsWith('..' + sep) || isAbsolute(path)) throw new Error('원자료 폴더 내부 파일만 사용할 수 있습니다.');
    return full;
}

export async function localPblSourceFolders(root: string) {
    const entries = await readdir(root, { withFileTypes: true });
    return entries.flatMap(entry => {
        const number = entry.isDirectory() ? pblSourceNumber(entry.name) : undefined;
        return number ? [{ number, folder: entry.name }] : [];
    });
}

export async function importLocalPblCase(number: string, root: string) {
    const source = await realpath(root);
    const matches = (await localPblSourceFolders(source)).filter(entry => entry.number === number);
    if (matches.length !== 1) throw new Error(number + '번 증례의 원자료 폴더가 한 개 있어야 합니다.');
    const folder = await within(source, join(source, matches[0].folder));
    const names = (await readdir(folder, { withFileTypes: true })).filter(file =>
        file.isFile() && isPblWorkbook(file.name, number));
    if (names.length !== 1) throw new Error(number + '번 증례 폴더에는 문제지 XLSX가 한 개 있어야 합니다.');
    const workbook = await within(folder, join(folder, names[0].name));
    if ((await stat(workbook)).size > 2_000_000) throw new Error('문제지는 2 MB 이하여야 합니다.');
    return importPblWorkbook(number, await readFile(workbook), async name => {
        try {
            const image = await within(folder, join(folder, name));
            if ((await stat(image)).size > imageLimit) throw new Error('Image too large');
            return await readFile(image);
        } catch {
            throw new Error('같은 증례 폴더에서 PNG를 읽을 수 없습니다. ' + name);
        }
    });
}

export async function importUploadedPblCase(number: string, form: FormData) {
    const workbook = form.get('workbook');
    if (!workbook || typeof workbook === 'string' || workbook.size > 2_000_000 ||
        !isPblWorkbook(workbook.name, number)) {
        throw new Error('선택한 증례 번호의 XLSX 문제지를 확인해 주세요.');
    }
    const files = new Map<string, File>();
    for (const item of form.getAll('image')) {
        if (typeof item === 'string' || files.has(item.name) || item.size > imageLimit) throw new Error('중복되거나 너무 큰 이미지가 있습니다.');
        files.set(item.name, item);
    }
    const imported = await importPblWorkbook(number, new Uint8Array(await workbook.arrayBuffer()), async name => {
        const file = files.get(name);
        if (!file) throw new Error('문제지에서 지정한 이미지가 빠졌습니다. ' + name);
        files.delete(name);
        return new Uint8Array(await file.arrayBuffer());
    });
    if (files.size) throw new Error('문제지에서 지정한 이미지 파일만 올릴 수 있습니다.');
    return imported;
}
