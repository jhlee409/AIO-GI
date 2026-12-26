import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

function loadTypeScript(file, dependencies = {}) {
  const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const module = { exports: {} };
  vm.runInNewContext(compiled.outputText, {
    exports: module.exports,
    module,
    URL,
    require: id => {
      if (id in dependencies) return dependencies[id];
      throw new Error(`Unexpected import: ${id}`);
    },
  });
  return module.exports;
}

test('course downloads accept lecture media but reject submissions and unrelated objects', () => {
  const { isCourseVideoPath, COURSE_DOWNLOAD_PATHS } = loadTypeScript('../lib/course-storage-access.ts');
  assert.equal(isCourseVideoPath('Lectures/lesson.mp4'), true);
  assert.equal(isCourseVideoPath('EGD_Hemostasis_training/cases/case.mp4'), true);
  assert.equal(isCourseVideoPath('Simulator_training/EMT/EMT_result/person-EMT-123.mp4'), false);
  assert.equal(isCourseVideoPath('Simulator_training/EMT/EMT_visualization/frame.mp4'), false);
  assert.equal(isCourseVideoPath('Lectures/../secret/file.mp4'), false);
  assert.equal(isCourseVideoPath('secret/user-record.mp4'), false);
  assert.equal(COURSE_DOWNLOAD_PATHS.has('secret/user-record.xlsx'), false);
});

test('new object metadata requires issued owner identity, exact object and generation',async()=>{
  const {matchesUploadObject}=await import('../lib/private-upload.ts');
  const path='Simulator_training/MT/MT_result/F1-Kim-MT-123.mp4';
  const record={id:'0'.repeat(32),ownerUid:'owner',ownerEmail:'owner@example.test',scope:'MT',path,size:50,contentType:'video/mp4',generation:'42'};
  const meta={name:path,size:'50',contentType:'video/mp4',generation:'42',metadata:{aioUploadId:record.id,aioOwnerUid:'owner',aioOwnerEmail:record.ownerEmail,aioScope:'MT'}};
  assert.equal(matchesUploadObject(record,meta),true);
  for(const invalid of [{...meta,name:path.replace('MT_result','SHT_result')},{...meta,generation:'43'},{...meta,size:'51'},
    {...meta,metadata:{...meta.metadata,aioOwnerUid:'other'}},{...meta,metadata:{...meta.metadata,aioUploadId:'1'.repeat(32)}}])assert.equal(matchesUploadObject(record,invalid),false);
});

test('video URL route checks identity before Storage and keeps course files private', async () => {
  class NextResponse {
    constructor(body, status = 200) { this.body = body; this.status = status; }
    static json(body, options = {}) { return new NextResponse(body, options.status); }
  }
  const policy = loadTypeScript('../lib/course-storage-access.ts');
  let storageCalls = 0;
  let publicCalls = 0;
  const dependencies = {
    'next/server': { NextResponse },
    '@/lib/firebase-admin': {
      getAdminStorage: () => {
        storageCalls++;
        return { bucket: () => ({ file: () => ({
          exists: async () => [true],
          getSignedUrl: async () => ['https://signed.example/video'],
          makePublic: async () => { publicCalls++; },
        }) }) };
      },
    },
    '@/lib/course-storage-access': policy,
  };
  const request = path => ({ nextUrl: { searchParams: new URLSearchParams({ path }) } });

  dependencies['@/lib/api-auth'] = {
    withTrainingCycleWrite: action => action(), requireUser: async () => NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
  };
  let route = loadTypeScript('../app/api/video-url/route.ts', dependencies);
  assert.equal((await route.GET(request('Lectures/lesson.mp4'))).status, 401);
  assert.equal(storageCalls, 0);

  dependencies['@/lib/api-auth'] = { withTrainingCycleWrite: action => action(), requireUser: async () => ({ email: 'student@example.com' }) };
  route = loadTypeScript('../app/api/video-url/route.ts', dependencies);
  assert.equal((await route.GET(request('secret/user.mp4'))).status, 403);
  assert.equal(storageCalls, 0);
  assert.equal((await route.GET(request('Lectures/lesson.mp4'))).body.url, 'https://signed.example/video');
  assert.equal(publicCalls, 0);
});
