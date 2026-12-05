import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadTypeScript(relativePath, imports = {}) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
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
    console: { error() {} },
    Buffer,
    process: { cwd: () => '/' },
  });
  return exports;
}

const watchTimeRules = loadTypeScript('../lib/report-watch-time.ts');
const reportLogMatching = loadTypeScript('../lib/report-log-match.ts');
const watchTimeAggregation = loadTypeScript('../lib/hooks/useCalculateAccumulatedWatchTime.ts');

class NextResponse {
  static json(body, options) {
    return { body, status: options?.status ?? 200 };
  }
}

function generateReport({ failAt, includeLogs = true } = {}) {
  const email = 'learner@example.test';
  const fixtureError = new Error('Synthetic upstream error');
  const readAt = (step, value) => {
    if (step === failAt) throw fixtureError;
    return value;
  };
  const snapshot = data => ({
    empty: false,
    docs: [{ id: 'fixture', data: () => data }],
  });
  const adminDb = {
    collection(name) {
      switch (name) {
        case 'users':
          return { get: async () => snapshot({ email, name: 'Learner', hospital: 'Test Hospital', position: 'F1' }) };
        case 'lecture_list':
          return { get: async () => snapshot({ category: 'Course A', title: 'Ordinary lesson' }) };
        case 'video_watch_times':
          return { where: () => ({ get: async () => readAt('watch times', { docs: [] }) }) };
        default:
          throw new Error('Unexpected collection: ' + name);
      }
    },
  };
  const bucket = {
    async getFiles({ prefix }) {
      const files = includeLogs && prefix === 'log/'
        ? [{
            name: 'log/F1-Learner-Ordinary lesson',
            getMetadata: async () => readAt('metadata', [{ timeCreated: '2020-01-01T00:00:00Z' }]),
            download: async () => readAt('contents', [Buffer.from('Email: ' + email)]),
          }]
        : [];
      return readAt(prefix, [files]);
    },
  };

  const route = loadTypeScript('../app/api/instructor/generate-report/route.ts', {
    'next/server': { NextResponse },
    '@/lib/firebase-admin': { getAdminDb: () => adminDb, getAdminStorage: () => ({ bucket: () => bucket }) },
    '@/lib/api-auth': { requireInstructor: async () => ({ isAdmin: true }) },
    '@/lib/hooks/useCalculateAccumulatedWatchTime': watchTimeAggregation,
    '@/lib/report-watch-time': watchTimeRules,
    '@/lib/report-log-match': reportLogMatching,
    xlsx: {
      read: () => ({ Sheets: { 'report format': {} } }),
      utils: { sheet_to_json: () => [['', '직위'], ['과정', '강의']] },
    },
    path,
    fs: { existsSync: () => true, readFileSync: () => Buffer.alloc(0) },
  });
  return route.POST({ json: async () => ({ categories: ['Course A'] }) });
}

for (const step of ['log/', 'log_EGD_Lesion_Dx/', 'metadata', 'contents', 'watch times']) {
  test('report record read failure is visible and does not return a table: ' + step, async () => {
    const response = await generateReport({ failAt: step });
    assert.equal(response.status, 503);
    assert.equal(response.body.success, false);
    assert.match(response.body.error, /학습 기록을 불러오지 못했습니다.*다시 시도/);
    assert.doesNotMatch(response.body.error, /Synthetic upstream error/);
    assert.equal(Object.hasOwn(response.body, 'tableData'), false);
  });
}

test('report distinguishes completed and genuinely missing records after successful reads', async () => {
  for (const [includeLogs, expected] of [[true, 'yes'], [false, 'no']]) {
    const response = await generateReport({ includeLogs });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.deepEqual(Array.from(response.body.tableData[3]), ['Course A', 'Ordinary lesson', expected]);
  }
});
