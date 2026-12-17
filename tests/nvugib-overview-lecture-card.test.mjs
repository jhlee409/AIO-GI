import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NVUGIB_OVERVIEW_LECTURES } from '../lib/nvugib-materials.ts';
import { WATCH_TIME_COMPLETION_THRESHOLD_PERCENT, getWatchTimeCompletionLogItem, shouldVerifyVideoCompletionOnExit } from '../lib/report-watch-time.ts';

const source = fs.readFileSync(
  new URL('../app/(public)/courses/[category]/page.tsx', import.meta.url),
  'utf8'
);

assert.match(source, /NVUGIB_OVERVIEW_LECTURES.map/);
assert.match(source, /kind="lecture"\s+materialId=\{selectedNvugibOverviewLecture.id\}\s+title=\{selectedNvugibOverviewLecture.title\}/);
assert.deepEqual(NVUGIB_OVERVIEW_LECTURES.map(item => [item.id, item.title]), [
  ['Fundamentals_of_NVUGIB_Management', '내과전공의를 위한 NVUGIB Mx의 기초'],
  ['NVUGIB_overview', 'NVUGIB 총론 강의'],
]);
assert.equal(WATCH_TIME_COMPLETION_THRESHOLD_PERCENT, 80);
for (const [title, log] of [['내과전공의를 위한 NVUGIB Mx의 기초', 'NVUGIB_Mx_basics_for_residents'], ['NVUGIB 총론 강의', 'NVUGIB_overview']]) {
  assert.equal(getWatchTimeCompletionLogItem(title), log);
  assert.equal(shouldVerifyVideoCompletionOnExit(title, 'Advanced course for F1', { completionMode: 'percentage' }), true);
}

const diagnosticEusPlayer = source.slice(source.indexOf("selectedItem === 'diagnostic-eus-lecture'"));
assert.match(diagnosticEusPlayer, /completionMode="percentage"/);
for (const title of ['EUS_basic', 'EUS_SET', 'EUS_case']) {
  assert.match(diagnosticEusPlayer, new RegExp(`const lectureName = '${title}'`));
}
assert.doesNotMatch(diagnosticEusPlayer.slice(0, diagnosticEusPlayer.indexOf('onClose=')), /onPlay=|completionLogKey=/);
