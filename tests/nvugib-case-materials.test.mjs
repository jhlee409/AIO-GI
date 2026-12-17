import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { NextRequest, NextResponse } from 'next/server.js';
import { HEMOSTASIS_CASE_VIDEO_TITLES } from '../lib/report-watch-time.ts';
import { NVUGIB_OVERVIEW_LECTURES } from '../lib/nvugib-materials.ts';

function route({ authenticated = true, missing = [] } = {}) {
    const accesses = [];
    const source = fs.readFileSync(new URL('../app/api/nvugib-case/route.ts', import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const exports = {};
    const mammoth = {
        images: { imgElement: handler => handler },
        convertToHtml: async ({ buffer }) => ({ value: buffer.toString() }),
    };
    const imports = {
        'next/server': { NextResponse },
        'mammoth': { default: mammoth },
        '@/lib/api-auth': { requireUser: async () => authenticated ? { uid: 'test' } : NextResponse.json({}, { status: 401 }) },
        '@/lib/firebase-admin': { getAdminStorage: () => ({ bucket: () => ({ file: path => {
            accesses.push(path);
            return {
                exists: async () => [!missing.some(suffix => path.endsWith(suffix))],
                download: async () => [Buffer.from('case question')],
                getSignedUrl: async ({ action }) => { assert.equal(action, 'read'); return ['signed:' + path]; },
            };
        } }) }) },
        '@/lib/report-watch-time': { HEMOSTASIS_CASE_VIDEO_TITLES },
        '@/lib/nvugib-materials': { NVUGIB_OVERVIEW_LECTURES },
        '@/lib/egd-rich-document-server': { htmlToRichContent: html => [{ text: html }], safeRasterDataUrl: value => value },
    };
    vm.runInNewContext(compiled, { exports, console, Buffer, require: name => {
        assert.ok(Object.hasOwn(imports, name), name);
        return imports[name];
    } });
    return { GET: exports.GET, accesses };
}

const request = name => new NextRequest('http://localhost/api/nvugib-case?case=' + encodeURIComponent(name));

test('all 16 NVUGIB cases load their same-name DOCX, prevideo and main video from the allowed storage folder', async () => {
    assert.equal(HEMOSTASIS_CASE_VIDEO_TITLES.length, 16);
    for (const name of HEMOSTASIS_CASE_VIDEO_TITLES) {
        const { GET, accesses } = route();
        const response = await GET(request(name));
        assert.equal(response.status, 200);
        const data = await response.json();
        const base = 'EGD_Hemostasis_training/cases/' + name;
        assert.deepEqual(accesses, [base + '.docx', base + '_prevideo.mp4', base + '.mp4']);
        assert.deepEqual(data, {
            content: [{ text: 'case question' }],
            previewUrl: 'signed:' + base + '_prevideo.mp4',
            videoUrl: 'signed:' + base + '.mp4',
        });
        assert.match(response.headers.get('cache-control'), /no-store/);
    }
});

test('NVUGIB materials reject unauthorized or unknown cases and report missing documents or videos', async () => {
    const denied = route({ authenticated: false });
    assert.equal((await denied.GET(request('ESD_ulcer_01'))).status, 401);
    assert.equal(denied.accesses.length, 0);
    const invalid = route();
    assert.equal((await invalid.GET(request('../lecture/secret'))).status, 400);
    assert.equal(invalid.accesses.length, 0);
    for (const missing of ['.docx', '_prevideo.mp4', 'ESD_ulcer_01.mp4']) {
        const fixture = route({ missing: [missing] });
        const response = await fixture.GET(request('ESD_ulcer_01'));
        assert.equal(response.status, 404);
        assert.match((await response.json()).error, /찾을 수 없습니다/);
    }
});


const lectureRequest = id => new NextRequest('http://localhost/api/nvugib-case?lecture=' + encodeURIComponent(id));

test('overview requires its own intro while the fundamentals lecture can start with only its confirmed main video', async () => {
    assert.equal(NVUGIB_OVERVIEW_LECTURES.length, 2);
    for (const lecture of NVUGIB_OVERVIEW_LECTURES) {
        const fixture = route({ missing: lecture.requiresIntro ? [] : ['.docx', '_prevideo.mp4'] });
        const response = await fixture.GET(lectureRequest(lecture.id));
        assert.equal(response.status, 200);
        const base = 'EGD_Hemostasis_training/lecture/' + lecture.id;
        assert.deepEqual(fixture.accesses, [base + '.docx', base + '_prevideo.mp4', base + '.mp4']);
        const materials = await response.json();
        assert.equal(materials.videoUrl, 'signed:' + base + '.mp4');
        assert.equal(materials.previewUrl, lecture.requiresIntro ? 'signed:' + base + '_prevideo.mp4' : null);
        assert.deepEqual(materials.content, lecture.requiresIntro ? [{ text: 'case question' }] : []);
        const missingMain = route({ missing: [lecture.id + '.mp4'] });
        assert.equal((await missingMain.GET(lectureRequest(lecture.id))).status, 404);
    }
    const fundamentalsWithDocument = route({ missing: ['_prevideo.mp4'] });
    const contentResponse = await fundamentalsWithDocument.GET(lectureRequest('Fundamentals_of_NVUGIB_Management'));
    assert.equal(contentResponse.status, 200);
    assert.deepEqual(await contentResponse.json(), {
        content: [{ text: 'case question' }],
        previewUrl: null,
        videoUrl: 'signed:EGD_Hemostasis_training/lecture/Fundamentals_of_NVUGIB_Management.mp4',
    });
    const incompleteOverview = route({ missing: ['.docx'] });
    assert.equal((await incompleteOverview.GET(lectureRequest('NVUGIB_overview'))).status, 404);
    const invalid = route();
    assert.equal((await invalid.GET(lectureRequest('../cases/ESD_ulcer_01'))).status, 400);
    assert.equal((await invalid.GET(new NextRequest('http://localhost/api/nvugib-case?case=ESD_ulcer_01&lecture=NVUGIB_overview'))).status, 400);
    assert.equal(invalid.accesses.length, 0);
});
