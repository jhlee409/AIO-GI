import { createElement, type ReactNode } from 'react';
import Image from 'next/image';
import { egdParagraphIndentTwips, safeDocumentLink, type EgdAnswerMarker, type EgdRichNode } from '@/lib/egd-rich-document';

const tags = new Set(['p', 'br', 'strong', 'em', 'u', 's', 'sub', 'sup', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'img']);

export default function EgdRichDocument({ content, fallback, activeMarker, onMarker }: {
    content: EgdRichNode[] | null;
    fallback: string;
    activeMarker?: string;
    onMarker?: (marker: EgdAnswerMarker) => void;
}) {
    function render(node: EgdRichNode, index: number): ReactNode {
        if (node.answerMarker) {
            const marker = node.answerMarker;
            if (!onMarker) return marker.label;
            return <button key={index} type="button" aria-pressed={marker.id === activeMarker}
                className="mx-1 rounded-full border border-sky-300 px-2 text-xs font-semibold text-sky-100 hover:bg-sky-800 aria-pressed:bg-sky-700"
                onClick={event => { event.preventDefault(); event.stopPropagation(); onMarker(marker); }}>
                {marker.label}
            </button>;
        }
        if (typeof node.text === 'string') return node.text;
        if (!node.tag || !tags.has(node.tag)) return null;
        const children = node.children?.map(render);
        if (node.tag === 'img') {
            // The server validates both MIME and raster signature. No remote image requests.
            if (!node.src || !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/.test(node.src)) return null;
            return <Image key={index} src={node.src} alt={node.alt || '문서 그림'} unoptimized loading="eager" width={0} height={0}
                className="my-3 h-auto w-auto max-h-[70vh] max-w-full object-contain" />;
        }
        if (node.tag === 'a') return node.href && safeDocumentLink(node.href)
            ? <a key={index} href={node.href} target="_blank" rel="noopener noreferrer" className="break-words text-sky-300 underline">{children}</a> : children;
        const className = node.tag === 'table' ? 'my-3 w-full border-collapse border border-white/50'
            : node.tag === 'td' || node.tag === 'th' ? 'border border-white/50 p-2 align-top'
                : node.tag === 'ul' ? 'my-2 list-disc pl-6' : node.tag === 'ol' ? 'my-2 list-decimal pl-6'
                    : /^h[1-4]$/.test(node.tag) ? 'my-3 text-lg font-semibold' : node.tag === 'p' ? 'my-2' : undefined;
        const indent = node.tag === 'p' ? egdParagraphIndentTwips(node.paragraphIndentTwips) : undefined;
        return createElement(node.tag, { key: index, className,
            ...(indent !== undefined ? { style: { marginInlineStart: `min(${Math.round(indent / 15 * 100) / 100}px, 50%)` } } : {}),
            ...(node.tag === 'td' || node.tag === 'th' ? { colSpan: node.colSpan, rowSpan: node.rowSpan } : {}) },
        node.tag === 'br' ? undefined : children);
    }
    return <div className="text-white text-sm leading-[2] [overflow-wrap:anywhere]">
        {content?.length ? content.map(render) : <div className="whitespace-pre-wrap">{fallback}</div>}
    </div>;
}
