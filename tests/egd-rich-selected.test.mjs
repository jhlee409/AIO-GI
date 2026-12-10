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
import { safeDocumentLink } from '../lib/egd-rich-document.ts';
import { htmlToRichContent, safeRasterDataUrl } from '../lib/egd-rich-document-server.ts';
import { SELECTED_IMAGE_ANNOTATION_PART, extractSelectedImageAnnotation, readSelectedImageAnnotation, verifySelectedImageAnnotation } from '../lib/egd-selected-image.ts';
import * as rules from '../lib/egd-f1-pilot.ts';

const require = createRequire(import.meta.url);
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const image = Buffer.from(png.split(',')[1], 'base64');
const digest = createHash('sha256').update(image).digest('hex');
const mark = { id: 'imported', kind: 'line', strokeWidth: 3, points: [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.7 }] };
const annotation = { schemaVersion: 1, imageSha256: digest, shapes: [mark] };

function loadTs(relative, imports) {
    const source = fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    } });
    const exports = {};
    vm.runInNewContext(outputText, { exports, URL, URLSearchParams, Buffer,
        require: name => Object.hasOwn(imports, name) ? imports[name] : require(name),
        console: { error() {}, warn() {}, log() {} } });
    return exports;
}
const RichDocument = loadTs('../app/(public)/courses/[category]/components/EgdRichDocument.tsx', {
    '@/lib/egd-rich-document': { safeDocumentLink },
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

test('F1 and F2 imported geometry is bound to actual immutable Storage bytes, never filename alone', async () => {
    const calls = [];
    const bucket = { name: 'synthetic-rich-doc-bucket', file(path, options) {
        calls.push({ path, options });
        return { createReadStream: () => Readable.from([image]) };
    } };
    for (const version of ['F1', 'F2']) {
        assert.equal(await verifySelectedImageAnnotation(bucket, version, 'case', '321:case.png', annotation), true);
        assert.equal(await verifySelectedImageAnnotation(bucket, version, 'case', '321:case.png', { ...annotation, imageSha256: 'a'.repeat(64) }), false);
    }
    assert.deepEqual(calls.map(call => call.path), ['EGD_Dx_training/F1/images/case.png', 'EGD_Dx_training/F2/images/case.png']);
    assert.ok(calls.every(call => call.options.generation === '321'));
    assert.equal(await verifySelectedImageAnnotation(bucket, 'F1', 'case', '321:other.png', annotation), false);
    assert.equal(await verifySelectedImageAnnotation(bucket, 'F1', 'case', null, annotation), false);
});

test('a failed image verification is not cached as a successful identity', async () => {
    let tries = 0;
    const bucket = { name: 'retry-rich-doc', file: () => ({ createReadStream() {
        if (++tries === 1) throw new Error('synthetic unavailable');
        return Readable.from([image]);
    } }) };
    await assert.rejects(verifySelectedImageAnnotation(bucket, 'F2', 'case', '999:case.png', annotation));
    assert.equal(await verifySelectedImageAnnotation(bucket, 'F2', 'case', '999:case.png', annotation), true);
});

function hookViewer(relative, kind) {
    const states = [];
    let cursor = 0;
    const hooks = { ...React, useState(initial) {
        const index = cursor++;
        if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
        return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    }, useEffect() {}, useRef: value => ({ current: value }) };
    const Drawing = ({ mark }) => React.createElement('g', { 'data-test-mark': mark.id });
    const Viewer = loadTs(relative, {
        react: hooks,
        'react-dom': { createPortal: children => children },
        '@/lib/client-authenticated-fetch': { authenticatedFetch: async () => { throw new Error('No network expected'); } },
        '@/lib/egd-f1-pilot': rules,
        './EgdF1PilotDrawing': { default: Drawing },
    }).default;
    const props = kind === 'F1' ? { imageName: 'case', imageUrl: '/clean.png', imageRevision: '1:case.png', answerVisible: false, canEdit: false,
        importedAnnotation: annotation } : { imageName: 'case', imageUrl: '/clean.png', answerVisible: false, annotation, onEnlarge() {} };
    function tree() { cursor = 0; return Viewer(props); }
    function walk(node, predicate) {
        if (!node || typeof node !== 'object') return null;
        if (predicate(node)) return node;
        for (const child of React.Children.toArray(node.props?.children)) { const found = walk(child, predicate); if (found) return found; }
        return null;
    }
    tree();
    states[kind === 'F1' ? 1 : 0] = { width: 800, height: 600 };
    if (kind === 'F1') states[2] = { shapes: [{ ...mark, id: 'progress' }] };
    return { props, render: () => renderToStaticMarkup(tree()), toggle() {
        const button = walk(tree(), node => node.type === 'button' && Object.hasOwn(node.props, 'aria-pressed'));
        assert.ok(button, 'actual display toggle exists'); button.props.onClick();
    } };
}

test('F1 display toggle uses an independent layer and progress restores the original beneath the existing marks', () => {
    const viewer = hookViewer('../app/(public)/courses/[category]/components/EgdF1PilotViewer.tsx', 'F1');
    assert.doesNotMatch(viewer.render(), /data-test-mark/);
    viewer.toggle();
    assert.match(viewer.render(), /data-test-mark="imported"/);
    assert.doesNotMatch(viewer.render(), /data-test-mark="progress"/);
    viewer.props.answerVisible = true;
    const progressed = viewer.render();
    assert.match(progressed, /href="\/clean.png"/);
    assert.match(progressed, /data-test-mark="progress"/);
    assert.doesNotMatch(progressed, /data-test-mark="imported"/);
    viewer.toggle();
    assert.match(viewer.render(), /data-test-mark="imported"/);
});

test('F2 imported display starts hidden, toggles independently and resets on progress', () => {
    const viewer = hookViewer('../app/(public)/courses/[category]/components/EgdSelectedImageViewer.tsx', 'F2');
    assert.doesNotMatch(viewer.render(), /data-test-mark/);
    viewer.toggle(); assert.match(viewer.render(), /data-test-mark="imported"/);
    viewer.toggle(); assert.doesNotMatch(viewer.render(), /data-test-mark/);
    viewer.toggle(); viewer.props.answerVisible = true;
    assert.doesNotMatch(viewer.render(), /data-test-mark/);
    assert.match(viewer.render(), /href="\/clean.png"/);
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
        '@/lib/api-auth': { requireUser: async () => access },
        '@/lib/firebase-admin': { getAdminStorage: () => ({ bucket: () => ({
            name: 'api-fixture-' + version,
            file(path, options) {
                reads.push({ path, options });
                return { exists: async () => [true], download: async () => [content], createReadStream: () => Readable.from([editorImage]) };
            },
        }) }) },
        '@/lib/egd-rich-document-server': { htmlToRichContent, safeRasterDataUrl },
        '@/lib/egd-selected-image': { extractSelectedImageAnnotation, verifySelectedImageAnnotation },
        mammoth: { default: mammoth },
    });
    return { get: (params = {}) => api.GET({ nextUrl: { searchParams: new URLSearchParams({ version, imageName: 'case', fileNumber: '1', imageRevision: '654:case.png', ...params }) } }),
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
        assert.ok(api.reads.some(read => read.path === `EGD_Dx_training/${version}/images/case.png` && read.options.generation === '654'));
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
