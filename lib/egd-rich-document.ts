import type { PilotMark } from "./egd-f1-pilot.ts";

export interface EgdAnswerMarker {
    id: string;
    label: string;
    shapes: PilotMark[];
}

/** Safe document data: no arbitrary HTML, attributes, CSS, or executable URLs. */
export type EgdRichTag = 'p' | 'br' | 'strong' | 'em' | 'u' | 's' | 'sub' | 'sup'
    | 'h1' | 'h2' | 'h3' | 'h4' | 'ul' | 'ol' | 'li' | 'blockquote'
    | 'table' | 'thead' | 'tbody' | 'tr' | 'th' | 'td' | 'a' | 'img';

export interface EgdRichNode {
    text?: string;
    answerMarker?: EgdAnswerMarker;
    tag?: EgdRichTag;
    children?: EgdRichNode[];
    href?: string;
    src?: string;
    alt?: string;
    colSpan?: number;
    rowSpan?: number;
    paragraphIndentTwips?: number;
}

export function safeDocumentLink(value: string): string | null {
    if (value.length > 4096 || /[\u0000-\u0020\u007f]/.test(value)) return null;
    try {
        const url = new URL(value);
        if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) return null;
        if (url.username || url.password) return null;
        return value;
    } catch { return null; }
}

/** Direct paragraph indentation is numeric and bounded; no arbitrary document CSS. */
export function egdParagraphIndentTwips(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2880 ? value : undefined;
}
