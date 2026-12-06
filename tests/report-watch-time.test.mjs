import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = fs.readFileSync(new URL('../lib/report-watch-time.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
});
const moduleStub = { exports: {} };
const sandbox = {
  exports: moduleStub.exports,
  module: moduleStub,
};
vm.runInNewContext(compiled.outputText, sandbox);

const {
  createWatchTimeReportMatcher,
  findWatchTimeReportMatch,
  formatWatchTimeReportValue,
  getWatchTimeCompletionLogItem,
  isTrackedF1WatchTimeLecture,
  isHemostasisCaseVideo,
  shouldVerifyVideoCompletionOnExit,
  watchTimeTitlesMatch,
} = sandbox.module.exports;

assert.equal(isTrackedF1WatchTimeLecture('내과전공의를 위한 NVUGIB Mx의 기초'), true);
assert.equal(isTrackedF1WatchTimeLecture('Fundamentals_of_NVUGIB_Management'), true);
assert.equal(isTrackedF1WatchTimeLecture('PEG'), true);
assert.equal(isTrackedF1WatchTimeLecture('7. PEG'), true);
assert.equal(isTrackedF1WatchTimeLecture('NVUGIB 총론 강의'), true);
assert.equal(shouldVerifyVideoCompletionOnExit('NVUGIB 총론 강의', 'Advanced course for F1'), true);
for (const [title, logItem] of [
  ['NVUGIB 총론 강의', 'NVUGIB_overview'],
  ['내과전공의를 위한 NVUGIB Mx의 기초', 'NVUGIB_Mx_basics_for_residents'],
  ['EUS_basic', 'EUS_basic'],
  ['EUS_SET', 'EUS_SET'],
  ['EUS_case', 'EUS_case'],
]) {
  assert.equal(getWatchTimeCompletionLogItem(title), logItem);
}
assert.equal(getWatchTimeCompletionLogItem('Unrelated lecture'), null);
assert.equal(isTrackedF1WatchTimeLecture('Complication'), false);
assert.equal(isTrackedF1WatchTimeLecture('AP'), false);
assert.equal(isHemostasisCaseVideo('angiodysplasia_01'), true);
assert.equal(isHemostasisCaseVideo('angiodysplasia_01.mp4'), true);
assert.equal(isHemostasisCaseVideo('NVUGIB case: angiodysplasia_01'), true);
assert.equal(isHemostasisCaseVideo('NVUGIB_overview'), false);

for (const simulatorLectureTitle of [
  'Hemoclip',
  'Injection',
  'APC',
  'NexPowder',
  'EVL',
  'Stent_Eso_GEjunction',
]) {
  assert.equal(
    isTrackedF1WatchTimeLecture(simulatorLectureTitle),
    true,
    `${simulatorLectureTitle} should be a tracked watch-time lecture`
  );
  assert.equal(
    shouldVerifyVideoCompletionOnExit(simulatorLectureTitle, 'Simulator Advanced Course'),
    true,
    `${simulatorLectureTitle} should use the watch-time routine by title in Simulator Advanced Course`
  );
}

assert.equal(
  watchTimeTitlesMatch('내과전공의를 위한 NVUGIB Mx의 기초', 'Fundamentals_of_NVUGIB_Management'),
  true
);
assert.equal(
  watchTimeTitlesMatch('Advanced course for F1::Fundamentals_of_NVUGIB_Management', '내과전공의를 위한 NVUGIB Mx의 기초'),
  false
);
assert.equal(
  watchTimeTitlesMatch('Complication_Sedation', 'Complication'),
  false
);
assert.equal(
  watchTimeTitlesMatch('APC', 'AP'),
  false
);

assert.equal(formatWatchTimeReportValue(0), '0%');
assert.equal(formatWatchTimeReportValue(79.4), '79%');
assert.equal(formatWatchTimeReportValue(79.6), '79%');
assert.equal(formatWatchTimeReportValue(80), 'yes');
assert.equal(formatWatchTimeReportValue(100), 'yes');

assert.equal(shouldVerifyVideoCompletionOnExit('Future Lecture', 'Any category', { completionMode: 'percentage' }), true);
assert.equal(shouldVerifyVideoCompletionOnExit('PEG', 'Advanced course for F1', { completionMode: 'percentage' }), true);
assert.equal(watchTimeTitlesMatch('7. PEG', 'PEG'), true);
assert.equal(shouldVerifyVideoCompletionOnExit('Complication_Sedation', 'Advanced course for F1'), true);
assert.equal(shouldVerifyVideoCompletionOnExit('Complication_Sedation', 'Advanced course for F1', { completionMode: 'none' }), false);

const watchTimeMap = new Map([
  ['Future category::Future Lecture', {
    totalPercentage: 81,
    duration: 100,
    category: 'Future category',
  }],
]);
const match = findWatchTimeReportMatch(watchTimeMap, 'Future Lecture', 'Future category');
assert.equal(match.key, 'Future category::Future Lecture');
assert.equal(match.watchTime.totalPercentage, 81);

const simulatorWatchTimeMap = new Map([
  ['Simulator Advanced Course::Hemoclip', {
    totalPercentage: 64,
    duration: 100,
    category: 'Simulator Advanced Course',
  }],
]);
const simulatorMatch = findWatchTimeReportMatch(
  simulatorWatchTimeMap,
  'Hemoclip',
  'Simulator Advanced Course'
);
assert.equal(simulatorMatch.key, 'Simulator Advanced Course::Hemoclip');
assert.equal(formatWatchTimeReportValue(simulatorMatch.watchTime.totalPercentage), '64%');

const pegWatchTimeMap = new Map([[
  'Advanced course for F1::PEG',
  { totalPercentage: 79, duration: 100, category: 'Advanced course for F1' },
]]);
const pegMatch = findWatchTimeReportMatch(pegWatchTimeMap, 'PEG', 'Advanced course for F1');
assert.equal(formatWatchTimeReportValue(pegMatch.watchTime.totalPercentage), '79%');

const nvugibWatchTimeMap = new Map([[
  'Advanced course for F1::NVUGIB 총론 강의',
  { totalPercentage: 79, duration: 100, category: 'Advanced course for F1' },
]]);
assert.equal(
  formatWatchTimeReportValue(findWatchTimeReportMatch(nvugibWatchTimeMap, 'NVUGIB_overview', '치료 내시경 임상').watchTime.totalPercentage),
  '79%'
);
const eusWatchTimeMap = new Map([[
  'Advanced course for F2::EUS_basic',
  { totalPercentage: 80, duration: 100, category: 'Advanced course for F2' },
]]);
assert.equal(
  formatWatchTimeReportValue(findWatchTimeReportMatch(eusWatchTimeMap, 'EUS_basic', '진단 EUS 강의').watchTime.totalPercentage),
  'yes'
);

const signedUrlWatchTimeMap = new Map([
  ['https://storage.googleapis.com/example/Complication_Sedation.mp4?token=a1-signed-token', {
    totalPercentage: 42,
    duration: 100,
    category: 'advanced-f1',
  }],
]);
assert.equal(
  findWatchTimeReportMatch(signedUrlWatchTimeMap, 'A1', 'EGD variation'),
  null,
  'EGD variation codes should not match unrelated signed URL tokens'
);

const exactEgdVariationWatchTimeMap = new Map([
  ['EGD variation::A1', {
    totalPercentage: 42,
    duration: 100,
    category: 'EGD variation',
  }],
]);
const exactEgdVariationMatch = findWatchTimeReportMatch(
  exactEgdVariationWatchTimeMap,
  'A1',
  'EGD variation'
);
assert.equal(exactEgdVariationMatch.key, 'EGD variation::A1');

const indexReports = createWatchTimeReportMatcher(new Map([
  ['Advanced course for F1::PEG', { totalPercentage: 31, duration: 100, category: 'Advanced course for F1' }],
  ['Advanced course for F1::7. PEG', { totalPercentage: 94, duration: 100, category: 'Advanced course for F1' }],
  ['EUS_basic.mp4 ', { totalPercentage: 80, duration: 100, category: 'Advanced course for F2' }],
]));
assert.equal(indexReports('PEG', 'Advanced course for F1').watchTime.totalPercentage, 94);
assert.equal(indexReports(' EUS_basic.mp4 ', 'EUS').watchTime.totalPercentage, 80);
