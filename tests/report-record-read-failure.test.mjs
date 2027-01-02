import * as joiningRoster from '../lib/user-roster.ts';
import * as applicability from '../lib/report-applicability.ts';
import * as errorHandler from '../lib/error-handler.ts';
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
      if (name === '@/lib/error-handler') return errorHandler;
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
const logReader = loadTypeScript('../lib/report-log-read.ts');
const egd = loadTypeScript('../lib/egd-completion.ts');
const learners = loadTypeScript('../lib/report-learners.ts');
const watchTimeAggregation = loadTypeScript('../lib/hooks/useCalculateAccumulatedWatchTime.ts', {
  '@/lib/report-watch-time': watchTimeRules,
});

class NextResponse {
  static json(body, options) {
    return { body, status: options?.status ?? 200 };
  }
}

function generateReport({
  failAt,
  includeLogs = true,
  lectures = [{ category: 'Course A', title: 'Ordinary lesson' }],
  watchTimes = [],
  logTitles = ['Ordinary lesson'],
  contents = [],
  categories = ['Course A'],
  reads = [],
  additionalUsers = [],
  legacyUsers = [],
  accountUsers = [],
  retiredAccounts = {},
  lesionLogs,
  legacyPhotos,
  currentPhotos,
  ordinaryLogs,
  emtJobs = [],
  egdYear = 2020,
  includeRecipientEmails = false,
  includeBackupContext = false,
  isAdmin = true,
  hospitals,
} = {}) {
  const email = 'learner@example.test';
  const fixtureError = new Error('Synthetic upstream error');
  const readAt = (step, value) => {
    if (step === failAt) throw fixtureError;
    return value;
  };
  const snapshot = records => ({ docs: records.map((data, id) => ({ id, data: () => data })) });
  const adminDb = {
    doc: path => path,
    getAll: async (...paths) => paths.map(path => ({ get: field => retiredAccounts[path]?.[field] })),
    collection(name) {
      switch (name) {
        case 'users':
          return { get: async () => snapshot([{ email, name: 'Learner', hospital: 'Test Hospital', position: 'F1' }, ...additionalUsers]) };
        case 'patients':
          return { get: async () => snapshot(legacyUsers) };
        case 'lecture_list':
          return { get: async () => ({ docs: lectures.map(data => ({ data: () => data })) }) };
        case 'video_watch_times':
          return { where: (_field, operator, emails) => ({ get: async () => {
            reads.push('watch times');
            assert.equal(operator, 'in');
            return readAt('watch times', {
              docs: emails.includes(email) ? watchTimes.map(data => ({ data: () => ({ email, ...data }) })) : [],
            });
          } }) };
        case 'emtJobs': {
          const expectedFilters = [['version', '==', 'EMT-L'], ['result.analysisPassed', '==', true]];
          let filters = 0;
          let records = emtJobs;
          const query = {
            where(field, operator, value) {
              assert.deepEqual([field, operator, value], expectedFilters[filters++]);
              records = records.filter(record => field === 'version'
                ? record.version === value : record.result?.analysisPassed === value);
              return query;
            },
            select(...fields) {
              assert.equal(filters, expectedFilters.length);
              assert.deepEqual(fields, ['userEmail', 'completedAt']);
              return query;
            },
            async get() {
              reads.push('EMT-L passes');
              return readAt('EMT-L passes', {
                docs: records.map(record => ({ get: field => record[field] })),
              });
            },
          };
          return query;
        }
        case 'contents':
          return { where: () => ({ get: async () => ({
            docs: contents.map(({ id, ...data }) => ({ id, data: () => data })),
          }) }) };
        default:
          throw new Error('Unexpected collection: ' + name);
      }
    },
  };
  const bucket = {
    async getFiles({ prefix }) {
      reads.push(prefix);
      const files = includeLogs && prefix === 'log/'
        ? (ordinaryLogs ?? logTitles.map(title => ({ name: 'log/F1-Learner-' + title }))).map(file => ({
            name: file.name,
            getMetadata: async () => readAt('metadata', [{ timeCreated: file.createdAt ?? '2020-01-01T00:00:00Z' }]),
            download: async () => readAt('contents', [Buffer.from(file.text ?? 'Email: ' + email)]),
          }))
        : prefix === 'log_EGD_Lesion_Dx/' && includeLogs
          ? (lesionLogs ?? [
              { name: prefix + 'F1-Learner-F1_12월_sto_01' },
              { name: prefix + 'F2-Learner-F2_12월_sto_01' },
            ]).map(file => ({
              ...file,
              getMetadata: async () => readAt('metadata', [{ timeCreated: file.createdAt ?? '2020-01-01T00:00:00Z' }]),
              download: async () => {
                reads.push(file.name);
                return readAt('contents', [Buffer.from(file.text ?? 'Email: ' + email)]);
              },
            }))
          : [];
      return readAt(prefix, [files]);
    },
  };

  const route = loadTypeScript('../app/api/instructor/generate-report/route.ts', {
    'next/server': { NextResponse },
    '@/lib/firebase-admin': {
      getAdminDb: () => adminDb,
      getAdminStorage: () => ({ bucket: () => bucket }),
      getAdminAuth: () => ({ getUsers: async ids => ({ users: accountUsers.filter(user => ids.some(id => id.uid === user.uid)) }) }),
    },
    '@/lib/report-applicability': applicability, '@/lib/user-roster': joiningRoster,
    '@/lib/api-auth': { requireInstructor: async () => ({ isAdmin, hospital: 'Test Hospital' }) },
    '@/lib/hooks/useCalculateAccumulatedWatchTime': watchTimeAggregation,
    '@/lib/report-watch-time': watchTimeRules,
    '@/lib/report-log-match': reportLogMatching,
    '@/lib/report-log-read': logReader,
    '@/lib/egd-completion': egd,
    '@/lib/egd-completion-storage': {
      legacyEgdImageHash: key => legacyPhotos ? legacyPhotos[key] : 'a'.repeat(64),
      readCurrentEgdImageHashes: async (_bucket, keys) => new Map(
        Array.from(keys, key => [key, currentPhotos ? currentPhotos[key] : 'a'.repeat(64)])),
    },
    '@/lib/report-learners': learners,
    '@/lib/egd-variation': loadTypeScript('../lib/egd-variation.ts'),
    xlsx: {
      read: () => ({ Sheets: { 'report format': {} } }),
      utils: { sheet_to_json: () => [['', '직위'], ['과정', '강의']] },
    },
    path,
    fs: { existsSync: () => true, readFileSync: () => Buffer.alloc(0) },
  });
  return route.POST({ json: async () => ({ categories, egdYear, includeRecipientEmails, includeBackupContext, hospitals }) });
}

test('only an administrator can request historical report recovery inputs, and credentials are excluded',async()=>{
  const additionalUsers=[{email:'other@example.test',name:'Other',hospital:'Test Hospital',position:'F1',합류일:'2027-05-01',createdAt:'2027-05-03T00:00:00Z',password:'private-credential','비밀번호':'other-private'}];
  const admin=await generateReport({additionalUsers,includeBackupContext:true});
  assert.equal(admin.status,200);assert.equal(admin.body.backupContext.schemaVersion,1);
  assert.doesNotMatch(JSON.stringify(admin.body.backupContext),/private-credential|other-private|비밀번호/);
  assert.ok(admin.body.backupContext.learners.some(row=>row.email==='other@example.test'));
  const joined=admin.body.backupContext.learners.find(row=>row.email==='other@example.test').joining;assert.equal(joined.manualDate,'2027-05-01');assert.equal(joined.registeredAt,'2027-05-03T00:00:00.000Z');assert.equal(admin.body.backupContext.joiningInfoVersion,1);
  const teacher=await generateReport({additionalUsers,includeBackupContext:true,isAdmin:false});
  assert.equal(teacher.status,200);assert.equal(Object.hasOwn(teacher.body,'backupContext'),false);
});

test('report generation never includes another institution for an instructor, even for forged or omitted selections', async () => {
  const additionalUsers = [{ email: 'outside@example.test', name: 'Outside Learner', hospital: 'Other Hospital', position: 'F1' }];
  const scope = { additionalUsers, isAdmin: false, includeRecipientEmails: true };
  for (const hospitals of [undefined, [], ['Test Hospital'], 'Other Hospital']) {
    const report = await generateReport({ ...scope, hospitals });
    assert.equal(report.status, 200);
    assert.deepEqual(Array.from(report.body.tableData[2]).slice(2), ['Learner']);
    assert.equal(Object.hasOwn(report.body, 'recipientEmails'), false);
  }
  for (const hospitals of [['Other Hospital'], ['Test Hospital', 'Other Hospital']]) {
    const reads = [];
    const denied = await generateReport({ ...scope, hospitals, reads });
    assert.equal(denied.status, 403);
    assert.equal(Object.hasOwn(denied.body, 'tableData'), false);
    assert.equal(reads.length, 0);
  }
  const admin = await generateReport({ additionalUsers, hospitals: ['Test Hospital','Other Hospital'], isAdmin: true });
  assert.equal(admin.status, 200);
  assert.deepEqual(new Set(Array.from(admin.body.tableData[2]).slice(2)), new Set(['Learner', 'Outside Learner']));
});

test('report institution choices are scoped to the verified instructor institution and all choices are available to administrators', async () => {
  const rows = [{ '병원':'Test Hospital','직위':'F1' },{ '병원명':'Other Hospital','직위':'F2' }];
  let access = { isAdmin:false, hospital:'Test Hospital' };
  const route = loadTypeScript('../app/api/instructor/filter-options/route.ts', {
    'next/server': { NextResponse },
    '@/lib/api-auth': { requireInstructor:async()=>access },
    '@/lib/firebase-admin': { getAdminDb:()=>({}) },
    '@/lib/report-learners': { getReportLearners:async()=>rows },
  });
  const teacher = await route.GET({});
  assert.equal(teacher.status,200);
  assert.deepEqual(Array.from(teacher.body.hospitals), ['Test Hospital']);
  access={ isAdmin:true,hospital:'' };
  const admin=await route.GET({});
  assert.deepEqual(Array.from(admin.body.hospitals), ['Other Hospital','Test Hospital']);
});
test('only an explicit administrator request includes the email column alignment for automation', async () => {
  const normal = await generateReport();
  const admin = await generateReport({includeRecipientEmails:true});
  const teacher = await generateReport({includeRecipientEmails:true,isAdmin:false});
  assert.equal(normal.status,200);assert.equal(admin.status,200);assert.equal(teacher.status,200);
  assert.equal(Object.hasOwn(normal.body,'recipientEmails'),false);
  assert.equal(Object.hasOwn(teacher.body,'recipientEmails'),false);
  assert.deepEqual(Array.from(admin.body.recipientEmails),['learner@example.test']);
  assert.deepEqual(JSON.stringify(admin.body.tableData),JSON.stringify(normal.body.tableData));
});

for (const step of ['log/', 'log_EGD_Lesion_Dx/', 'metadata', 'contents', 'watch times']) {
  test('report record read failure is visible and does not return a table: ' + step, async () => {
    const selected = step === 'log_EGD_Lesion_Dx/'
      ? { categories: ['EGD lesion Dx F1'], lectures: [{ category: 'EGD lesion Dx F1', title: 'F1_12월' }] }
      : step === 'watch times'
        ? { lectures: [{ category: 'Course A', title: 'Ordinary lesson', isVideo: true }] }
        : {};
    const response = await generateReport({ failAt: step, ...selected });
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

test('all video rows report their best saved percentage independently of early playback and submission logs', async () => {
  const general = watchTimeRules.GENERAL_VIDEO_REPORT_CATEGORY;
  const elapsed = watchTimeRules.ELAPSED_PLAYBACK_TRACKING_METHOD;
  const basic = 'Simulator Basic Course';
  const advanced = 'Simulator Advanced Course';
  const video = (videoTitle, category, watchedTime, sessionType = 'final', trackingMethod = elapsed) => ({
    videoTitle, category, watchedTime, duration: 100, sessionType, trackingMethod,
    videoUrl: 'https://sample.test/video.mp4',
  });
  const response = await generateReport({
    categories: [basic, advanced, 'EGD variation', 'Emergency EGD', 'EUS', 'PBL F2', general],
    lectures: [
      { category: basic, title: 'Sim' }, { category: basic, title: 'EMT' }, { category: basic, title: 'SHT' },
      { category: advanced, title: 'LHT' },
      { category: 'EGD variation', title: 'B2' },
      { category: 'EGD variation', title: 'P3' },
      { category: 'Emergency EGD', title: 'Dieulafoy_01' }, { category: 'EGD variation', title: 'A1' }, { category: 'EUS', title: 'EUS_basic' },
      { category: 'PBL F2', title: 'PBL_F2_01' },
    ],
    logTitles: ['Sim', 'EMT', 'A1', 'Dieulafoy_01', 'EUS_basic-Completed', 'PBL_F2_01-Completed'],
    contents: [
      { id: 'DocId', title: '일반 영상 A', downloadUrl: '/test.mp4' },
      { id: 'docid', title: '일반 영상 B', downloadUrl: '/test.mp4' },
    ],
    watchTimes: [
      video('1. Basic orientation', 'basic', 79.95),
      video('EMT Exemplary', 'basic', 80),
      video('SHT Orientation', 'basic', 40),
      { ...video('B2', 'EGD variation', 80, 'checking'), lastUpdated: { toDate: () => new Date() } },
      video('A1', 'EGD variation', 95, 'checking', 'current-time-v1'),
      video('Dieulafoy_01', 'Advanced course for F1', 79),
      video('DocId', general, 25), video('docid', general, 81),
    ],
  });
  assert.equal(response.status, 200);
  const rows = new Map(response.body.tableData.slice(3).map(([category, title, value]) => [category + ' / ' + title, value]));
  assert.equal(rows.get(basic + ' / Sim'), '79%');
  assert.equal(rows.get(basic + ' / EMT'), 'yes');
  assert.equal(rows.get(basic + ' / SHT'), 'no');
  assert.equal(rows.get(basic + ' / EMT Exemplary'), 'yes');
  assert.equal(rows.get(basic + ' / SHT Orientation'), '40%');
  assert.equal(rows.get(advanced + ' / LHT'), 'no');
  assert.equal(rows.get(advanced + ' / LHT Expert Demo'), '0%');
  assert.equal(rows.get('EGD variation / A1'), '0%');
  assert.equal(rows.get('EGD variation / B2'), 'yes');
  assert.equal(rows.get('EGD variation / T2'), '0%');
  assert.equal(rows.has('EGD variation / P3'), false);
  const reportRows = Array.from(response.body.tableData).slice(3);
  const variationRows = reportRows.filter(row => row[0] === 'EGD variation');
  const required = Array.from({ length: 20 }, (_, index) => String.fromCharCode(65 + index) + '1');
  const optional = ['B2', 'C2', 'D2', 'E2', 'E3', 'E4', 'F2', 'F3', 'H2', 'I2', 'J2', 'J3',
    'J4', 'J5', 'N2', 'N3', 'O2', 'O3', 'P2', 'Q2', 'Q3', 'R2', 'R3', 'T2'];
  assert.deepEqual(Array.from(variationRows, row => row[1]), [...required, ...optional]);
  const start = reportRows.findIndex(row => row[0] === 'EGD variation');
  assert.ok(reportRows.slice(start, start + 44).every(row => row[0] === 'EGD variation'));
  assert.equal(reportRows[start + 44][0], 'Emergency EGD');
  const b2Row = response.body.tableData.findIndex(row => row[0] === 'EGD variation' && row[1] === 'B2');
  assert.ok(response.body.recentlyChangedCells.some(([row, col]) => row === b2Row && col === 2));
  assert.equal(rows.get('Emergency EGD / Dieulafoy_01'), '79%');
  assert.equal(rows.get('EUS / EUS_basic'), '0%');
  assert.equal(rows.get('PBL F2 / PBL_F2_01'), 'yes');
  assert.equal(rows.get(general + ' / 일반 영상 A'), '25%');
  assert.equal(rows.get(general + ' / 일반 영상 B'), 'yes');
});

test('archival report replay preserves the original variation catalogue order', async () => {
  const response = await generateReport({
    categories: ['EGD variation', 'Course A'],
    lectures: [
      { category: 'EGD variation', title: 'B2' },
      { category: 'Course A', title: 'Ordinary lesson' },
      { category: 'EGD variation', title: 'A1' },
    ],
    includeBackupContext: true,
  });
  assert.equal(response.status, 200);
  const rows = Array.from(response.body.tableData).slice(3);
  assert.deepEqual(Array.from(rows.slice(0, 3), row => Array.from(row.slice(0, 2))), [
    ['EGD variation', 'B2'], ['Course A', 'Ordinary lesson'], ['EGD variation', 'A1'],
  ]);
  assert.equal(rows.filter(row => row[0] === 'EGD variation').length, 44);
  assert.ok(response.body.backupContext);
});

test('reports skip record sources that cannot affect the selected rows', async () => {
  const ordinaryReads = [];
  const ordinary = await generateReport({ reads: ordinaryReads, failAt: 'watch times' });
  assert.equal(ordinary.status, 200);
  assert.deepEqual(ordinaryReads, ['log/']);

  const egdReads = [];
  const egdReport = await generateReport({
    categories: ['EGD lesion Dx F1'],
    lectures: [{ category: 'EGD lesion Dx F1', title: 'F1_12월' }],
    reads: egdReads,
    failAt: 'log/',
  });
  assert.equal(egdReport.status, 200);
  assert.equal(egdReport.body.tableData[3][2], '1');
  assert.deepEqual(egdReads, ['log_EGD_Lesion_Dx/', 'log_EGD_Lesion_Dx/F1-Learner-F1_12월_sto_01']);

  const videoReads = [];
  const video = await generateReport({
    lectures: [{ category: 'Course A', title: 'Ordinary lesson', isVideo: true }],
    reads: videoReads,
    failAt: 'log/',
  });
  assert.equal(video.status, 200);
  assert.equal(video.body.tableData[3][2], '0%');
  assert.deepEqual(videoReads, ['watch times']);
});

test('recent report cells distinguish new completions, partial viewing, old completions and future timestamps', async () => {
  const category='Course A', old=new Date(Date.now()-3*86400000), recent=new Date(Date.now()-60000), future=new Date(Date.now()+3600000);
  const video=(videoTitle,watchedTime,at)=>({videoTitle,category,watchedTime,duration:100,lastUpdated:{toDate:()=>at}});
  const titles=['Partial','New completion','Old completion','Future evidence','Logged old completion'];
  const response=await generateReport({
    categories:[category],
    lectures:[...titles.map(title=>({category,title,isVideo:true})),{category,title:'Ordinary lesson'}],
    watchTimes:[
      video('Partial',40,recent),video('New completion',81,recent),video('Old completion',90,old),
      video('Old completion',95,recent),video('Future evidence',80,future),video('Logged old completion',90,recent),
    ],
    ordinaryLogs:[
      {name:'log/F1-Learner-Logged old completion',createdAt:old.toISOString(),text:'Email: learner@example.test\nEvidence Type: video-watch\nAction: Video 80% Completed\nCategory: Course A\nVideo Title: Logged old completion'},
      {name:'log/F1-Learner-Ordinary lesson',createdAt:recent.toISOString()},
    ],
  });
  assert.equal(response.status,200);
  const rows=response.body.tableData;
  const value=title=>rows.find(row=>row[1]===title)?.[2];
  assert.equal(value('Partial'),'40%');
  for(const title of [...titles.slice(1),'Ordinary lesson']) assert.equal(value(title),'yes');
  const recentTitles=Array.from(response.body.recentlyChangedCells,([row])=>rows[row][1]);
  assert.deepEqual(new Set(recentTitles),new Set(['New completion','Ordinary lesson']));
});

test('log reads reuse an unchanged generation and retry a log replaced during listing', async () => {
  let currentGeneration = '100';
  let currentText = 'Email: first@example.test';
  let downloads = 0;
  const name = 'log_EGD_Lesion_Dx/F1-Test-F1_12월_sto_01';
  const metadata = () => ({ generation: currentGeneration, timeCreated: '2026-12-06T01:00:00Z' });
  const listedFile = () => ({ name, metadata: metadata(), getMetadata: async () => [metadata()] });
  const bucket = {
    name: 'cache-test',
    file(path, { generation }) {
      assert.equal(path, name);
      return {
        async download() {
          downloads++;
          if (generation !== currentGeneration) throw Object.assign(new Error('Gone'), { code: 404 });
          return [Buffer.from(currentText)];
        },
      };
    },
  };
  const first = await logReader.readReportLogs(bucket, [listedFile()]);
  assert.equal(first[0].text, currentText);
  await logReader.readReportLogs(bucket, [listedFile()]);
  assert.equal(downloads, 1);

  currentGeneration = '101';
  const stale = listedFile();
  currentGeneration = '102';
  currentText = 'Email: second@example.test';
  const fresh = await logReader.readReportLogs(bucket, [stale]);
  assert.equal(fresh[0].text, currentText);
  assert.equal(downloads, 3);
  await logReader.readReportLogs(bucket, [listedFile()]);
  assert.equal(downloads, 3);
  assert.equal((await logReader.readReportLogs(bucket, [])).length, 0);
});

test('monthly EGD counts distinct completed cases by account across legacy names and new UID keys', async () => {
  const F1 = 'EGD lesion Dx F1', F2 = 'EGD lesion Dx F2';
  const prefix = egd.EGD_LOG_PREFIX;
  const first = 'learner@example.test', second = 'other@example.test';
  const ownerLog = (uid, level, image, email) => ({
    name: egd.getEgdCompletionPath(uid, egd.parseEgdCaseId(level, image)),
    text: 'Email: ' + email,
  });
  const response = await generateReport({
    categories: [F1, F2],
    lectures: [
      { category: F1, title: 'F1_4월' },
      { category: F1, title: 'F1_5월' },
      { category: F2, title: 'F2_4월' },
    ],
    additionalUsers: [{ email: second, name: 'Learner', position: 'F1', hospital: 'Test Hospital' }],
    accountUsers: [
      { uid: 'uid_1', email: first },
      { uid: 'uid-2', email: second },
      { uid: 'different-account', email: 'outside-report@example.test' },
      { uid: 'no-email-account' },
    ],
    retiredAccounts: {
      'retired_auth_identities/uid-removed-uid': { uid: 'removed-uid', email: first },
      'retired_auth_identities/uid-retired-outside': { uid: 'retired-outside', email: 'outside-report@example.test' },
    },
    lesionLogs: [
      { name: prefix + 'F1-Former Name-F1_04월_sto_01.png', text: 'Email: LEARNER@example.test' },
      { name: prefix + 'F2-Former Name-F1_4월_STO_01', text: 'Email: ' + first },
      { name: prefix + 'F1-Former Name-F1_4월_eso_02', text: 'Email: ' + first },
      { name: prefix + 'F1-Learner-F1_4월_eso_04', text: 'Name: Learner\nHospital: Test Hospital' },
      { name: prefix + 'F1-Learner-F1_5월_eso_01', text: 'Email: ' + first },
      ownerLog('uid_1', 'F1', '4월_sto_01', 'previous@example.test'),
      ownerLog('uid_1', 'F1', '4월_sto_03', 'previous@example.test'),
      ownerLog('uid-2', 'F1', '4월_sto_01', second),
      ownerLog('uid-2', 'F2', '4월_sto_01', second),
      ownerLog('different-account', 'F1', '4월_sto_09', first),
      ownerLog('retired-outside', 'F1', '4월_sto_10', first),
      ownerLog('no-email-account', 'F1', '4월_sto_11', first),
      ownerLog('removed-uid', 'F1', '4월_sto_01', first),
      ownerLog('removed-uid', 'F1', '4월_sto_06', first),
    ],
  });
  assert.equal(response.status, 200);
  const rows = new Map(response.body.tableData.slice(3).map(row => [row[1], Array.from(row.slice(2))]));
  assert.deepEqual(rows.get('F1_04월'), ['4', '1']);
  assert.deepEqual(rows.get('F1_05월'), ['1', '0']);
  assert.deepEqual(rows.get('F2_04월'), ['0', '1']);
});

test('reports retain distinct completed case codes after photo replacement or deletion', async () => {
  const category = 'EGD lesion Dx F1';
  const email = 'learner@example.test';
  const uid = 'photo-version-account';
  const make = (image, hash) => ({ name: egd.getEgdCompletionPath(uid, egd.parseEgdCaseId('F1', image), hash),
    text: 'Email: ' + email });
  const oldHash = 'a'.repeat(64), newHash = 'b'.repeat(64), unchanged = 'c'.repeat(64);
  const replaced = '4월_sto_01', same = '4월_sto_02', removed = '4월_sto_03';
  const fixture = {
    categories: [category],
    lectures: [{ category, title: 'F1_4월' }],
    accountUsers: [{ uid, email }],
    legacyPhotos: { ['F1_' + replaced]: oldHash, ['F1_' + same]: unchanged, ['F1_' + removed]: oldHash },
    currentPhotos: { ['F1_' + replaced]: newHash, ['F1_' + same]: unchanged },
    lesionLogs: [make(replaced), make(replaced, oldHash), make(same), make(removed)],
  };
  const count = result => {
    assert.equal(result.status, 200);
    return result.body.tableData[3][2];
  };
  assert.equal(count(await generateReport(fixture)), '3');
  assert.equal(count(await generateReport({ ...fixture,
    lesionLogs: [...fixture.lesionLogs, make(replaced, newHash), make(same, unchanged)] })), '3');
});

test('EGD case counts survive Auth re-registration under the same email without a saved UID mapping', async () => {
  const category = 'EGD lesion Dx F1';
  const email = 'learner@example.test';
  const formerUid = 'former-uid';
  const currentUid = 'new-uid';
  const ownerLog = (uid, image, text) => ({
    name: egd.getEgdCompletionPath(uid, egd.parseEgdCaseId('F1', image)),
    text,
  });
  const lesionLogs = [
    ownerLog(formerUid, '4월_sto_01', 'Email: LEARNER@example.test  '),
    ownerLog(formerUid, '4월_eso_02', 'Email: ' + email),
    ownerLog(formerUid, '5월_sto_01', 'Email: ' + email),
    ownerLog('unresolved-uid', '4월_eso_09', 'Name: Learner\nHospital: Test Hospital'),
  ];
  const fixture = {
    categories: [category],
    lectures: [{ category, title: 'F1_4월' }, { category, title: 'F1_5월' }],
  };
  const before = await generateReport({ ...fixture, lesionLogs, accountUsers: [{ uid: formerUid, email }] });
  const after = await generateReport({ ...fixture, lesionLogs, accountUsers: [{ uid: currentUid, email }] });
  const repeated = await generateReport({
    ...fixture,
    lesionLogs: [...lesionLogs, ownerLog(currentUid, '04월_STO_01', 'Email: ' + email)],
    accountUsers: [{ uid: currentUid, email }],
  });
  const counts = response => {
    assert.equal(response.status, 200);
    return Object.fromEntries(response.body.tableData.slice(3).map(row => [row[1], row[2]]));
  };
  assert.deepEqual(counts(before), { 'F1_04월': '2', 'F1_05월': '1' });
  assert.deepEqual(counts(after), counts(before));
  assert.deepEqual(counts(repeated), counts(before));
});

test('Basic orientation retains an older 80 percent and a legacy EMT-L pass counts on the EMT row', async () => {
  const basic = 'Simulator Basic Course';
  const response = await generateReport({
    categories: [basic],
    lectures: [
      { category: basic, title: 'Sim' },
      { category: basic, title: 'EMT' },
      { category: basic, title: 'EMT-L' },
    ],
    watchTimes: [
      { videoUrl: 'https://sample.test/simulation_center_orientation.mp4?token=old', category: 'basic', duration: 100, watchedTime: 80 },
      { videoTitle: '1. Basic orientation', category: 'basic', duration: 100, watchedTime: 23 },
    ],
    ordinaryLogs: [
      { name: 'log/F1-Old Name-EMT-L', text: 'Email: learner@example.test\nResult: Pass' },
      { name: 'log/F1-Learner-retry-EMT-L', text: 'Email: learner@example.test\nItem: EMT-L\nResult: Fail' },
    ],
  });
  assert.equal(response.status, 200);
  const byTitle = new Map(response.body.tableData.slice(3).map(row => [row[1], row[2]]));
  assert.equal(byTitle.get('Sim'), 'yes');
  assert.equal(byTitle.has('EMT-L'), false);
  assert.equal(byTitle.get('EMT'), 'yes');
  assert.equal(response.body.tableData.filter(row => row[1] === 'EMT').length, 1);
});

test('the report includes a learner present only in the older profile collection', async () => {
  const response = await generateReport({
    legacyUsers: [{ email: 'learner@example.test', name: 'Old profile', hospital: 'Different hospital', position: 'F2' },
      { email: 'legacy@example.test', name: 'Legacy learner', hospital: 'Test Hospital', position: 'F1' }],
    ordinaryLogs: [{ name: 'log/F1-Previous Name-Ordinary lesson', text: 'Email: legacy@example.test' }],
  });
  assert.equal(response.status, 200);
  assert.deepEqual(Array.from(response.body.tableData[2].slice(2)), ['Learner', 'Legacy learner']);
  assert.deepEqual(Array.from(response.body.tableData[3].slice(2)), ['no', 'yes']);
});

test('EMT shows a verified EMT-L analysis pass without a completion log for the same account', async () => {
  const basic = 'Simulator Basic Course';
  const recent = new Date(Date.now() - 1000).toISOString();
  const reads = [];
  const response = await generateReport({
    categories: [basic],
    lectures: [{ category: basic, title: 'EMT' }, { category: basic, title: 'SHT' }],
    additionalUsers: [{ email: 'other@example.test', name: 'Other Learner', hospital: 'Test Hospital', position: 'F1' }],
    includeLogs: false,
    reads,
    emtJobs: [
      { version: 'EMT-L', userEmail: ' LEARNER@EXAMPLE.TEST ', result: { analysisPassed: true }, completedAt: recent },
      { version: 'EMT-L', userEmail: 'learner@example.test', result: { analysisPassed: false }, completedAt: recent },
      { version: 'EMT-L', userEmail: 'learner@example.test', result: { analysisPassed: true } },
      { version: 'EMT-L', userEmail: 'other@example.test', result: { analysisPassed: false }, completedAt: recent },
      { version: 'EMT-L', userEmail: 'other@example.test', status: 'processing' },
      { version: 'EMT', userEmail: 'other@example.test', result: { analysisPassed: true }, completedAt: recent },
    ],
  });

  assert.equal(response.status, 200);
  assert.deepEqual(Array.from(response.body.tableData[3]), [basic, 'EMT', 'yes', 'no']);
  assert.deepEqual(Array.from(response.body.tableData[4]), [basic, 'SHT', 'no', 'no']);
  assert.equal(JSON.stringify(response.body.recentlyChangedCells), '[[3,2]]');
  assert.equal(reads.filter(read => read === 'EMT-L passes').length, 1);
});

test('an EMT-L history query failure is visible when a report needs the EMT assessment', async () => {
  const basic = 'Simulator Basic Course';
  const response = await generateReport({
    categories: [basic],
    lectures: [{ category: basic, title: 'EMT' }],
    failAt: 'EMT-L passes',
  });
  assert.equal(response.status, 503);
  assert.equal(response.body.success, false);
  assert.equal(Object.hasOwn(response.body, 'tableData'), false);
});

test('a shared EMT pass from the light version is credited, and a failed attempt alone is incomplete', async () => {
  const basic = 'Simulator Basic Course';
  for (const [result, expected] of [['Pass', 'yes'], ['Fail', 'no']]) {
    const response = await generateReport({
      categories: [basic],
      lectures: [{ category: basic, title: 'EMT-L', isVideo: true }],
      ordinaryLogs: [
        { name: 'log/F1-Learner-EMT', text: 'Email: learner@example.test\nVersion: EMT-L\nResult: ' + result },
      ],
    });
    assert.equal(response.status, 200);
    assert.deepEqual(Array.from(response.body.tableData[3]), [basic, 'EMT', expected]);
    assert.equal(response.body.tableData.some(row => row[1] === 'EMT-L'), false);
  }
});


test('F1 and F2 retain 20 and 25 completed cases after deleting all training photos and old catalogue rows', async () => {
  const categories = ['EGD lesion Dx F1', 'EGD lesion Dx F2'];
  const email = 'learner@example.test', uid = 'yearly-account';
  const lesson = (level, month, i) => ({
    name: egd.getEgdCompletionPath(uid, egd.parseEgdCaseId(level, month + '월_sto_' + i), 'a'.repeat(64), 2026),
    text: 'Email: ' + email,
  });
  const lesionLogs = ['F1', 'F2'].flatMap(level => [
    ...Array.from({ length: 20 }, (_, i) => lesson(level, 2, i + 1)),
    ...Array.from({ length: 25 }, (_, i) => lesson(level, 3, i + 1)),
  ]);
  const fixture = { categories, egdYear: 2026, accountUsers: [{ uid, email }],
    lesionLogs: [...lesionLogs, lesionLogs[0]], currentPhotos: {} };
  const counts = response => {
    assert.equal(response.status, 200);
    return Object.fromEntries(response.body.tableData.slice(3).map(row => [row[1], row[2]]));
  };
  assert.deepEqual(counts(await generateReport({ ...fixture,
    lectures: categories.flatMap(category => [2,3].map(month => ({ category, title: month + '월' }))),
  })), { '02월': '20', '03월': '25' });
  assert.deepEqual(counts(await generateReport({ ...fixture, lectures: [] })), {
    'F1_02월': '20', 'F1_03월': '25', 'F2_02월': '20', 'F2_03월': '25',
  });
});

test('the same training cycle keeps F1 and F2 cases across January 1 and the 13th/14th course months', async () => {
  const categories = ['EGD lesion Dx F1', 'EGD lesion Dx F2'];
  const email = 'learner@example.test', uid = 'cycle-account';
  const logs = ['F1','F2'].flatMap(level => [
    { name: egd.getEgdCompletionPath(uid, egd.parseEgdCaseId(level, '12월_sto_01'), 'a'.repeat(64)),
      text: 'Email: ' + email + '\nTimestamp: 2026-12-20T00:00:00Z' },
    { name: egd.getEgdCompletionPath(uid, egd.parseEgdCaseId(level, '13월_sto_01'), 'b'.repeat(64)),
      text: 'Email: ' + email + '\nTimestamp: 2027-01-20T00:00:00Z' },
    { name: egd.getEgdCompletionPath(uid, egd.parseEgdCaseId(level, '14월_sto_01'), 'c'.repeat(64)),
      text: 'Email: ' + email + '\nTimestamp: 2027-02-10T00:00:00Z' },
  ]);
  const response = await generateReport({ categories, lectures: [], lesionLogs: logs,
    accountUsers: [{ uid,email }], egdYear: 2027, currentPhotos: {} });
  assert.equal(response.status, 200);
  const counts = Object.fromEntries(response.body.tableData.slice(3).map(row => [row[1],row[2]]));
  assert.deepEqual(counts, {'F1_12월':'1','F1_13월':'1','F1_14월':'1','F2_12월':'1','F2_13월':'1','F2_14월':'1'});
  assert.equal(Object.hasOwn(response.body, 'egdYear'), false);
});

test('a leftover calendar-year request cannot hide active-cycle legacy completions', async () => {
  const category = 'EGD lesion Dx F2';
  const lesionLogs = [2026,2027].map((year,index) => ({
    name: 'log_EGD_Lesion_Dx/F2-Learner-F2_13월_sto_0' + (index+1),
    text: 'Email: learner@example.test\nTimestamp: ' + year + '-01-10T00:00:00Z',
  }));
  for (const year of [2026,2027]) {
    const response = await generateReport({ categories:[category], lectures:[{category,title:'F2_13월'}], lesionLogs, egdYear:year });
    assert.equal(response.status,200);
    assert.equal(response.body.tableData[3][2],'2');
  }
});
