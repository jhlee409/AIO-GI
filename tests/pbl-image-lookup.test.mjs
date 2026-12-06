import assert from 'node:assert/strict';
import test from 'node:test';
import { findPblImage } from '../lib/pbl-image-lookup.ts';

function storage(...available) {
    const requests = [];
    const lookup = async name => {
        requests.push(name);
        return available.includes(name) ? name : undefined;
    };
    return { requests, lookup };
}

test('PBL images with a complete filename use one storage lookup', async () => {
    const { requests, lookup } = storage('EGD.PNG', 'EGD.PNG.jpg');
    assert.equal(await findPblImage('EGD.PNG', lookup), 'EGD.PNG');
    assert.deepEqual(requests, ['EGD.PNG']);
});

test('PBL image lookup keeps legacy extension priority and original-name fallback', async () => {
    const preferred = storage('Exam.jpeg', 'Exam.png', 'Exam');
    assert.equal(await findPblImage('Exam', preferred.lookup), 'Exam.jpeg');
    assert.deepEqual(preferred.requests, ['Exam.jpg', 'Exam.jpeg', 'Exam.png', 'Exam.bmp', 'Exam.gif', 'Exam.webp']);

    const bare = storage('Exam');
    assert.equal(await findPblImage('Exam', bare.lookup), 'Exam');
    assert.equal(bare.requests.at(-1), 'Exam');

    const nestedExtension = storage('Old.png.jpg');
    assert.equal(await findPblImage('Old.png', nestedExtension.lookup), 'Old.png.jpg');
    assert.deepEqual(nestedExtension.requests, ['Old.png', 'Old.png.jpg']);

    const missing = storage();
    assert.equal(await findPblImage('Missing.jpg', missing.lookup), undefined);
    assert.equal(missing.requests.filter(name => name === 'Missing.jpg').length, 1);
});

