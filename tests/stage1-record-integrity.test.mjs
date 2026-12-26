import { writeOwnedLearningLog } from '../lib/owned-learning-log.ts';

import test from 'node:test';
import assert from 'node:assert/strict';
import { canReadEmtReport, emtReportId, emtReportLink, extractEmtReportIdentity, readEmtReports } from '../lib/emt-report-access.ts';
import { advancePblProgress, hasPblProgress } from '../lib/pbl-progress.ts';
import { logLectureTitleMatches } from '../lib/report-log-match.ts';

test('private EMT assessment is visible to owner, matching hospital educator, and administrator only', async () => {
  const prefix = 'Simulator_training/EMT/EMT_result/';
  const path = prefix + 'F1-학생-EMT_result.txt';
  const bytes = Buffer.from('이메일: learner@example.test\n병원: AMC\n이름: 학생\n직위: F1');
  const identity = extractEmtReportIdentity(bytes.toString());
  const viewer = { email: 'other@example.test', isInstructor: false, isAdmin: false, hospital: 'AMC' };
  assert.equal(canReadEmtReport(viewer, identity), false);
  assert.equal(canReadEmtReport({ ...viewer, email: 'Learner@example.test' }, identity), true);
  assert.equal(canReadEmtReport({ ...viewer, isInstructor: true }, identity), true);
  assert.equal(canReadEmtReport({ ...viewer, isInstructor: true, hospital: '세브란스' }, identity), false);
  assert.equal(canReadEmtReport({ ...viewer, isAdmin: true }, identity), true);
  let downloads = 0;
  const bucket = { getFiles: async () => [[{ name: path, getMetadata: async () => [{ size: bytes.length, generation: '1' }] }, { name: prefix + 'video.mp4' }]],
    file: (name, options) => { assert.equal(name, path); assert.equal(options.generation, 1); return { download: async () => { downloads++; return [bytes]; } }; } };
  assert.equal((await readEmtReports(bucket, viewer, emtReportId(path))).length, 0);
  assert.equal((await readEmtReports(bucket, { ...viewer, isInstructor: true }, emtReportId(path)))[0].buffer.equals(bytes), true);
  assert.equal((await readEmtReports(bucket, { ...viewer, isAdmin: true }, '0'.repeat(64))).length, 0);
  assert.equal(downloads, 2);
  assert.match(emtReportLink(path), /\/emt-report\?report=[a-f0-9]{64}$/);
});
test('PBL progress rejects skipped steps, other users and old cycles while accepting repeated steps', async () => {
  const rows = new Map();
  let cycleId = 'one';
  const db = { doc: path => ({ path, get: async () => path.endsWith('/training_cycle')
    ? { exists: true, data: () => ({ cycleId, phase: 'active' }) } : { exists: rows.has(path), data: () => rows.get(path) } }),
    runTransaction: async fn => fn({ get: ref => ref.get(), set: (ref,data) => rows.set(ref.path,data) }) };
  const attempt = '00000000-0000-4000-8000-000000000001', id = 'PBL_F2_02', uid = 'u1';
  const advance = step => advancePblProgress(db, uid, attempt, id, null, 3, step);
  assert.equal(await advance(3), false);
  assert.equal(await advance(1), true);
  assert.equal(await advance(3), false);
  assert.equal(await advance(2), true);
  assert.equal(await advance(2), true);
  assert.equal(await hasPblProgress(db, uid, attempt, id, null, 3), false);
  assert.equal(await advance(3), true);
  assert.equal(await hasPblProgress(db, uid, attempt, id, null, 3), true);
  assert.equal(await hasPblProgress(db, 'other', attempt, id, null, 3), false);
  cycleId = 'two';
  assert.equal(await hasPblProgress(db, uid, attempt, id, null, 3), false);
});
test('server log matching rejects cross-module text but recognizes legacy genuine records', () => {
  const content = 'Email: student@example.test\nItem: EMT\nVideo Title: PEG\nEvidence Type: cpx-start';
  for (const title of ['EMT','EMT-L','MT','SHT','LHT','PEG'])
    assert.equal(logLectureTitleMatches('log/F1-학생-CPX_07', title, content, '학생', 'F1'), false);
  assert.equal(logLectureTitleMatches('log/F1-학생-EMT-L', 'EMT', 'Result: Pass', '학생', 'F1'), true);
  assert.equal(logLectureTitleMatches('log/F1-학생-PEG-Completed', 'PEG', '', '학생', 'F1'), true);
});

test('same-name learners save independent logs, do not overwrite the first record, and both contribute to reporting', async () => {
  const rows = new Map();
  const bucket = { file: path => ({
    exists: async () => [rows.has(path)], download: async () => [rows.get(path)],
    save: async (buffer, options) => { assert.equal(options.preconditionOpts.ifGenerationMatch, 0); if (rows.has(path)) throw { code: 412 }; rows.set(path, buffer); },
  }) };
  const name = 'F1-학생-PBL_F2_02-Completed', prefix = 'F1-학생-';
  const first = await writeOwnedLearningLog(bucket, name, prefix, 'one@example.test', Buffer.from('Email: one@example.test'));
  const second = await writeOwnedLearningLog(bucket, name, prefix, 'two@example.test', Buffer.from('Email: two@example.test'));
  assert.notEqual(first, second);
  assert.equal(await writeOwnedLearningLog(bucket, name, prefix, 'two@example.test', Buffer.from('Email: two@example.test\nNew')), second);
  assert.equal(rows.get(first).toString(), 'Email: one@example.test');
  assert.equal(rows.get(second).toString(), 'Email: two@example.test');
  assert.equal(logLectureTitleMatches(second, 'PBL_F2_02', '', '학생', 'F1'), true);
});
