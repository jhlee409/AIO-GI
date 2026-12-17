import assert from 'node:assert/strict';
import fs from 'node:fs';

const filesThatShouldNotReferenceRemovedAdmin = [
  'lib/auth.ts',
  'lib/auth-server.ts',
  'app/(admin)/admin/users/page.tsx',
  'lib/emt-processor.ts',
  'app/(public)/courses/[category]/page.tsx',
];

for (const filePath of filesThatShouldNotReferenceRemovedAdmin) {
  const source = fs.readFileSync(new URL(`../${filePath}`, import.meta.url), 'utf8');
  assert.doesNotMatch(
    source,
    /ghlee409@amc\.seoul\.kr/i,
    `${filePath} should not reference the removed admin account`
  );
}

const server = fs.readFileSync(new URL('../lib/auth-server.ts', import.meta.url), 'utf8');
assert.match(server, /INITIAL_ADMIN_EMAIL\s*=\s*'jhlee409@gmail\.com'/);
const client = fs.readFileSync(new URL('../lib/auth.ts', import.meta.url), 'utf8');
assert.doesNotMatch(client, /jhlee409@gmail\.com/);
