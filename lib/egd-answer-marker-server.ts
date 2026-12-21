import { randomUUID } from 'node:crypto';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import JSZip from 'jszip';
import {
    readSelectedImageAnnotation, SELECTED_IMAGE_ANNOTATION_PART, type SelectedImageAnnotation,
} from './egd-selected-image.ts';
import type { EgdAnswerMarker } from './egd-rich-document.ts';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const PREVIEW_NAME = 'REA_ANSWER_MARKER_PREVIEW';
const MARKER_TITLE = /^REA_ANSWER_MARKER:([a-f0-9]{32})$/;
const LABEL = /^마커 [1-9][0-9]{0,8}$/;
const DOCUMENT = 'word/document.xml';

export interface PreparedAnswerMarkers {
    buffer: Buffer;
    markers: ReadonlyMap<string, EgdAnswerMarker>;
    legacyMarker?: EgdAnswerMarker;
    warning?: string;
}

/** Resolve editor-generated answer drawings against the exact displayed photograph. */
export async function prepareAnswerMarkers(buffer: Buffer,
    verifyImage: (annotation: SelectedImageAnnotation) => Promise<boolean>): Promise<PreparedAnswerMarkers> {
    const unchanged = { buffer, markers: new Map<string, EgdAnswerMarker>() };
    try {
        const zip = await JSZip.loadAsync(buffer);
        const xml = await zip.file(DOCUMENT)?.async('string');
        if (!xml || xml.length > 8_000_000 || /<!DOCTYPE/i.test(xml)) return unchanged;
        const part = zip.file(SELECTED_IMAGE_ANNOTATION_PART);
        let stored: unknown;
        if (part) {
            try {
                const text = await part.async('string');
                if (text.length <= 300_000) stored = JSON.parse(text);
            } catch { /* The ordinary answer remains readable. */ }
        }
        const annotation = readSelectedImageAnnotation(stored);
        if (!annotation?.shapes.length && !xml.includes(PREVIEW_NAME)) return unchanged;

        let parseError = false;
        const word = new DOMParser({ errorHandler: {
            warning: () => { parseError = true; }, error: () => { parseError = true; },
            fatalError: () => { parseError = true; },
        } }).parseFromString(xml, 'text/xml');
        if (parseError || word.documentElement?.namespaceURI !== WORD || word.documentElement.localName !== 'document') return unchanged;

        // Only drawings with the editor's explicit preview marker are changed.
        const drawings = Array.from(word.getElementsByTagNameNS(DRAWING, 'docPr')).flatMap(element => {
            if (element.getAttribute('name') !== PREVIEW_NAME) return [];
            const container = element.parentNode?.parentNode as Element | null | undefined;
            return container?.namespaceURI === WORD && container.localName === 'drawing' ? [{ element, container }] : [];
        });
        let verified = false;
        if (annotation?.shapes.length) {
            try { verified = await verifyImage(annotation); }
            catch { /* Do not display geometry from an unverified photograph. */ }
        }

        const groups = new Map<string, SelectedImageAnnotation['shapes']>();
        const legacy: SelectedImageAnnotation['shapes'] = [];
        if (annotation && verified) {
            const raw = (stored as { shapes: { answerGroup?: unknown }[] }).shapes;
            for (const [index, mark] of annotation.shapes.entries()) {
                const group = raw[index].answerGroup;
                if (!group) legacy.push(mark);
                else if (typeof group === 'string' && /^[a-f0-9]{32}$/.test(group)) {
                    const shapes = groups.get(group) ?? [];
                    shapes.push(mark);
                    groups.set(group, shapes);
                }
            }
        }
        const markers = new Map<string, EgdAnswerMarker>();
        for (const { element, container } of drawings) {
            const id = MARKER_TITLE.exec(element.getAttribute('title') ?? '')?.[1];
            const label = element.getAttribute('descr') ?? '';
            const shapes = id ? groups.get(id) : undefined;
            if (id && shapes && LABEL.test(label) && markers.size < 128) {
                const token = 'EGD:' + randomUUID();
                element.setAttribute('descr', token);
                markers.set(token, { id, label, shapes });
            } else {
                // Legacy overlays belong on the main photo. Stale and unlinked
                // generated previews must never appear as ordinary answer images.
                container.parentNode?.removeChild(container);
            }
        }
        if (drawings.length) zip.file(DOCUMENT, new XMLSerializer().serializeToString(word));
        const legacyMarker = legacy.length ? { id: 'legacy-answer', label: '답변 마커', shapes: legacy } : undefined;
        const warning = !verified && (drawings.length || annotation?.shapes.length)
            ? '현재 사진과 답변 마커의 원본이 일치하지 않아 이전 마커를 표시하지 않았습니다.' : undefined;
        return {
            buffer: drawings.length ? await zip.generateAsync({ type: 'nodebuffer' }) : buffer,
            markers,
            ...(legacyMarker ? { legacyMarker } : {}),
            ...(warning ? { warning } : {}),
        };
    } catch {
        // A malformed document cannot compromise the normal rich-document path.
        return unchanged;
    }
}
