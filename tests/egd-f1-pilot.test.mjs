import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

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

const rules = loadTypeScript('../lib/egd-f1-pilot.ts');
const boundary = [{ x: 0.98, y: 0.96 }, { x: 0.9, y: 0.96 }, { x: 0.98, y: 0.89 }];
const boundaryMark = { id: 'boundary-1', kind: 'boundary', strokeWidth: 2.5, points: boundary };
const geometry = { shapes: [boundaryMark] };
const legacyCrop = { x: 0.83, y: 0.83, width: 0.17, height: 0.17 };
const image = { imageName: 'synthetic-f1', imageRevision: '123:synthetic-f1.jpg', editVersion: 0 };
const otherImage = { imageName: 'other', imageRevision: '123:other.jpg' };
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
  assert.equal(rules.f1ImageFileName('../synthetic-f1', '123:../synthetic-f1.jpg'), null);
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
  let writes = 0;
  const db = {
    collection(name) {
      assert.equal(name, 'egdDxAnnotations');
      return {
        doc(id) {
          assert.ok(id === legacyKey || id.startsWith('advanced-f1-case:'));
          return { id, get: async () => ({ data: () => records.get(id) }) };
        },
      };
    },
    async runTransaction(callback) {
      return callback({
        get: ref => ref.get(),
        set(ref, value) {
          assert.equal(ref.id, caseKey(value.imageName));
          records.set(ref.id, value);
          writes++;
        },
      });
    },
  };
  const api = loadTypeScript('../app/api/egd-dx-f1-pilot/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': {
      requireUser: async request => request.role ? { email: 'fixture@example.test' } : new NextResponse({}, 401),
      requireInstructor: async request => request.role === 'instructor' ? { email: 'fixture@example.test' } : new NextResponse({}, 403),
    },
    '@/lib/firebase-admin': {
      getAdminDb: () => db,
      getAdminStorage: () => ({ bucket: () => ({
        file: () => ({ getMetadata: async () => [{ generation: '123' }] }),
      }) }),
    },
    '@/lib/egd-f1-pilot': rules,
  });

  return {
    get(options = {}, role = 'student') {
      return api.GET({ role, nextUrl: { searchParams: new URLSearchParams({ ...image, ...options }) } });
    },
    put(options = {}, role = 'instructor') {
      return api.PUT({ role, json: async () => ({ ...image, ...geometry, ...options }) });
    },
    writes: () => writes,
    stored: (imageName = image.imageName) => records.get(caseKey(imageName)),
    legacy: () => records.get(legacyKey),
  };
}

test('only an instructor can edit F1 case annotations', async () => {
  const pilot = preparePilot();
  assert.equal((await pilot.get()).body.annotation, null);
  assert.equal((await pilot.get({ edit: '1' })).status, 403);
  assert.equal((await pilot.put({}, 'student')).status, 403);
  assert.equal(pilot.writes(), 0);
  assert.equal((await pilot.get({ edit: '1' }, 'instructor')).body.editVersion, 0);
});

test('F1 cases have independent annotations and edit versions', async () => {
  const pilot = preparePilot();
  const save = await pilot.put();
  assert.equal(save.status, 200);
  assert.equal(save.body.editVersion, 1);
  const read = await pilot.get();
  assert.equal(read.body.annotation.shapes[0].points.length, boundary.length);
  assert.equal(Object.hasOwn(read.body.annotation, 'zoom'), false);
  assert.equal((await pilot.get({ imageRevision: '124:synthetic-f1.jpg' })).body.annotation, null);
  assert.equal((await pilot.get(otherImage)).body.annotation, null);
  assert.equal((await pilot.get({ ...otherImage, edit: '1' }, 'instructor')).body.editVersion, 0);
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
  assert.equal((await pilot.put({ imageRevision: '124:synthetic-f1.jpg' })).status, 409);
  assert.equal((await pilot.put({ shapes: [ { ...boundaryMark, points: [] } ] })).status, 400);
  assert.equal((await pilot.put()).status, 200);
  assert.equal((await pilot.put()).status, 409);
  const revised = await pilot.put({ editVersion: 1, shapes: [{ ...boundaryMark, strokeWidth: 6 }] });
  assert.equal(revised.body.editVersion, 2);
  assert.equal((await pilot.get()).body.annotation.shapes[0].strokeWidth, 6);
  assert.equal(pilot.writes(), 2);
});

test('legacy markings stay visible and only match their original case and image revision', async () => {
  const pilot = preparePilot({ ...image, editVersion: 4, boundary, zoom: legacyCrop });
  assert.equal((await pilot.get()).body.annotation.shapes[0].kind, 'boundary');
  assert.equal((await pilot.get({ imageRevision: '124:synthetic-f1.jpg' })).body.annotation, null);
  assert.equal((await pilot.get({ ...otherImage, edit: '1' }, 'instructor')).body.editVersion, 0);
  assert.equal((await pilot.put(otherImage)).body.editVersion, 1);
  assert.equal((await pilot.get({ edit: '1' }, 'instructor')).body.editVersion, 4);
  assert.equal((await pilot.get()).body.annotation.shapes[0].kind, 'boundary');
  assert.equal(pilot.stored(), undefined);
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
  const cleared = (await pilot.get({ edit: '1' }, 'instructor')).body;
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

test('F1 image signing pins a generation and keeps the legacy link available on signing failure', async () => {
  const calls = [];
  let failVersionedLink = false;
  const api = loadTypeScript('../app/api/egd-dx-image-url/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireUser: async () => ({ email: 'fixture@example.test' }) },
    '@/lib/firebase-admin': {
      getAdminStorage: () => ({ bucket: () => ({
        file: name => ({
          name,
          metadata: { generation: '123' },
          exists: async () => [true],
          getSignedUrl: async config => {
            calls.push(config);
            if (failVersionedLink && config.version === 'v4') throw new Error('Pinned link failure');
            return ['https://example.test/image'];
          },
        }),
      }) }),
    },
    '@/lib/egd-f1-pilot': rules,
  });
  const imageUrl = version => api.GET({
    nextUrl: { searchParams: new URLSearchParams({ imageName: image.imageName, version }) },
  });
  assert.equal((await imageUrl('F1')).body.imageRevision, image.imageRevision);
  assert.equal(calls[0].queryParams.generation, '123');
  failVersionedLink = true;
  assert.equal((await imageUrl('F1')).body.url, 'https://example.test/image');
  assert.equal(calls.at(-1).version, undefined);
  assert.equal((await imageUrl('F2')).body.imageRevision, undefined);
  assert.equal(calls.at(-1).version, undefined);
});

