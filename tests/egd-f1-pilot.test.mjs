import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

function loadTypeScript(relative, imports = {}) {
  const source = fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports,
    require(name) {
      assert.ok(Object.hasOwn(imports, name), 'Unexpected dependency: ' + name);
      return imports[name];
    },
    console: { error() {}, warn() {}, log() {} },
  });
  return exports;
}

const rules = loadTypeScript('../lib/egd-f1-pilot.ts', {'./egd-completion.ts': loadTypeScript('../lib/egd-completion.ts')});
const boundary = [{ x: 0.98, y: 0.96 }, { x: 0.9, y: 0.96 }, { x: 0.98, y: 0.89 }];
const boundaryMark = { id: 'boundary-1', kind: 'boundary', strokeWidth: 2.5, points: boundary };
const geometry = { shapes: [boundaryMark] };
const legacyCrop = { x: 0.83, y: 0.83, width: 0.17, height: 0.17 };
const image = { imageName: '4월_synthetic-f1', imageRevision: '123:4월_synthetic-f1.jpg', editVersion: 0 };
const otherImage = { imageName: '4월_other', imageRevision: '123:4월_other.jpg' };
const legacyKey = 'advanced-f1-pilot';
const caseKey = imageName => 'advanced-f1-case:' + imageName;

class NextResponse {
  static json(body, options) {
    return new NextResponse(body, options?.status ?? 200);
  }

  constructor(body, status) {
    this.body = body;
    this.status = status;
  }
}

test('F1 boundary and box coordinates remain valid near an image edge', () => {
  assert.ok(rules.validBoundary(boundary));
  assert.ok(rules.validRegion(legacyCrop));
  assert.equal(rules.validBoundary([{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }]), false);
  assert.equal(rules.validRegion({ x: 0.95, y: 0, width: 0.1, height: 0.2 }), false);
  assert.equal(rules.f1ImageFileName('../4월_synthetic-f1', '123:../4월_synthetic-f1.jpg'), null);
  assert.equal(rules.f1ImageFileName('4월_synthetic-f1', '123:04월_synthetic-f1.jpg'), '04월_synthetic-f1.jpg');
  assert.equal(rules.f1ImageFileName('4월_synthetic-f1', '123:05월_synthetic-f1.jpg'), null);
});

test('the 600-pixel magnifier samples the same point at exactly twice the displayed scale', () => {
  assert.equal(rules.LENS_DIAMETER, 600);
  assert.equal(rules.LENS_MAGNIFICATION, 2);
  for (const scale of [0.5, 0.8, 1.25]) {
    const [left, top, width, height] = rules.lensViewBox(430, 310, scale).split(' ').map(Number);
    assert.equal(left + width / 2, 430);
    assert.equal(top + height / 2, 310);
    assert.equal(width, height);
    assert.ok(Math.abs(600 / width - 2 * scale) < 1e-10);
  }
});

function preparePilot(initial) {
  const records = new Map(initial ? [[legacyKey, initial]] : []);
  const objects = new Map();
  const current = new Map();
  let writes = 0;
  let readFailure;
  let beforeTransaction;
  function seed(imageName, generation = '123', contents = imageName) {
    const name = rules.egdStoragePath('F1', 'images', imageName + '.jpg');
    objects.set(name + ':' + generation, Buffer.from(contents));
    current.set(name, generation);
    return { imageName, imageRevision: generation + ':' + imageName + '.jpg' };
  }
  seed(image.imageName);
  seed(otherImage.imageName);
  function snapshot(id) {
    return { id, exists: records.has(id), ref: reference(id), data: () => records.get(id) };
  }
  function reference(id) {
    return { id, get: async () => snapshot(id) };
  }
  const db = {
    collection(name) {
      assert.equal(name, 'egdDxAnnotations');
      return {
        doc: reference,
        get: async () => ({ docs: [...records.keys()].map(snapshot) }),
      };
    },
    async runTransaction(callback) {
      if (beforeTransaction) { const action = beforeTransaction; beforeTransaction = null; action(); }
      let written = false;
      return callback({
        get: ref => { assert.equal(written, false, 'all transaction reads precede writes'); return ref.get(); },
        create(ref, value) {
          assert.equal(records.has(ref.id), false);
          written = true;
          records.set(ref.id, value);
          writes++;
        },
        set(ref, value) {
          assert.equal(ref.id, 'advanced-f1-image:sha256:' + value.imageHash);
          written = true;
          records.set(ref.id, value);
          writes++;
        },
      });
    },
  };
  const bucket = {
    name: 'fixture-bucket',
    file(name, options) {
      assert.ok(/^EGD_Dx_training\/\d{2}월\/F1\/images\//.test(name));
      return {
        getMetadata: async () => {
          if (!current.has(name)) throw Object.assign(new Error('missing'), { code: 404 });
          return [{ generation: current.get(name) }];
        },
        createReadStream() {
          assert.ok(options?.generation, 'hash downloads must pin the original generation');
          return Readable.from((async function* () {
            if (readFailure) { const cause = readFailure; readFailure = null; throw cause; }
            const body = objects.get(name + ':' + options.generation);
            if (!body) throw Object.assign(new Error('missing'), { code: 404 });
            yield body;
          })());
        },
      };
    },
  };
  const store = loadTypeScript('../lib/egd-annotation-store.ts', {
    'node:crypto': { createHash }, './egd-f1-pilot.ts': rules,
  });
  const api = loadTypeScript('../app/api/egd-dx-f1-pilot/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': {
      withTrainingCycleWrite: action => action(), requireUser: async request => request.role ? { email: 'fixture@example.test' } : new NextResponse({}, 401),
      requireAdmin: async request => ['admin', 'superadmin'].includes(request.role) ? { email: 'fixture@example.test' } : new NextResponse({}, 403),
    },
    '@/lib/firebase-admin': {
      getAdminDb: () => db,
      getAdminStorage: () => ({ bucket: () => bucket }),
    },
    '@/lib/egd-f1-pilot': rules,
    '@/lib/egd-annotation-store': store,
    '@/lib/egd-completion-storage': { findEgdImage: async () => ({}) },
    '@/lib/egd-review-server': { checkEgdFile: async () => ({ mode: 'review' }) },
  });

  return {
    get(options = {}, role = 'student') {
      return api.GET({ role, nextUrl: { searchParams: new URLSearchParams({ ...image, ...options }) } });
    },
    put(options = {}, role = 'admin') {
      return api.PUT({ role, json: async () => ({ ...image, ...geometry, ...options }) });
    },
    writes: () => writes,
    stored: (imageName = image.imageName, generation = current.get(rules.egdStoragePath('F1', 'images', imageName + '.jpg'))) => {
      const body = objects.get(rules.egdStoragePath('F1', 'images', imageName + '.jpg') + ':' + generation);
      return body && records.get(store.imageAnnotationDocument(createHash('sha256').update(body).digest('hex')));
    },
    legacy: () => records.get(legacyKey),
    records,
    seed,
    remove(imageName, generation = '123') {
      const name = rules.egdStoragePath('F1', 'images', imageName + '.jpg');
      objects.delete(name + ':' + generation);
      if (current.get(name) === generation) current.delete(name);
    },
    failRead(cause) { readFailure = cause; },
    beforeTransaction(action) { beforeTransaction = action; },
    migrate: (apply = false) => store.migrateF1Annotations(db, bucket, apply),
  };
}

test('only administrators can edit F1 annotations; students and ordinary instructors cannot', async () => {
  const pilot = preparePilot();
  assert.equal((await pilot.get()).body.annotation, null);
  assert.equal((await pilot.get({ edit: '1' })).status, 403);
  assert.equal((await pilot.put({}, 'student')).status, 403);
  assert.equal((await pilot.get({ edit: '1' }, 'instructor')).status, 403);
  assert.equal((await pilot.put({}, 'instructor')).status, 403);
  assert.equal(pilot.writes(), 0);
  assert.equal((await pilot.get({ edit: '1' }, 'admin')).body.editVersion, 0);
});

test('F1 cases have independent annotations and edit versions', async () => {
  const pilot = preparePilot();
  const save = await pilot.put();
  assert.equal(save.status, 200);
  assert.equal(save.body.editVersion, 1);
  const read = await pilot.get();
  assert.equal(read.body.annotation.shapes[0].points.length, boundary.length);
  assert.equal(Object.hasOwn(read.body.annotation, 'zoom'), false);
  assert.equal((await pilot.get({ imageRevision: '124:4월_synthetic-f1.jpg' })).status, 409);
  assert.equal((await pilot.get(otherImage)).body.annotation, null);
  assert.equal((await pilot.get({ ...otherImage, edit: '1' }, 'admin')).body.editVersion, 0);
  assert.equal((await pilot.put({ ...otherImage, editVersion: 1 })).status, 409);
  const other = await pilot.put({ ...otherImage, shapes: [{ ...boundaryMark, strokeWidth: 8 }] });
  assert.equal(other.status, 200);
  assert.equal(other.body.editVersion, 1);
  assert.equal((await pilot.get(otherImage)).body.annotation.shapes[0].strokeWidth, 8);
  assert.equal((await pilot.get()).body.annotation.shapes[0].strokeWidth, boundaryMark.strokeWidth);
  assert.equal(pilot.writes(), 2);
});

test('pilot save rejects stale edits and changed images and accepts a current revision', async () => {
  const pilot = preparePilot();
  assert.equal((await pilot.put({ imageRevision: '124:4월_synthetic-f1.jpg' })).status, 409);
  assert.equal((await pilot.put({ shapes: [ { ...boundaryMark, points: [] } ] })).status, 400);
  assert.equal((await pilot.put()).status, 200);
  assert.equal((await pilot.put()).status, 409);
  const revised = await pilot.put({ editVersion: 1, shapes: [{ ...boundaryMark, strokeWidth: 6 }] });
  assert.equal(revised.body.editVersion, 2);
  assert.equal((await pilot.get()).body.annotation.shapes[0].strokeWidth, 6);
  assert.equal(pilot.writes(), 2);
});

test('legacy markings migrate only after verifying their original image and preserve the source', async () => {
  const pilot = preparePilot({ ...image, editVersion: 4, boundary, zoom: legacyCrop });
  assert.equal((await pilot.get()).body.annotation.shapes[0].kind, 'boundary');
  assert.equal((await pilot.get({ imageRevision: '124:4월_synthetic-f1.jpg' })).status, 409);
  assert.equal((await pilot.get({ ...otherImage, edit: '1' }, 'admin')).body.editVersion, 0);
  assert.equal((await pilot.put(otherImage)).body.editVersion, 1);
  assert.equal((await pilot.get({ edit: '1' }, 'admin')).body.editVersion, 4);
  assert.equal((await pilot.get()).body.annotation.shapes[0].kind, 'boundary');
  assert.equal(pilot.stored().migratedFrom, legacyKey);
  assert.equal(pilot.legacy().editVersion, 4);
});

test('saving a legacy case gives it its own record and deleting its shapes suppresses the legacy fallback', async () => {
  const pilot = preparePilot({ ...image, editVersion: 1, boundary, zoom: legacyCrop });
  const original = (await pilot.get({}, 'student')).body.annotation;
  assert.equal(original.shapes[0].kind, 'boundary');
  assert.equal(Object.hasOwn(original, 'zoom'), false);

  assert.equal((await pilot.put({ editVersion: 1, shapes: [] })).status, 200);
  assert.equal(pilot.stored().zoom.width, legacyCrop.width);
  assert.equal(Object.hasOwn(pilot.stored(), 'boundary'), false);
  assert.equal(pilot.legacy().boundary.length, boundary.length);
  assert.equal((await pilot.get()).body.annotation, null);
  const cleared = (await pilot.get({ edit: '1' }, 'admin')).body;
  assert.equal(cleared.annotation.shapes.length, 0);
  assert.equal(Object.hasOwn(cleared.annotation, 'zoom'), false);
  assert.equal(cleared.editVersion, 2);
});

test('the editor requires drawings for a new pilot and supports removing several existing drawings at once', async () => {
  const pilot = preparePilot();
  assert.equal((await pilot.put({ shapes: [], zoom: legacyCrop })).status, 400);
  const line = { id: 'line-1', kind: 'line', strokeWidth: 2, points: boundary.slice(0, 2) };
  const arrow = { ...line, id: 'arrow-1', kind: 'arrow' };
  assert.equal((await pilot.put({ shapes: [line, arrow, boundaryMark] })).status, 200);
  assert.equal((await pilot.put({ editVersion: 1, shapes: [arrow], zoom: legacyCrop })).status, 200);
  const remaining = (await pilot.get()).body.annotation;
  assert.equal(Object.hasOwn(pilot.stored(), 'zoom'), false);
  assert.equal(remaining.shapes.length, 1);
  assert.equal(remaining.shapes[0].kind, 'arrow');
});

test('the drawing schema preserves multiple shapes and rejects invalid dimensions and duplicate IDs', async () => {
  const box = { id: 'box-1', kind: 'rectangle', bounds: { x: 0.2, y: 0.15, width: 0.4, height: 0.2 }, rotation: 37, strokeWidth: 8 };
  const ellipse = { ...box, id: 'ellipse-1', kind: 'ellipse' };
  const freehand = { id: 'freehand-1', kind: 'freehand', points: boundary, strokeWidth: 3 };
  const pilot = preparePilot();
  assert.equal((await pilot.put({ shapes: [box, box] })).status, 400);
  assert.equal((await pilot.put({ shapes: [{ ...box, rotation: 190 }] })).status, 400);
  assert.equal((await pilot.put({ shapes: [{ ...box, bounds: { ...box.bounds, width: 1 } }] })).status, 400);
  assert.equal((await pilot.put({ shapes: [box, ellipse, freehand] })).status, 200);
  const read = (await pilot.get()).body.annotation;
  assert.equal(read.shapes[0].rotation, 37);
  assert.equal(read.shapes[0].strokeWidth, 8);
  assert.equal(read.shapes[1].kind, 'ellipse');
  assert.equal(read.shapes[2].points.length, 3);
});

test('saved markings survive deleting the image from the pool and reuploading it under another month and name', async () => {
  const pilot = preparePilot();
  assert.equal((await pilot.put()).status, 200);
  const saved = JSON.stringify(pilot.stored());
  pilot.remove(image.imageName);
  assert.equal(pilot.records.size, 1);
  const rotated = pilot.seed('5월_sto_09', '900', image.imageName);
  assert.equal((await pilot.get(rotated)).body.annotation.shapes[0].id, boundaryMark.id);
  assert.equal((await pilot.get({ ...rotated, edit: '1' }, 'admin')).body.editVersion, 1);
  assert.equal(JSON.stringify(pilot.stored('5월_sto_09')), saved);
  assert.equal(pilot.writes(), 1);
});

test('the same file keeps its markings after annual reupload under the same filename with a new generation', async () => {
  const pilot = preparePilot();
  await pilot.put();
  pilot.remove(image.imageName);
  const nextYear = pilot.seed(image.imageName, '456', image.imageName);
  assert.equal((await pilot.get(nextYear)).body.annotation.shapes.length, 1);
  assert.equal((await pilot.put({ ...nextYear, editVersion: 1, shapes: [{ ...boundaryMark, strokeWidth: 6 }] })).status, 200);
  assert.equal(pilot.records.size, 1);
  assert.equal(pilot.stored().editVersion, 2);
});

test('a different photo reusing a case filename cannot inherit or overwrite the original markings', async () => {
  const pilot = preparePilot();
  await pilot.put();
  const old = JSON.stringify(pilot.stored());
  const replaced = pilot.seed(image.imageName, '456', 'different image bytes');
  assert.equal((await pilot.get(replaced)).body.annotation, null);
  assert.equal((await pilot.put({ ...replaced, editVersion: 1 })).status, 409);
  assert.equal((await pilot.put({ ...replaced, shapes: [{ ...boundaryMark, strokeWidth: 7 }] })).status, 200);
  assert.equal(pilot.records.size, 2);
  assert.equal(JSON.stringify(pilot.stored(image.imageName, '123')), old);
  const restored = pilot.seed('4월_sto_07', '789', image.imageName);
  assert.equal((await pilot.get(restored)).body.annotation.shapes[0].strokeWidth, boundaryMark.strokeWidth);
});

test('unverifiable legacy markings are preserved and cannot be assigned by filename or a claimed hash', async () => {
  const pilot = preparePilot({ ...image, editVersion: 3, ...geometry });
  const old = JSON.stringify(pilot.legacy());
  pilot.remove(image.imageName);
  const replacement = pilot.seed(image.imageName, '456', 'different bytes');
  const opened = await pilot.get({ ...replacement, edit: '1' }, 'admin');
  assert.equal(opened.body.annotation, null);
  assert.equal(opened.body.editVersion, 0);
  assert.ok(opened.body.warning);
  const spoofedHash = createHash('sha256').update(image.imageName).digest('hex');
  assert.equal((await pilot.put({ ...replacement, imageHash: spoofedHash })).status, 200);
  assert.notEqual(pilot.stored().imageHash, spoofedHash);
  assert.equal(JSON.stringify(pilot.legacy()), old);
});

test('an explicit clear stays cleared after reupload and cannot revive a legacy pilot', async () => {
  const pilot = preparePilot({ ...image, editVersion: 1, ...geometry });
  await pilot.get();
  assert.equal((await pilot.put({ editVersion: 1, shapes: [] })).status, 200);
  const alias = pilot.seed('7월_eso_02', '800', image.imageName);
  assert.equal((await pilot.get(alias)).body.annotation, null);
  const edit = await pilot.get({ ...alias, edit: '1' }, 'admin');
  assert.equal(edit.body.annotation.shapes.length, 0);
  assert.equal(edit.body.editVersion, 2);
  assert.equal(pilot.legacy().shapes.length, 1);
});

test('edits through different case names share one version and reject stale saves', async () => {
  const pilot = preparePilot();
  const alias = pilot.seed('6월_duo_01', '500', image.imageName);
  await pilot.put();
  assert.equal((await pilot.get({ ...alias, edit: '1' }, 'admin')).body.editVersion, 1);
  assert.equal((await pilot.put({ ...alias, editVersion: 1, shapes: [{ ...boundaryMark, strokeWidth: 4 }] })).status, 200);
  assert.equal((await pilot.put({ editVersion: 1 })).status, 409);
  assert.equal((await pilot.get()).body.annotation.shapes[0].strokeWidth, 4);
});

test('legacy backfill previews without writes, applies once, and survives later file deletion', async () => {
  const pilot = preparePilot({ ...image, editVersion: 4, boundary, zoom: legacyCrop });
  assert.equal((await pilot.migrate()).ready, 1);
  assert.equal(pilot.writes(), 0);
  assert.equal((await pilot.migrate(true)).migrated, 1);
  assert.equal((await pilot.migrate(true)).existing, 1);
  assert.equal(pilot.writes(), 1);
  pilot.remove(image.imageName);
  const alias = pilot.seed('12월_sto_10', '999', image.imageName);
  assert.equal((await pilot.get(alias)).body.annotation.shapes[0].kind, 'boundary');
  assert.equal(pilot.legacy().editVersion, 4);
});

test('legacy backfill reports unavailable originals and conflicting overlays without changing them', async () => {
  const pilot = preparePilot();
  const sameBytes = pilot.seed('4월_alias', '555', image.imageName);
  const missing = { imageName: '4월_missing', imageRevision: '1:4월_missing.jpg', editVersion: 1, ...geometry };
  pilot.records.set(caseKey(image.imageName), { ...image, editVersion: 1, ...geometry });
  pilot.records.set(caseKey('alias'), { ...sameBytes, editVersion: 1, shapes: [{ ...boundaryMark, strokeWidth: 9 }] });
  pilot.records.set(caseKey('missing'), missing);
  const before = JSON.stringify([...pilot.records]);
  const report = await pilot.migrate(true);
  assert.equal(report.conflicts.length, 2);
  assert.equal(report.unavailable.length, 1);
  assert.equal(report.migrated, 0);
  assert.equal(JSON.stringify([...pilot.records]), before);
});

test('legacy per-case deletion takes precedence over the pilot during backfill', async () => {
  const pilot = preparePilot({ ...image, editVersion: 1, ...geometry });
  pilot.records.set(caseKey(image.imageName), { ...image, editVersion: 2, shapes: [] });
  assert.equal((await pilot.migrate(true)).legacy, 1);
  assert.equal((await pilot.get()).body.annotation, null);
  assert.equal((await pilot.get({ edit: '1' }, 'admin')).body.editVersion, 2);
});

test('storage failures return an error and retry without caching an unverified identity', async () => {
  const pilot = preparePilot();
  pilot.failRead(Object.assign(new Error('temporary storage failure'), { code: 503 }));
  assert.equal((await pilot.get()).status, 503);
  assert.equal(pilot.writes(), 0);
  assert.equal((await pilot.put()).status, 200);
});

test('a concurrent legacy update aborts migration instead of copying an old overlay', async () => {
  const pilot = preparePilot({ ...image, editVersion: 1, ...geometry });
  pilot.beforeTransaction(() => pilot.records.set(legacyKey, { ...image, editVersion: 2, shapes: [] }));
  assert.equal((await pilot.get()).status, 409);
  assert.equal(pilot.records.size, 1);
  assert.equal(pilot.writes(), 0);
});

test('invalid geometry and unauthenticated requests do not create or migrate annotation records', async () => {
  const pilot = preparePilot({ ...image, editVersion: 1, ...geometry });
  assert.equal((await pilot.get({}, '')).status, 401);
  assert.equal((await pilot.put({ shapes: [{ ...boundaryMark, strokeWidth: 99 }] })).status, 400);
  assert.equal((await pilot.get({ imageName: '../escape' })).status, 400);
  assert.equal(pilot.writes(), 0);
});

test('F1 and F2 sign and identify the same immutable generation without falling back to an unpinned photo', async () => {
  const calls = [];
  const levels = [];
  let failVersionedLink = false;
  const api = loadTypeScript('../app/api/egd-dx-image-url/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { withTrainingCycleWrite: action => action(), requireUser: async () => ({ email: 'fixture@example.test' }) },
    '@/lib/firebase-admin': { getAdminStorage: () => ({ bucket: () => ({}) }) },
    sharp: { default: () => { throw new Error('Not a thumbnail request'); } },
    '@/lib/egd-review-server': { checkEgdFile: async () => ({ mode: 'current', canComplete: true }) },
    '@/lib/egd-completion': { parseEgdCaseId: () => ({}), getEgdCompletionYear: () => 2026 },
    '@/lib/egd-completion-storage': {
      egdImageRevision: () => image.imageRevision,
      findEgdImage: async (_bucket, level, name) => {
        levels.push(level);
        return {
          name: rules.egdStoragePath(level, 'images', name + '.jpg'),
          getSignedUrl: async config => {
            calls.push(config);
            if (failVersionedLink) throw new Error('Pinned link failure');
            return ['https://example.test/image'];
          },
        };
      },
    },
    '@/lib/egd-selected-image': {
      getEgdImageHash: async (_bucket, name, generation) => {
        assert.ok(name.startsWith('EGD_Dx_training/'));
        assert.equal(generation, '123');
        return 'd'.repeat(64);
      },
    },
  });
  const imageUrl = version => api.GET({
    nextUrl: { searchParams: new URLSearchParams({ imageName: image.imageName, version }) },
  });
  for (const level of ['F1', 'F2']) {
    const response = await imageUrl(level);
    assert.equal(response.body.imageRevision, image.imageRevision);
    assert.equal(response.body.imageSha256, 'd'.repeat(64));
    assert.equal(calls.at(-1).queryParams.generation, '123');
  }
  assert.deepEqual(levels, ['F1', 'F2']);
  failVersionedLink = true;
  const failed = await imageUrl('F2');
  assert.equal(failed.status, 500);
  assert.equal(failed.body.url, undefined);
  assert.equal(calls.length, 3);
});

test('authenticated thumbnails work for current and review groups without bypassing access checks', async () => {
  const { default: sharp } = await import('sharp');
  const photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: 'red' } }).png().toBuffer();
  let permission = { mode: 'current', canComplete: true };
  let authenticated = true;
  const downloads = [];
  const bucket = {
    file: (name, { generation }) => ({
      download: async () => { downloads.push({name, generation}); return [photo]; },
    }),
  };
  const api = loadTypeScript('../app/api/egd-dx-image-url/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireUser: async () => authenticated ? {email:'fixture@example.test'} : NextResponse.json({}, {status:401}) },
    '@/lib/firebase-admin': { getAdminStorage: () => ({bucket:()=>bucket}) },
    sharp: { default: sharp },
    '@/lib/egd-review-server': { checkEgdFile: async () => permission },
    '@/lib/egd-completion': { parseEgdCaseId: () => ({}) },
    '@/lib/egd-completion-storage': {
      egdImageRevision: () => '123:12월_sto_01.png',
      findEgdImage: async (_bucket, level, name) => ({ name:level+'/'+name+'.png', metadata:{size:photo.length} }),
    },
    '@/lib/egd-selected-image': { getEgdImageHash: async () => { throw new Error('Thumbnail must not need a signed image hash'); } },
  });
  const request = version => api.GET({nextUrl:{searchParams:new URLSearchParams({imageName:'12월_sto_01',version,thumbnail:'1'})}});
  for(const level of ['F1','F2']) {
    for(const mode of ['current','review']) {
      permission = {mode, canComplete:mode === 'current'};
      const response = await request(level);
      assert.equal(response.status.headers['Content-Type'],'image/webp');
      const dimensions = await sharp(Buffer.from(response.body)).metadata();
      assert.equal(dimensions.width,480);
      assert.equal(dimensions.height,360);
      assert.equal(downloads.at(-1).generation,'123');
      assert.ok(downloads.at(-1).name.startsWith(level+'/'));
    }
  }
  permission = null;
  assert.equal((await request('F1')).status,403);
  authenticated = false;
  assert.equal((await request('F2')).status,401);
  assert.equal(downloads.length,4);
});
