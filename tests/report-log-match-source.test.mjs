import assert from 'node:assert/strict';
import fs from 'node:fs';

const generateReportSource = fs.readFileSync(
  new URL('../app/api/instructor/generate-report/route.ts', import.meta.url),
  'utf8'
);
const buildTableSource = fs.readFileSync(
  new URL('../app/api/instructor/build-table/route.ts', import.meta.url),
  'utf8'
);

assert.match(
  generateReportSource,
  /cases\?\.size \?\? 0/,
  'EGD lesson Dx rows count distinct case identifiers instead of log filenames'
);

assert.match(
  buildTableSource,
  /export \{ POST \} from '\.\.\/generate-report\/route'/,
  'The legacy report endpoint must use the same lesson matching and completion rules'
);
