import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(
  new URL('../app/api/instructor/generate-report/route.ts', import.meta.url),
  'utf8'
);

assert.match(
  source,
  /const nvugibMxBasicsTitle = '내과전공의를 위한 NVUGIB Mx의 기초';/,
  'Generate report should add the NVUGIB Mx basics lecture when Advanced F1 is selected'
);

assert.match(
  source,
  /formatWatchTimeReportValue\(totalPercentage\)/,
  'Generate report should convert tracked watch-time percentage to yes at the shared threshold'
);

assert.match(
  source,
  /isVideoReportRow\(title\.trim\(\), category\.trim\(\), isVideo\)/,
  'Generate report identifies video rows using the course catalog and media flags'
);

const regularYesNoBranch = source.slice(
  source.indexOf('const matchingFilesForYes = logFileNames.filter'),
  source.indexOf('const hasCompletion = matchingFilesForYes.length > 0')
);

assert.doesNotMatch(
  regularYesNoBranch,
  /fileNameLower\.includes\(lectureLower\)/,
  'Generate report log matching should require exact lecture title matching, not substring matching'
);
