import { parseFragment } from 'parse5';
import { egdParagraphIndentTwips, safeDocumentLink, type EgdAnswerMarker, type EgdRichNode, type EgdRichTag } from './egd-rich-document.ts';

interface ParsedNode {
    nodeName: string;
    tagName?: string;
    namespaceURI?: string;
    value?: string;
    attrs?: Array<{ name: string; value: string }>;
    childNodes?: ParsedNode[];
}

const allowed = new Set<EgdRichTag>([
    'p', 'br', 'strong', 'em', 'u', 's', 'sub', 'sup', 'h1', 'h2', 'h3', 'h4',
    'ul', 'ol', 'li', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'img',
]);
const discard = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'form', 'input', 'button', 'textarea', 'select', 'link', 'meta', 'base']);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

export function safeRasterDataUrl(value: string): string | null {
    const match = /^data:image\/(png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!match || match[2].length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) return null;
    const data = Buffer.from(match[2], 'base64');
    if (!data.length || data.length > MAX_IMAGE_BYTES) return null;
    const valid = match[1] === 'png' ? data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : match[1] === 'jpeg' ? data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255
            : match[1] === 'gif' ? /^GIF8[79]a$/.test(data.subarray(0, 6).toString('ascii'))
                : data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WEBP';
    return valid ? value : null;
}


interface WordDocumentElement {
    type?: string;
    children?: WordDocumentElement[];
    styleId?: string | null;
    styleName?: string | null;
    numbering?: unknown;
    indent?: { start?: string | null };
}

/** Mammoth reads direct w:ind but does not emit it in HTML. Use a per-document
 * style map to carry bounded numeric indentation through its existing conversion.
 * Actual numbered lists and semantic paragraph styles keep their normal mappings. */
export function egdDocxIndentationOptions() {
    const styleMap: string[] = [];
    const registered = new Set<number>();
    function transformDocument(element: WordDocumentElement): WordDocumentElement {
        const transformed = element.children ? { ...element, children: element.children.map(transformDocument) } : element;
        if (transformed.type !== 'paragraph' || transformed.numbering
            || (transformed.styleId && !['Normal', 'Body'].includes(transformed.styleId))
            || (transformed.styleName && !['Normal', 'Body'].includes(transformed.styleName))) return transformed;
        const raw = transformed.indent?.start;
        const indent = raw && /^\d{1,4}$/.test(raw) ? egdParagraphIndentTwips(Number(raw)) : undefined;
        if (indent === undefined) return transformed;
        const styleId = `EgdIndent${indent}`;
        if (!registered.has(indent)) {
            registered.add(indent);
            styleMap.push(`p.${styleId} => p.egd-indent-${indent}:fresh`);
        }
        return { ...transformed, styleId, styleName: styleId };
    }
    return { styleMap, transformDocument };
}

/** Parse HTML with an HTML5 parser, then emit only a fixed, inert React data model. */
export function htmlToRichContent(html: string, markers?: ReadonlyMap<string, EgdAnswerMarker>): EgdRichNode[] {
    if (html.length > 24 * 1024 * 1024) throw new Error('Document is too large');
    const parsed = parseFragment(html) as ParsedNode;
    let count = 0;
    const convert = (node: ParsedNode, depth: number): EgdRichNode[] => {
        if (++count > 12000 || depth > 64) throw new Error('Document is too complex');
        if (node.nodeName === '#text') return [{ text: node.value ?? '' }];
        const tag = node.tagName;
        if (tag && (discard.has(tag) || (node.namespaceURI && node.namespaceURI !== 'http://www.w3.org/1999/xhtml'))) return [];
        const attributes = new Map(node.attrs?.map(attribute => [attribute.name, attribute.value]));
        if (tag === 'img') {
            const answerMarker = markers?.get(attributes.get('alt') ?? '');
            if (answerMarker) return [{ answerMarker }];
            const src = safeRasterDataUrl(attributes.get('src') ?? '');
            return src ? [{ tag: 'img', src, alt: (attributes.get('alt') ?? '문서 그림').slice(0, 500) }] : [];
        }
        const children = (node.childNodes ?? []).flatMap(child => convert(child, depth + 1));
        if (!tag || !allowed.has(tag as EgdRichTag)) return children;
        if (tag === 'a') {
            const href = safeDocumentLink(attributes.get('href') ?? '');
            return href ? [{ tag: 'a', href, children }] : children;
        }
        const result: EgdRichNode = { tag: tag as EgdRichTag, children };
        if (tag === 'p') {
            const match = /^egd-indent-(\d{1,4})$/.exec(attributes.get('class') ?? '');
            const indent = match ? egdParagraphIndentTwips(Number(match[1])) : undefined;
            if (indent !== undefined) result.paragraphIndentTwips = indent;
        }
        if (tag === 'td' || tag === 'th') {
            for (const [attribute, key] of [['colspan', 'colSpan'], ['rowspan', 'rowSpan']] as const) {
                const value = Number(attributes.get(attribute));
                if (Number.isInteger(value) && value > 1 && value <= 50) result[key] = value;
            }
        }
        return [result];
    };
    return convert(parsed, 0);
}
