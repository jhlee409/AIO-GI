import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const cliRequire = createRequire(require.resolve('firebase-tools/package.json'));

test('Firebase CLI archive tooling preserves glob matching and excluded files', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aio-cli-archive-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'nested'));
  await fs.mkdir(path.join(root, 'ignored'));
  await fs.writeFile(path.join(root, 'index.txt'), 'root content');
  await fs.writeFile(path.join(root, 'nested', '자료.txt'), '한글 내용');
  await fs.writeFile(path.join(root, 'ignored', 'private.txt'), 'excluded');
  await fs.writeFile(path.join(root, 'nested', 'image.png'), 'not selected');

  const archiver = cliRequire('archiver');
  const archiverRequire = createRequire(cliRequire.resolve('archiver-utils/package.json'));
  const glob = archiverRequire('glob');
  const options = { cwd: root, ignore: ['ignored/**'], nodir: true };
  const matches = glob.globSync('**/*.txt', options)
    .map(file => file.split(path.sep).join('/')).sort();
  assert.deepEqual(matches, ['index.txt', 'nested/자료.txt']);

  const archive = archiver('zip');
  const chunks = [];
  const finished = new Promise((resolve, reject) => {
    archive.on('data', chunk => chunks.push(chunk));
    archive.once('end', resolve);
    archive.once('error', reject);
  });
  archive.glob('**/*.txt', options);
  await archive.finalize();
  await finished;
  const zip = await JSZip.loadAsync(Buffer.concat(chunks));
  const files = Object.values(zip.files).filter(file => !file.dir).map(file => file.name).sort();
  assert.deepEqual(files, ['index.txt', 'nested/자료.txt']);
  assert.equal(await zip.file('nested/자료.txt').async('string'), '한글 내용');
});
