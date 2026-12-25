import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import test from 'node:test';
import { egdStoragePath } from '../lib/egd-f1-pilot.ts';
import { displayEgdMonthCode, filterEgdCaseNames, parseEgdCaseId, getEgdCompletionPath } from '../lib/egd-completion.ts';
import { findEgdImage, listPublishedEgdCases, listPublishedEgdCatalogues, readCurrentEgdImageHashes } from '../lib/egd-completion-storage.ts';

function fixture() {
    const photos = new Map();
    const documents = new Set();
    const reads = [];
    function add(level, name, extensions = ['png'], roles = [1, 2]) {
        for (const ext of extensions) {
            const key = egdStoragePath(level, 'images', name + '.' + ext) ?? 'EGD_Dx_training/04월/' + level + '/images/' + name + '.' + ext;
            photos.set(key, { name: key, metadata: { generation: '10' } });
        }
        for (const role of roles) documents.add(egdStoragePath(level, 'instructions', name + '_' + role + '.docx') ?? 'EGD_Dx_training/04월/' + level + '/instructions/' + name + '_' + role + '.docx');
    }
    const bucket = {
        name: 'catalogue-fixture',
        async getFiles({ prefix }) {
            reads.push(prefix);
            const files = [...photos.values(), ...[...documents].map(name => ({ name }))];
            return [files.filter(file => file.name.startsWith(prefix))];
        },
        file(name, options) {
            return { name,
                exists: async () => [photos.has(name)],
                createReadStream() {
                    assert.equal(options.generation, '10');
                    return Readable.from([Buffer.from(name)]);
                },
            };
        },
    };
    return { add, bucket, reads };
}

test('F1 and F2 show complete published sets once, in natural month and case order', async () => {
    const { bucket, add, reads } = fixture();
    add('F1', '10월_duo_2', ['png', 'jpg']);
    add('F1', '4월_duo_11');
    add('F1', '4월_duo_2');
    add('F1', '4월_eso_3', ['png'], [1]);
    add('F1', '9월_sto_3', ['pdf']);
    add('F1', 'discarded/8월_eso_2');
    add('F1', '4월_sto_20');
    add('F1', '04월_sto_20', ['jpg']);
    add('F2', '14월_sto_01');
    add('F2', '4월_duo_01', ['jpg']);
    const f1 = await listPublishedEgdCases(bucket, 'F1');
    const f2 = await listPublishedEgdCases(bucket, 'F2');
    assert.deepEqual(f1.map(entry => entry.stem), ['4월_duo_2', '4월_duo_11', '10월_duo_2']);
    assert.deepEqual(f2.map(entry => entry.stem), ['4월_duo_01', '14월_sto_01']);
    assert.equal(f1.at(-1).file.name.endsWith('.png'), true);
    assert.equal((await findEgdImage(bucket, 'F1', '10월_duo_2')).name, f1.at(-1).file.name);
    assert.equal((await findEgdImage(bucket, 'F2', '4월_duo_01')).name.endsWith('.jpg'), true);
    assert.equal((await findEgdImage(bucket, 'F2', '04월_duo_01')).name.endsWith('/4월_duo_01.jpg'), true);
    assert.equal(reads.length, 2);
    assert.ok(reads.every(prefix => prefix === 'EGD_Dx_training/'));

    const grouped = await listPublishedEgdCatalogues(bucket, ['F2', 'F1', 'F2']);
    assert.equal(reads.length, 3);
    assert.deepEqual(grouped.map(group => group.level), ['F2', 'F1']);
    assert.deepEqual(grouped[0].cases, f2);
    assert.deepEqual(grouped[1].cases, f1);
    assert.deepEqual(await listPublishedEgdCatalogues(bucket, []), []);
    assert.equal(reads.length, 3);

    const hashes = await readCurrentEgdImageHashes(bucket, new Set(['F1_10월_duo_2','F1_4월_eso_3','F1_4월_sto_20','F2_14월_sto_01']));
    assert.equal(hashes.size, 2);
    assert.equal(hashes.get('F1_10월_duo_2'), createHash('sha256').update(f1.at(-1).file.name).digest('hex'));
    assert.ok(hashes.has('F2_14월_sto_01'));
    assert.equal(reads.length, 4);
    assert.equal((await readCurrentEgdImageHashes(bucket, new Set())).size, 0);
    assert.equal(reads.length, 4);
});

test('published case code search requires all terms and keeps the catalogue navigation order', () => {
    const cases = ['4월_duo_02', '4월_eso_03', '10월_duo_02', '14월_sto_01'];
    assert.equal(filterEgdCaseNames(cases, '  '), cases);
    assert.deepEqual(filterEgdCaseNames(cases, ' 02  DUO '), ['4월_duo_02', '10월_duo_02']);
    assert.deepEqual(filterEgdCaseNames(cases, 'eso 14월'), []);
    assert.deepEqual(filterEgdCaseNames(cases, '04월'), ['4월_duo_02', '4월_eso_03']);
    assert.equal(displayEgdMonthCode('4월_duo_02'), '04월_duo_02');
    assert.equal(displayEgdMonthCode('F1_4월'), 'F1_04월');
    assert.equal(displayEgdMonthCode('14월_sto_01'), '14월_sto_01');
    assert.equal(getEgdCompletionPath('u', parseEgdCaseId('F1', '04월_duo_02')),
        getEgdCompletionPath('u', parseEgdCaseId('F1', '4월_duo_02')));
});

test('monthly storage paths preserve original case names and reject invalid months and nested names', () => {
    assert.equal(egdStoragePath('F1', 'images', '4월_duo_01.png'), 'EGD_Dx_training/04월/F1/images/4월_duo_01.png');
    assert.equal(egdStoragePath('F1', 'images', '04월_duo_01.png'), 'EGD_Dx_training/04월/F1/images/04월_duo_01.png');
    assert.equal(egdStoragePath('F2', 'instructions', '14월_sto_02_2.docx'), 'EGD_Dx_training/14월/F2/instructions/14월_sto_02_2.docx');
    assert.equal(egdStoragePath('F2', 'images', '3월_duo_01.png'), null);
    assert.equal(egdStoragePath('F2', 'images', '4월_duo_01/other.png'), null);
});

test('legacy lookup resolves the actual renamed PNG without changing the completion key',async()=>{
    const {bucket,add}=fixture(); add('F1','04월_duo_01');
    assert.equal((await findEgdImage(bucket,'F1','4월_duo_01')).name,'EGD_Dx_training/04월/F1/images/04월_duo_01.png');
});
