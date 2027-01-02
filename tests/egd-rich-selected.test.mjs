import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { egdParagraphIndentTwips, safeDocumentLink } from '../lib/egd-rich-document.ts';
import { egdDocxIndentationOptions, htmlToRichContent, safeRasterDataUrl } from '../lib/egd-rich-document-server.ts';
import { SELECTED_IMAGE_ANNOTATION_PART, extractSelectedImageAnnotation, readSelectedImageAnnotation, verifySelectedImageAnnotation } from '../lib/egd-selected-image.ts';
import { prepareAnswerMarkers } from '../lib/egd-answer-marker-server.ts';
import * as rules from '../lib/egd-f1-pilot.ts';

const require = createRequire(import.meta.url);
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const image = Buffer.from(png.split(',')[1], 'base64');
const digest = createHash('sha256').update(image).digest('hex');
const mark = { id: 'imported', kind: 'line', strokeWidth: 3, points: [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.7 }] };
const annotation = { schemaVersion: 1, imageSha256: digest, shapes: [mark] };

function loadTs(relative, imports, globals = {}) {
    const source = fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    } });
    const exports = {};
    vm.runInNewContext(outputText, { exports, URL, URLSearchParams, Buffer, ...globals,
        require: name => Object.hasOwn(imports, name) ? imports[name] : require(name),
        console: { error() {}, warn() {}, log() {} } });
    return exports;
}
const RichDocument = loadTs('../app/(public)/courses/[category]/components/EgdRichDocument.tsx', {
    '@/lib/egd-rich-document': { egdParagraphIndentTwips, safeDocumentLink },
}).default;
const renderRich = html => renderToStaticMarkup(React.createElement(RichDocument, { content: htmlToRichContent(html), fallback: 'legacy' }));

test('rich document preserves table cells, formatting, embedded raster images and usable safe links', () => {
    const html = renderRich(`<p><strong>질문</strong> <em>정답</em></p><table><tr><th colspan="2">진단</th></tr><tr><td>A</td><td>B</td></tr></table><p><a href="https://example.test/reference?a=1&amp;b=2">참고</a><img src="${png}" alt="그림"></p>`);
    assert.match(html, /<table/);
    assert.match(html, /colSpan="2"/i);
    assert.match(html, /<strong>질문<\/strong>/);
    assert.match(html, /target="_blank" rel="noopener noreferrer"/);
    assert.match(html, /href="https:\/\/example.test\/reference\?a=1&amp;b=2"/);
    assert.match(html, /src="data:image\/png;base64,/);
});

test('active HTML, external tracking images, event handlers, CSS, SVG and unsafe URLs are never rendered', () => {
    const html = renderRich('<script>alert(1)</script><style>body{display:none}</style><iframe src="https://tracker.test"></iframe><svg><a href="https://tracker.test">svg</a></svg><img src="https://tracker.test/pixel" onerror="alert(1)"><img src="data:image/svg+xml;base64,PHN2Zz4=">' +
        '<p onclick="alert(1)" style="background:url(https://tracker.test)">safe <a href="java&#x73;cript:alert(1)">bad</a><a href="data:text/html,hello">bad2</a><a href="file:///C:/secret">bad3</a></p>');
    assert.doesNotMatch(html, /script|iframe|tracker|onerror|onclick|style=|svg|javascript:|data:text|file:/i);
    assert.match(html, /safe badbad2bad3/);
});

test('DOCX direct paragraph indents survive Mammoth, the inert model and React rendering', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    const paragraph = (label, indent, attribute = 'left') => `<w:p>${indent === null ? '' : `<w:pPr><w:ind w:${attribute}="${indent}"/></w:pPr>`}<w:r><w:rPr><w:b/></w:rPr><w:t>${label}</w:t></w:r></w:p>`;
    zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        paragraph('지식', null) + paragraph('1. 기본', 440) + paragraph('1) 하위', 880) + paragraph('(1) 하위', 1320) + paragraph('- 하위', 1760) +
        paragraph('2) 다른 방향 속성', 935, 'start') + paragraph('음수', -440) + paragraph('과도한 값', 99999) + '</w:body></w:document>');
    const original = await zip.generateAsync({ type: 'nodebuffer' });
    const before = createHash('sha256').update(original).digest('hex');
    const converted = await mammoth.convertToHtml({ buffer: original }, egdDocxIndentationOptions());
    const model = htmlToRichContent(converted.value);
    assert.deepEqual(model.map(p => p.paragraphIndentTwips), [undefined, 440, 880, 1320, 1760, 935, undefined, undefined]);
    const html = renderToStaticMarkup(React.createElement(RichDocument, { content: model, fallback: '' }));
    assert.match(html, /margin-inline-start:min\(29\.33px, 50%\)/);
    assert.match(html, /margin-inline-start:min\(58\.67px, 50%\)/);
    assert.match(html, /margin-inline-start:min\(88px, 50%\)/);
    assert.match(html, /margin-inline-start:min\(117\.33px, 50%\)/);
    assert.match(html, /<strong>1\) 하위<\/strong>/);
    assert.equal(createHash('sha256').update(original).digest('hex'), before);
});

test('indent model rejects arbitrary CSS and invalid sizes, and leaves actual list markup intact', () => {
    const html = renderRich('<p class="egd-indent-880" style="background:url(https://tracker.test)">nested</p><p class="egd-indent-9999">oversize</p><p class="egd-indent-1 other">invalid</p><ol><li>numbered</li></ol>');
    assert.match(html, /margin-inline-start:min\(58\.67px, 50%\)/);
    assert.equal((html.match(/margin-inline-start/g) ?? []).length, 1);
    assert.doesNotMatch(html, /tracker|background|9999/);
    assert.match(html, /<ol[^>]*><li>numbered<\/li><\/ol>/);
});

test('malformed HTML is parsed with HTML5 rules before the fixed tag model is emitted', () => {
    const html = renderRich('<table><tr><td><img src=x onerror=alert(1)><p title="<script>">text</table><a href="jav&#9;ascript:alert(1)">link</a>');
    assert.match(html, /<table/);
    assert.match(html, /text/);
    assert.doesNotMatch(html, /onerror|script|href=|<img/i);
});

test('raster data accepts real signatures and rejects MIME spoofing and remote resources', () => {
    assert.equal(safeRasterDataUrl(png), png);
    assert.equal(safeRasterDataUrl('data:image/png;base64,' + Buffer.from('<svg onload="alert(1)">').toString('base64')), null);
    for (const value of ['https://example.test/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/jpeg;base64,aaaa']) assert.equal(safeRasterDataUrl(value), null);
    for (const value of ['javascript:alert(1)', 'data:text/html,hi', 'https://user:secret@example.test', 'https://example.test/\n']) assert.equal(safeDocumentLink(value), null);
    assert.equal(safeDocumentLink('mailto:educator@example.test'), 'mailto:educator@example.test');
});

test('legacy text remains escaped and visible if the server has no rich-content field', () => {
    const html = renderToStaticMarkup(React.createElement(RichDocument, { content: null, fallback: '<script>legacy</script>\n질문' }));
    assert.match(html, /&lt;script&gt;legacy&lt;\/script&gt;/);
    assert.doesNotMatch(html, /<script>/);
});

test('custom DOCX part reads only valid normalized shapes and preserves explicit clearing', async () => {
    const zip = new JSZip();
    zip.file(SELECTED_IMAGE_ANNOTATION_PART, JSON.stringify(annotation));
    const docx = await zip.generateAsync({ type: 'nodebuffer' });
    assert.deepEqual((await extractSelectedImageAnnotation(docx)).annotation, annotation);
    assert.deepEqual(readSelectedImageAnnotation({ ...annotation, shapes: [] }).shapes, []);
    for (const bad of [null, { ...annotation, schemaVersion: 2 }, { ...annotation, imageSha256: 'client-claim' },
        { ...annotation, shapes: [mark, mark] }, { ...annotation, shapes: [{ ...mark, strokeWidth: 999 }] }]) {
        assert.equal(readSelectedImageAnnotation(bad), null);
    }
    zip.file(SELECTED_IMAGE_ANNOTATION_PART, '{invalid');
    const invalid = await extractSelectedImageAnnotation(await zip.generateAsync({ type: 'nodebuffer' }));
    assert.equal(invalid.annotation, null);
    assert.ok(invalid.warning);
    assert.deepEqual(await extractSelectedImageAnnotation(await new JSZip().generateAsync({ type: 'nodebuffer' })), { annotation: null });
});

test('DOCX marker color is preserved and rendered while legacy and invalid colors stay safe', async () => {
    const colored = { ...mark, color: '#00c8ff' };
    const zip = new JSZip();
    zip.file(SELECTED_IMAGE_ANNOTATION_PART, JSON.stringify({ ...annotation, shapes: [colored] }));
    assert.deepEqual((await extractSelectedImageAnnotation(await zip.generateAsync({ type: 'nodebuffer' }))).annotation.shapes, [colored]);
    for (const color of [null, '#abc', '#123456\n', 'url(https://example.test)', 123]) {
        assert.equal(readSelectedImageAnnotation({ ...annotation, shapes: [{ ...mark, color }] }), null);
    }
    const Drawing = loadTs('../app/(public)/courses/[category]/components/EgdF1PilotDrawing.tsx', {
        '@/lib/egd-f1-pilot': rules,
    }).default;
    const render = value => renderToStaticMarkup(React.createElement(Drawing, { mark: value, width: 500, height: 400 }));
    assert.match(render(colored), /stroke="#00c8ff"/);
    assert.match(render(mark), /stroke="#ef4444"/);
    assert.match(render({ ...mark, color: 'url(https://example.test)' }), /stroke="#ef4444"/);
});

test('F1 and F2 imported geometry is bound to actual immutable Storage bytes, never filename alone', async () => {
    const calls = [];
    const bucket = { name: 'synthetic-rich-doc-bucket', file(path, options) {
        calls.push({ path, options });
        return { createReadStream: () => Readable.from([image]) };
    } };
    for (const version of ['F1', 'F2']) {
        assert.equal(await verifySelectedImageAnnotation(bucket, version, '4월_case', '321:4월_case.png', annotation), true);
        assert.equal(await verifySelectedImageAnnotation(bucket, version, '4월_case', '321:4월_case.png', { ...annotation, imageSha256: 'a'.repeat(64) }), false);
    }
    assert.deepEqual(calls.map(call => call.path), ['EGD_Dx_training/04월/F1/images/4월_case.png', 'EGD_Dx_training/04월/F2/images/4월_case.png']);
    assert.ok(calls.every(call => call.options.generation === '321'));
    assert.equal(await verifySelectedImageAnnotation(bucket, 'F1', '4월_case', '321:other.png', annotation), false);
    assert.equal(await verifySelectedImageAnnotation(bucket, 'F1', '4월_case', null, annotation), false);
});

test('a failed image verification is not cached as a successful identity', async () => {
    let tries = 0;
    const bucket = { name: 'retry-rich-doc', file: () => ({ createReadStream() {
        if (++tries === 1) throw new Error('synthetic unavailable');
        return Readable.from([image]);
    } }) };
    await assert.rejects(verifySelectedImageAnnotation(bucket, 'F2', '4월_case', '999:4월_case.png', annotation));
    assert.equal(await verifySelectedImageAnnotation(bucket, 'F2', '4월_case', '999:4월_case.png', annotation), true);
});

function interactive(relative, props, imports = {}, globals = {}) {
    const states = [];
    let cursor = 0;
    const hooks = { ...React, useId: () => 'fixture-question', useState(initial) {
        const index = cursor++;
        if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
        return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    }, useEffect() {} };
    const Component = loadTs(relative, { react: hooks, ...imports }, globals).default;
    function tree() { cursor = 0; return Component(props); }
    function walk(node, predicate) {
        if (!node || typeof node !== 'object') return null;
        if (predicate(node)) return node;
        for (const child of React.Children.toArray(node.props?.children)) {
            const found = walk(child, predicate);
            if (found) return found;
        }
        return null;
    }
    return {
        render: () => renderToStaticMarkup(tree()),
        find: predicate => walk(tree(), predicate),
    };
}

test('F1 and F2 start with question marks visible and toggle them from the upper left', () => {
    const base = '../app/(public)/courses/[category]/components/';
    const toggleModule = loadTs(base + 'EgdImageDisplayToggle.tsx', {});
    const layout = fs.readFileSync(new URL(base + '../page.tsx', import.meta.url), 'utf8');
    const parsed = ts.createSourceFile('page.tsx', layout, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    assert.deepEqual(parsed.parseDiagnostics.map(diagnostic => diagnostic.messageText), []);
    assert.doesNotMatch(layout, /EgdF1PilotViewer/);
    assert.equal((layout.match(/answerOpened=\{showEgdDxInstruction2(?:F2)?\}/g) ?? []).length, 2);
    assert.doesNotMatch(layout, /base\.slice\(-6\)/);
    const viewers = [...layout.matchAll(/<EgdSelectedImageViewer\b[^>]*\/>/g)];
    assert.equal(viewers.length, 2);
    for (const [index, entry] of viewers.entries()) {
        assert.doesNotMatch(entry[0], /onEnlarge=/);
        const props = { imageName: index === 0 ? 'F1 case' : 'F2 case', imageUrl: '/clean.png', annotation: null };
        const app = interactive(base + 'EgdSelectedImageViewer.tsx', props, {
            'react-dom': { createPortal: children => children },
            '@/lib/egd-f1-pilot': rules,
            './EgdF1PilotDrawing': { default: ({ mark }) => React.createElement('g', { 'data-test-mark': mark.id }) },
            './EgdImageDisplayToggle': toggleModule,
        }, {
            DOMPoint: class { constructor(x, y) { this.x = x; this.y = y; } matrixTransform() { return this; } },
            document: { body: {} },
            window: { innerWidth: 900, innerHeight: 800 },
        });
        const originalImage = app.find(node => node.type === require('next/image').default);
        assert.equal(originalImage.props.src, '/clean.png');
        assert.equal(originalImage.props.unoptimized, true);
        assert.equal(originalImage.props.loading, 'eager');
        originalImage.props.onLoad({ currentTarget: { naturalWidth: 800, naturalHeight: 600 } });
        const pending = app.render();
        assert.match(pending, /aria-pressed="false"[^>]*disabled=""[^>]*>마커 보이기</);
        assert.doesNotMatch(pending, /data-test-mark/);
        // Annotation verification can complete after the image loads.
        props.annotation = annotation;
        const original = app.render();
        assert.match(original, /aria-pressed="true"[^>]*>마커 감추기</);
        assert.match(original, /left:max/);
        assert.match(original, /absolute left-2 top-2/);
        assert.match(original, /data-test-mark="imported"/);
        assert.doesNotMatch(original, /경계·도형 편집/);
        function toggle() {
            const element = app.find(node => node.type === toggleModule.default);
            const button = element.type(element.props);
            assert.equal(button.props.disabled, false);
            button.props.onClick();
        }
        toggle();
        assert.match(app.render(), /aria-pressed="false"[^>]*>마커 보이기</);
        assert.doesNotMatch(app.render(), /data-test-mark/);
        toggle();
        assert.match(app.render(), /aria-pressed="true"[^>]*>마커 감추기</);
        assert.match(app.render(), /data-test-mark="imported"/);

        const point = { clientX: 200, clientY: 150, currentTarget: {
            getScreenCTM: () => ({ a: 1, b: 0, inverse: () => ({}) }),
        } };
        app.find(node => node.type === 'svg' && node.props.role === 'img').props.onClick(point);
        assert.match(app.render(), /data-egd-magnifier/);
        assert.equal((app.render().match(/data-test-mark="imported"/g) ?? []).length, 2);
        const viewerSvg = () => app.find(node => node.type === 'svg' && node.props.role === 'img');
        viewerSvg().props.onPointerMove({ ...point, clientX: 300 });
        assert.equal(app.find(node => 'data-egd-magnifier' in (node.props ?? {})).props.viewBox, '150 0 300 300');
        toggle();
        assert.doesNotMatch(app.render(), /data-test-mark/);
        assert.match(app.render(), /href="\/clean.png"/);
        viewerSvg().props.onClick(point);
        assert.doesNotMatch(app.render(), /data-egd-magnifier/);

        // Opening the answer hides question geometry and its toggle.
        toggle();
        assert.match(app.render(), /data-test-mark="imported"/);
        props.answerOpened = true;
        assert.doesNotMatch(app.render(), /data-test-mark|마커 감추기|마커 보이기/);
        props.answerMarker = { id: 'legacy-answer', label: '답변 마커', shapes: [{ ...mark, id: 'legacy-mark' }] };
        assert.match(app.render(), /data-test-mark="legacy-mark"/);
        props.answerMarker = { id: 'a'.repeat(32), label: '마커 1', shapes: [{ ...mark, id: 'numbered-mark' }] };
        assert.match(app.render(), /data-test-mark="numbered-mark"/);
        assert.doesNotMatch(app.render(), /legacy-mark|data-test-mark="imported"/);
        viewerSvg().props.onClick(point);
        assert.equal((app.render().match(/data-test-mark="numbered-mark"/g) ?? []).length, 2);
        props.answerMarker = null;
        assert.doesNotMatch(app.render(), /data-test-mark/);
    }
});

test('question toggle appears with the answer and closes and reopens only the question', () => {
    const props = {
        question: React.createElement('p', null, 'fixture question'),
        progress: React.createElement('button', null, '진행'),
        answer: null,
    };
    const app = interactive('../app/(public)/courses/[category]/components/EgdCaseDocuments.tsx', props);
    const question = () => app.find(node => node.props?.['aria-label'] === '질문');
    const toggle = () => app.find(node => node.type === 'button' && node.props['aria-controls'] === question().props.id);
    const before = app.render();
    assert.match(before, /진행/);
    assert.doesNotMatch(before, /질문창 숨기기|질문 다시보기/);
    props.answer = React.createElement('p', null, 'fixture answer');
    const both = app.render();
    assert.match(both, /fixture question.*질문창 숨기기.*fixture answer/);
    assert.doesNotMatch(both, /진행/);
    assert.equal(question().props.hidden, false);
    toggle().props.onClick();
    assert.equal(question().props.hidden, true);
    assert.match(app.render(), /aria-expanded="false"[^>]*>질문 다시보기<.*fixture answer/);
    toggle().props.onClick();
    assert.equal(question().props.hidden, false);
    assert.match(app.render(), /aria-expanded="true"[^>]*>질문창 숨기기</);
});

test('actual DOCX conversion retains tables and safe hyperlinks before structural rendering', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
    zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:hyperlink r:id="link"><w:r><w:t>Reference</w:t></w:r></w:hyperlink></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Cell B</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>');
    zip.file('word/_rels/document.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="link" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.test/reference" TargetMode="External"/></Relationships>');
    const converted = await mammoth.convertToHtml({ buffer: await zip.generateAsync({ type: 'nodebuffer' }) });
    const html = renderRich(converted.value);
    assert.match(html, /<table/); assert.match(html, /Cell A/); assert.match(html, /Cell B/);
    assert.match(html, /href="https:\/\/example.test\/reference"/);
});

const editorFixture = new URL('./fixtures/selected-editor/', import.meta.url);
const editorQuestion = fs.readFileSync(new URL('case_1.docx', editorFixture));
const editorAnswer = fs.readFileSync(new URL('case_2.docx', editorFixture));
const editorImage = fs.readFileSync(new URL('case.png', editorFixture));

test('standalone EXE DOCX is directly compatible with mammoth, safe rendering and image-bound two-shape payload', async () => {
    const converted = await mammoth.convertToHtml({ buffer: editorQuestion });
    assert.equal(converted.messages.length, 0);
    const html = renderRich(converted.value);
    assert.match(html, /<table/); assert.match(html, /<img/);
    assert.match(html, /href="https:\/\/example.org\/a\?x=1&amp;y=2"/);
    const payload = (await extractSelectedImageAnnotation(editorQuestion)).annotation;
    assert.equal(payload.shapes.length, 2);
    assert.deepEqual(payload.shapes.map(shape => shape.kind), ['line', 'rectangle']);
    assert.equal(payload.imageSha256, createHash('sha256').update(editorImage).digest('hex'));
    const answer = renderRich((await mammoth.convertToHtml({ buffer: editorAnswer })).value);
    assert.match(answer, /<table/); assert.match(answer, /href="https:\/\/example.org\/"/);
});

class JsonResponse {
    constructor(body, options = {}) { this.body = body; this.status = options.status ?? 200; this.headers = options.headers; }
    static json(body, options) { return new JsonResponse(body, options); }
}
function contentApi(version = 'F1') {
    let content = editorQuestion;
    let access = { email: 'fixture@example.test' };
    const reads = [];
    const api = loadTs('../app/api/egd-dx-docx-content/route.ts', {
        'next/server': { NextResponse: JsonResponse },
        '@/lib/api-auth': { withTrainingCycleWrite: action => action(), requireUser: async () => access },
        '@/lib/firebase-admin': { getAdminStorage: () => ({ bucket: () => ({
            name: 'api-fixture-' + version,
            file(path, options) {
                reads.push({ path, options });
                return { exists: async () => [true], download: async () => [content], createReadStream: () => Readable.from([editorImage]) };
            },
        }) }) },
        '@/lib/egd-rich-document-server': { egdDocxIndentationOptions, htmlToRichContent, safeRasterDataUrl },
        '@/lib/egd-selected-image': { extractSelectedImageAnnotation, verifySelectedImageAnnotation },
        '@/lib/egd-answer-marker-server': { prepareAnswerMarkers },
        '@/lib/egd-completion-storage': { findEgdImage: async () => ({name: 'EGD_Dx_training/04월/' + version + '/images/4월_case.png'}) },
        '@/lib/egd-review-server': { checkEgdFile: async () => ({ mode: 'review' }) },
        '@/lib/egd-f1-pilot': rules,
        mammoth: { default: mammoth },
    });
    return { get: (params = {}) => api.GET({ nextUrl: { searchParams: new URLSearchParams({ version, imageName: '4월_case', fileNumber: '1', imageRevision: '654:4월_case.png', ...params }) } }),
        reads, setContent: value => { content = value; }, deny: () => { access = new JsonResponse({}, { status: 401 }); } };
}

test('actual DOCX content API returns rich documents and verified imported marks for both F1 and F2', async () => {
    for (const version of ['F1', 'F2']) {
        const api = contentApi(version);
        const response = await api.get();
        assert.equal(response.status, 200);
        assert.equal(response.body.annotation.shapes.length, 2);
        assert.ok(response.body.richContent.length);
        assert.match(response.body.text, /질문/);
        assert.equal(response.headers['Cache-Control'], 'private, no-store');
        assert.ok(api.reads.some(read => read.path === `EGD_Dx_training/04월/${version}/images/4월_case.png` && read.options.generation === '654'));
        const wrongImage = await api.get({ imageRevision: '654:other.png' });
        assert.equal(wrongImage.body.annotation, null);
        assert.ok(wrongImage.body.annotationWarning);
        const legacyClient = await api.get({ imageRevision: '' });
        assert.equal(legacyClient.body.annotation, null);
        assert.ok(legacyClient.body.richContent.length);
    }
});

test('document API rejects unauthenticated/path-traversal requests before reading Storage and isolates malformed marks', async () => {
    const api = contentApi('F1');
    assert.equal((await api.get({ imageName: '../escape' })).status, 400);
    assert.equal(api.reads.length, 0);
    const zip = await JSZip.loadAsync(editorQuestion);
    zip.file(SELECTED_IMAGE_ANNOTATION_PART, '{not valid');
    api.setContent(await zip.generateAsync({ type: 'nodebuffer' }));
    const malformed = await api.get();
    assert.equal(malformed.status, 200);
    assert.equal(malformed.body.annotation, null);
    assert.ok(malformed.body.annotationWarning);
    assert.ok(malformed.body.richContent.length);
    api.deny(); const before = api.reads.length;
    assert.equal((await api.get()).status, 401);
    assert.equal(api.reads.length, before);
});


async function numberedAnswerFixture() {
    const zip = await JSZip.loadAsync(editorQuestion);
    const xml = await zip.file('word/document.xml').async('string');
    const sourceDrawing = xml.match(/<w:drawing\b[\s\S]*?<\/w:drawing>/)[0];
    const groups = ['a'.repeat(32), 'b'.repeat(32)];
    const groupDrawing = (group, number) => sourceDrawing.replace(/<docPr [^>]+>/,
        `<docPr id="${number + 1}" name="REA_ANSWER_MARKER_PREVIEW" title="REA_ANSWER_MARKER:${group}" descr="마커 ${number}" />`);
    const combined = sourceDrawing.replace(/<docPr [^>]+>/,
        '<docPr id="4" name="REA_ANSWER_MARKER_PREVIEW" descr="combined" />');
    const paragraphs = groups.map((group, index) =>
        `<w:p><w:r><w:t>답변 문장 ${index + 1}</w:t></w:r><w:r>${groupDrawing(group, index + 1)}</w:r></w:p>`).join('');
    zip.file('word/document.xml', xml.replace('<w:body>', `<w:body>${paragraphs}<w:p><w:r>${combined}</w:r></w:p>`));
    const payload = JSON.parse(await zip.file(SELECTED_IMAGE_ANNOTATION_PART).async('string'));
    payload.shapes.forEach((shape, index) => { shape.answerGroup = groups[index]; shape.color = ['#00c8ff', '#ffff00'][index]; });
    zip.file(SELECTED_IMAGE_ANNOTATION_PART, JSON.stringify(payload));
    return { buffer: await zip.generateAsync({ type: 'nodebuffer' }), groups };
}

const flattenRich = nodes => nodes.flatMap(node => [node, ...flattenRich(node.children ?? [])]);

test('F1 and F2 bind answer marker buttons to their sentences and actual image revision', async () => {
    const { buffer, groups } = await numberedAnswerFixture();
    for (const version of ['F1', 'F2']) {
        const api = contentApi(version);
        api.setContent(buffer);
        const response = await api.get({ fileNumber: '2' });
        assert.equal(response.status, 200);
        const nodes = flattenRich(response.body.richContent);
        const buttons = nodes.filter(node => node.answerMarker);
        assert.deepEqual(buttons.map(node => node.answerMarker.id), groups);
        assert.deepEqual(buttons.map(node => node.answerMarker.label), ['마커 1', '마커 2']);
        assert.deepEqual(buttons.map(node => node.answerMarker.shapes.map(shape => shape.kind)), [['line'], ['rectangle']]);
        assert.deepEqual(buttons.map(node => node.answerMarker.shapes.map(shape => shape.color)), [['#00c8ff'], ['#ffff00']]);
        assert.equal(nodes.filter(node => node.tag === 'img').length, 1);
        for (const [index, group] of groups.entries()) {
            const parent = response.body.richContent.find(node =>
                flattenRich([node]).some(child => child.answerMarker?.id === group));
            assert.ok(flattenRich([parent]).some(child => child.text === `답변 문장 ${index + 1}`));
        }
        const wrongImage = await api.get({ fileNumber: '2', imageRevision: '654:other.png' });
        const fallback = flattenRich(wrongImage.body.richContent);
        assert.equal(fallback.filter(node => node.answerMarker).length, 0);
        assert.equal(fallback.filter(node => node.tag === 'img').length, 1);
        assert.ok(wrongImage.body.answerMarkerWarning);
        assert.ok(fallback.some(node => node.text === '답변 문장 1'));
    }
});


test('replaced photo removes old generated previews and keeps ordinary answer content in both courses', async () => {
    const { buffer } = await numberedAnswerFixture();
    for (const invalidPart of ['wrong-hash', 'missing-part', 'malformed-part']) {
        const zip = await JSZip.loadAsync(buffer);
        if (invalidPart === 'missing-part') zip.remove(SELECTED_IMAGE_ANNOTATION_PART);
        else if (invalidPart === 'malformed-part') zip.file(SELECTED_IMAGE_ANNOTATION_PART, '{invalid');
        else {
            const payload = JSON.parse(await zip.file(SELECTED_IMAGE_ANNOTATION_PART).async('string'));
            payload.imageSha256 = '0'.repeat(64);
            zip.file(SELECTED_IMAGE_ANNOTATION_PART, JSON.stringify(payload));
        }
        const content = await zip.generateAsync({ type: 'nodebuffer' });
        for (const version of ['F1', 'F2']) {
            const api = contentApi(version);
            api.setContent(content);
            const reply = await api.get({ fileNumber: '2' });
            assert.equal(reply.status, 200);
            assert.ok(reply.body.answerMarkerWarning);
            assert.equal(reply.body.legacyAnswerMarker, undefined);
            const nodes = flattenRich(reply.body.richContent);
            assert.equal(nodes.filter(node => node.answerMarker).length, 0);
            assert.equal(nodes.filter(node => node.tag === 'img').length, 1);
            assert.ok(nodes.some(node => node.text === '답변 문장 1'));
        }
    }
});

test('verified non-numbered answer marks appear on the main image and numbered buttons stay independent', async () => {
    const { buffer, groups } = await numberedAnswerFixture();
    for (const mixed of [true, false]) {
        const zip = await JSZip.loadAsync(buffer);
        const payload = JSON.parse(await zip.file(SELECTED_IMAGE_ANNOTATION_PART).async('string'));
        if (mixed) payload.shapes.push({ ...mark, id: 'legacy-mark' });
        else for (const shape of payload.shapes) delete shape.answerGroup;
        zip.file(SELECTED_IMAGE_ANNOTATION_PART, JSON.stringify(payload));
        const content = await zip.generateAsync({ type: 'nodebuffer' });
        for (const version of ['F1', 'F2']) {
            const api = contentApi(version);
            api.setContent(content);
            const reply = await api.get({ fileNumber: '2' });
            assert.equal(reply.status, 200);
            assert.equal(reply.body.answerMarkerWarning, undefined);
            assert.equal(reply.body.legacyAnswerMarker.id, 'legacy-answer');
            assert.equal(reply.body.legacyAnswerMarker.shapes.length, mixed ? 1 : 2);
            const nodes = flattenRich(reply.body.richContent);
            assert.deepEqual(nodes.filter(node => node.answerMarker).map(node => node.answerMarker.id), mixed ? groups : []);
            assert.equal(nodes.filter(node => node.tag === 'img').length, 1);
        }
    }
});
