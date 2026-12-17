import * as errorHandler from '../lib/error-handler.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function loadAnalysis(payload) {
  const source = fs.readFileSync(new URL('../lib/emt-analysis.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  const calls = [];
  vm.runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === '@/lib/error-handler') return errorHandler;
      assert.ok(['sharp', 'fs/promises'].includes(name), 'Unexpected dependency: ' + name);
      return {};
    },
    process: { env: {
      EMT_ANALYSIS_SERVICE_URL: 'https://analysis.example.test',
      FIREBASE_STORAGE_BUCKET: 'fixture-bucket',
    } },
    async fetch(url, options) {
      calls.push({ url, options, body: JSON.parse(options.body) });
      return { ok: true, json: async () => payload };
    },
    AbortController,
    setTimeout,
    clearTimeout,
    console: { log() {}, error() {}, warn() {} },
    Buffer,
  });
  return { ...exports, calls };
}

const profile = {
  analysisProfileId: 'emtl-turn50-60hz-v1',
  targetAnalysisHz: 60,
  analysisHz: 60,
  pathStepPx: 1,
  turnAngleDegrees: 50,
  trackingMethod: 'whole_view_similarity',
  turn50MaxPer100Px: 3.58,
};

for (const [name, rate, passed, events, exposure] of [
  ['pass1', 3.154168007724493, true, 98, 3107],
  ['fail2', 4.182913860333215, false, 118, 2821],
]) {
  test(`EMT-L ${name} preserves verdict, signed score and the turn50 analysis profile`, async () => {
    const payload = {
      ...profile,
      turn50Per100Px: rate,
      turn50Events: events,
      exposurePx: exposure,
      passed,
      score: 3.58 - rate,
      duration: 205,
      message: `${name}: 50-degree result`,
      failureReason: passed ? null : '50-degree rate exceeds the cutoff',
      detectedFrames: 100,
      totalFrames: 120,
    };
    const { analyzeVideoWithPythonEMTL, calls } = loadAnalysis(payload);
    const result = await analyzeVideoWithPythonEMTL('selected/' + name + '.avi');
    assert.equal(result.passed, passed);
    assert.equal(result.score, payload.score);
    assert.equal(result.message, payload.message);
    assert.equal(result.failureReason, payload.failureReason ?? undefined);
    assert.equal(result.duration, payload.duration);
    for (const key of [...Object.keys(profile), 'turn50Per100Px', 'turn50Events', 'exposurePx']) {
      assert.equal(result[key], payload[key], key + ' should survive the web adapter');
    }
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://analysis.example.test/analyze-emtl');
    assert.equal(calls[0].options.method, 'POST');
    assert.deepEqual(calls[0].body, {
      bucketName: 'fixture-bucket', videoPath: 'selected/' + name + '.avi', isAdmin: false,
    });
    for (const key of ['xTrainPath', 'preprocessMode', 'normalizeViewport']) {
      assert.equal(Object.hasOwn(calls[0].body, key), false);
    }
  });
}

test('EMT-L preserves zero scores/counts and native analysis rates below the 60Hz target', async () => {
  for (const values of [
    { analysisHz: 60, turn50Per100Px: 3.58, turn50Events: 179, exposurePx: 5000, score: 0 },
    { analysisHz: 24, turn50Per100Px: 0, turn50Events: 0, exposurePx: 1000, score: 3.58 },
  ]) {
    const payload = {
      ...profile, ...values, passed: true, duration: 200, message: 'Boundary/count fixture',
    };
    const { analyzeVideoWithPythonEMTL } = loadAnalysis(payload);
    const result = await analyzeVideoWithPythonEMTL('selected/boundary.avi');
    assert.equal(result.passed, true);
    assert.equal(result.score, values.score);
    assert.equal(result.targetAnalysisHz, 60);
    assert.equal(result.analysisHz, values.analysisHz);
    assert.equal(result.turn50Per100Px, values.turn50Per100Px);
    assert.equal(result.turn50Events, values.turn50Events);
    assert.equal(result.exposurePx, values.exposurePx);
  }
});
