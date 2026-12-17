import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as XLSX from 'xlsx';
import * as errorHandler from '../lib/error-handler.ts';
import { omitRosterPasswords } from '../lib/user-roster.ts';

const require = createRequire(import.meta.url);
const { NextResponse } = require('next/server');

function loadRoute(relative, imports) {
    const source = fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    });
    const exports = {};
    vm.runInNewContext(outputText, {
        exports, Buffer, Uint8Array, URL, console: { error() {}, log() {}, warn() {} },
        require: name => name === 'next/server' ? { NextResponse }
            : name === '@/lib/error-handler' ? errorHandler
                : Object.hasOwn(imports, name) ? imports[name] : require(name),
    });
    return exports;
}

test('course download returns exactly the authorized original binary and headers', async () => {
    const path = 'fixture/course-note.pdf';
    const original = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x0a]);
    let reads = 0;
    const route = loadRoute('../app/api/file-download/route.ts', {
        '@/lib/api-auth': { requireUser: async () => ({ email: 'learner@example.test' }) },
        '@/lib/course-storage-access': { COURSE_DOWNLOAD_PATHS: new Set([path]) },
        '@/lib/firebase-admin': { getAdminStorage: () => ({ bucket: () => ({ file: requested => {
            assert.equal(requested, path);
            reads++;
            return { exists: async () => [true], getMetadata: async () => [{ contentType: 'application/pdf' }], download: async () => [original] };
        } }) }) },
    });
    const response = await route.GET({ nextUrl: new URL(`https://example.test/download?path=${encodeURIComponent(path)}`) });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/pdf');
    assert.equal(response.headers.get('content-length'), String(original.length));
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), original);
    const denied = await route.GET({ nextUrl: new URL('https://example.test/download?path=fixture/private.pdf') });
    assert.equal(denied.status, 403);
    assert.equal(reads, 1);
});

test('member workbook download keeps sheet data and continues excluding password columns', async () => {
    const original = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(original, XLSX.utils.json_to_sheet([{ 이름: 'Fixture', 이메일: 'learner@example.test', 비밀번호: 'test-only' }]), 'present');
    XLSX.utils.book_append_sheet(original, XLSX.utils.json_to_sheet([{ 이름: 'Archived', 병원: 'Fixture hospital', Password: 'test-only' }]), 'archive');
    const bytes = XLSX.write(original, { type: 'buffer', bookType: 'xlsx' });
    const route = loadRoute('../app/api/admin/member-file/route.ts', {
        '@/lib/api-auth': { requireAdmin: async () => ({ email: 'admin@example.test' }) },
        '@/lib/user-roster': { omitRosterPasswords },
        '@/lib/firebase-admin': { getAdminStorage: () => ({ bucket: () => ({ file: () => ({
            exists: async () => [true], download: async () => [bytes],
        }) }) }) },
        fs: { existsSync() { throw new Error('Local file must not be read in this fixture'); } },
        child_process: { exec() { throw new Error('External process must not run'); } },
        xlsx: XLSX,
    });
    const response = await route.GET({ nextUrl: new URL('https://example.test/member-file?action=download') });
    assert.equal(response.status, 200);
    const actual = Buffer.from(await response.arrayBuffer());
    assert.equal(response.headers.get('content-length'), String(actual.length));
    const workbook = XLSX.read(actual, { type: 'buffer' });
    assert.deepEqual(workbook.SheetNames, ['present', 'archive']);
    assert.deepEqual(XLSX.utils.sheet_to_json(workbook.Sheets.present), [{ 이름: 'Fixture', 이메일: 'learner@example.test' }]);
    assert.deepEqual(XLSX.utils.sheet_to_json(workbook.Sheets.archive), [{ 이름: 'Archived', 병원: 'Fixture hospital' }]);
});
