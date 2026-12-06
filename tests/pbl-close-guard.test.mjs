import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('all F2 PBL close buttons review incomplete learning before closing', () => {
  const common = fs.readFileSync(new URL('../components/pbl/PblF2CasePage.tsx', import.meta.url), 'utf8');
  assert.match(common, /const handleInitialScreen = async \(\) => \{\s*if \(!\(await requestLearningExit\(\)\)\) return;\s*onClose\(\);/);
  assert.match(common, /onClick=\{handleInitialScreen\}[^>]*aria-label="닫기"/);
  assert.match(common, /onExit=\{handleInitialScreen\}/);
  assert.doesNotMatch(common, /onClick=\{onClose\}/);
  const catalog = fs.readFileSync(new URL('../components/pbl/PblCaseCatalog.tsx', import.meta.url), 'utf8');
  assert.match(catalog, /<PblF2CasePage caseNumber=\{openCase\} onClose=\{/);
  assert.match(catalog, /pblCaseNumber\.test\(initialCase\)/);
  const course = fs.readFileSync(new URL('../app/(public)/courses/[category]/page.tsx', import.meta.url), 'utf8');
  assert.match(course, /initialCase=\{pblCaseFromUrl\}/);
});
