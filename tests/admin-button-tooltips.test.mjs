
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const directories = [
    new URL('../app/(admin)/', import.meta.url),
    new URL('../components/admin/', import.meta.url),
];

function* adminFiles(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const child = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
        if (entry.isDirectory()) yield* adminFiles(child);
        else if (entry.name.endsWith('.tsx')) yield child;
    }
}

test('every administrator button and button-like navigation control has a hover description', () => {
    let buttons = 0;
    for (const file of directories.flatMap(directory => [...adminFiles(directory)])) {
        const source = ts.createSourceFile(file.pathname, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
        function inspect(node) {
            if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
                const tag = node.tagName.getText(source);
                const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
                const label = attrs.find(attr => attr.name.getText(source) === 'htmlFor')?.initializer;
                const interactive = tag === 'button' || tag === 'Link' || tag === 'a' || tag === 'summary' ||
                    (tag === 'label' && label && ts.isStringLiteral(label) && ['excel-upload', 'file-upload'].includes(label.text));
                if (interactive) {
                    if (tag === 'button') buttons++;
                    const title = attrs.find(attr => attr.name.getText(source) === 'title')?.initializer;
                    const where = source.getLineAndCharacterOfPosition(node.getStart(source));
                    assert.ok(title && (!ts.isStringLiteral(title) || title.text.trim()), file.pathname + ':' + (where.line + 1) + ' missing tooltip');
                }
            }
            ts.forEachChild(node, inspect);
        }
        inspect(source);
    }
    assert.ok(buttons > 0, 'Administrator buttons should have been inspected');
});

test('roster mirroring is the administrator Auth action and individual cleanup is selected only', () => {
    const source = readFileSync(new URL('../app/(admin)/admin/users/page.tsx', import.meta.url), 'utf8');
    assert.match(source, /mode: 'mirror-delete', collection: rosterCollection/);
    assert.match(source, /선택 로그 백업·삭제/);
    assert.match(source, /선택 제출 동영상 삭제/);
    assert.match(source, /scope: 'selected',/);
    assert.doesNotMatch(source, /\/api\/admin\/auth-deletion|firebase auth 삭제|교육주기 초기화 메뉴 열기|handleLogDeletionConfirm\(true\)/);
});

test('admin panel does not expose removed automatic-management button or endpoints', () => {
    const adminPage = readFileSync(new URL('../app/(admin)/admin/page.tsx', import.meta.url), 'utf8');
    assert.doesNotMatch(adminPage, /자동\s*관리|automatic-education|AutomaticEducationPanel/);
});
