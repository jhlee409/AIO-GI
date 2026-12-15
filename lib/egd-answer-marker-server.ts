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
}

/** Replace only verified editor-generated drawing descriptions in an in-memory DOCX copy. */
export async function prepareAnswerMarkers(buffer: Buffer,
    verifyImage: (annotation: SelectedImageAnnotation) => Promise<boolean>): Promise<PreparedAnswerMarkers> {
    const unchanged = { buffer, markers: new Map<string, EgdAnswerMarker>() };
    try {
        const zip = await JSZip.loadAsync(buffer);
        const part = zip.file(SELECTED_IMAGE_ANNOTATION_PART);
        if (!part) return unchanged;
        const text = await part.async('string');
        if (text.length > 300_000 || !text.includes('"answerGroup"')) return unchanged;
        const stored: unknown = JSON.parse(text);
        const annotation = readSelectedImageAnnotation(stored);
        if (!annotation) return unchanged;

        const raw = (stored as { shapes: { answerGroup?: unknown }[] }).shapes;
        const groups = new Map<string, SelectedImageAnnotation['shapes']>();
        for (const [index, mark] of annotation.shapes.entries()) {
            const group = raw[index].answerGroup;
            if (typeof group !== 'string' || !/^[a-f0-9]{32}$/.test(group)) continue;
            const shapes = groups.get(group) ?? [];
            shapes.push(mark);
            groups.set(group, shapes);
        }
        if (!groups.size || !await verifyImage(annotation)) return unchanged;
        const xml = await zip.file(DOCUMENT)?.async('string');
        if (!xml || xml.length > 8_000_000 || /<!DOCTYPE/i.test(xml)) return unchanged;
        let parseError = false;
        const word = new DOMParser({ errorHandler: {
            warning: () => { parseError = true; }, error: () => { parseError = true; },
            fatalError: () => { parseError = true; },
        } }).parseFromString(xml, 'text/xml');
        if (parseError || word.documentElement?.namespaceURI !== WORD || word.documentElement.localName !== 'document') return unchanged;

        const markers = new Map<string, EgdAnswerMarker>();
        const represented = new Set<string>();
        const staticDrawings = new Set<Element>();
        const markerNodes = Array.from(word.getElementsByTagNameNS(DRAWING, 'docPr'));
        for (const element of markerNodes) {
            if (element.getAttribute('name') !== PREVIEW_NAME) continue;
            const title = element.getAttribute('title') ?? '';
            const id = MARKER_TITLE.exec(title)?.[1];
            const label = element.getAttribute('descr') ?? '';
            const container = element.parentNode?.parentNode as Element | null | undefined;
            if (!container || container.namespaceURI !== WORD || container.localName !== 'drawing') continue;
            if (!title) {
                staticDrawings.add(container);
                continue;
            }
            const shapes = id ? groups.get(id) : undefined;
            if (!id || !shapes || !LABEL.test(label)) continue;
            const token = 'EGD:' + randomUUID();
            element.setAttribute('descr', token);
            markers.set(token, { id, label, shapes });
            represented.add(id);
        }
        if (!markers.size || markers.size > 128) return unchanged;
        // Keep the compatibility image when there are legacy marks or missing references.
        if (represented.size === groups.size && raw.every(mark =>
            typeof mark.answerGroup === 'string' && groups.has(mark.answerGroup))) {
            for (const drawing of staticDrawings) drawing.parentNode?.removeChild(drawing);
        }
        zip.file(DOCUMENT, new XMLSerializer().serializeToString(word));
        return { buffer: await zip.generateAsync({ type: 'nodebuffer' }), markers };
    } catch {
        // A malformed or outdated marker cannot prevent reading the ordinary answer.
        return unchanged;
    }
}
