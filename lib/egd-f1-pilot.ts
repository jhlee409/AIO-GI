import { displayEgdMonthCode } from './egd-completion.ts';

export interface ImagePoint {
    x: number;
    y: number;
}

export interface ImageRegion extends ImagePoint {
    width: number;
    height: number;
}

export type PathKind = 'boundary' | 'freehand' | 'line' | 'arrow';
export type BoxKind = 'ellipse' | 'rectangle';

interface MarkStyle {
    id: string;
    strokeWidth: number;
    color?: string;
}

export interface PilotPath extends MarkStyle {
    kind: PathKind;
    points: ImagePoint[];
}

export interface PilotBox extends MarkStyle {
    kind: BoxKind;
    bounds: ImageRegion;
    rotation: number;
}

export type PilotMark = PilotPath | PilotBox;

export interface PilotGeometry {
    shapes: PilotMark[];
}

export interface F1PilotAnnotation extends PilotGeometry {
    imageName: string;
    imageRevision: string;
    editVersion: number;
}

export const EGD_STORAGE_ROOT = 'EGD_Dx_training';

/** Resolve actual stored spelling (legacy or padded) inside the canonical month folder. */
export function egdStoragePath(level: 'F1' | 'F2', kind: 'images' | 'instructions', filename: string): string | null {
    if (!filename || filename.length > 200 || /[\/\\\x00-\x1f]/.test(filename) || filename.includes('..')) return null;
    const match = /^(?:F[12][\s_-]+)?(\d{1,2})\s*월[\s_-]+/.exec(filename);
    if (!match || Number(match[1]) < 4 || Number(match[1]) > 14) return null;
    return EGD_STORAGE_ROOT + '/' + String(Number(match[1])).padStart(2, '0') + '월/' + level + '/' + kind + '/' + filename;
}

export const EGD_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.bmp', '.gif', '.webp'];
export const MAX_BOUNDARY_POINTS = 100;
export const MAX_STROKE_POINTS = 240;
export const MAX_MARKS = 32;
export const MIN_MARK_SIZE = 0.005;
export const DEFAULT_STROKE_WIDTH = 2.5;
export const LENS_DIAMETER = 600;
export const LENS_MAGNIFICATION = 2;

function inImage(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isPoint(value: unknown): value is ImagePoint {
    if (!value || typeof value !== 'object') return false;
    const point = value as Partial<ImagePoint>;
    return inImage(point.x) && inImage(point.y);
}

export function validBoundary(points: unknown): points is ImagePoint[] {
    if (!Array.isArray(points) || points.length < 3 || points.length > MAX_BOUNDARY_POINTS || !points.every(isPoint)) {
        return false;
    }
    const area = points.reduce((sum, point, i) => {
        const next = points[(i + 1) % points.length];
        return sum + point.x * next.y - next.x * point.y;
    }, 0);
    return Math.abs(area) > 0.00001;
}

export function validRegion(value: unknown, minSize = 0.01): value is ImageRegion {
    if (!isPoint(value)) return false;
    const { x, y, width, height } = value as ImageRegion;
    return inImage(width) && inImage(height) && width >= minSize && height >= minSize
        && x + width <= 1 + Number.EPSILON && y + height <= 1 + Number.EPSILON;
}

function copyRegion({ x, y, width, height }: ImageRegion): ImageRegion {
    return { x, y, width, height };
}

function copyPoints(points: ImagePoint[]): ImagePoint[] {
    return points.map(({ x, y }) => ({ x, y }));
}

function validPath(kind: PathKind, points: unknown): points is ImagePoint[] {
    if (kind === 'boundary') return validBoundary(points);
    if (!Array.isArray(points) || points.length < 2 || points.length > MAX_STROKE_POINTS || !points.every(isPoint)) {
        return false;
    }
    if (kind !== 'freehand' && points.length !== 2) return false;
    return points.some(point => Math.hypot(point.x - points[0].x, point.y - points[0].y) >= MIN_MARK_SIZE);
}

export function isMarkerColor(value: unknown): value is string {
    return typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value);
}

export function readPilotMark(value: unknown): PilotMark | null {
    if (!value || typeof value !== 'object') return null;
    const { id, kind, strokeWidth, points, bounds, rotation, color } = value as Record<string, unknown>;
    if (typeof id !== 'string' || !/^[\w:-]{1,80}$/.test(id) || typeof strokeWidth !== 'number'
        || !Number.isFinite(strokeWidth) || strokeWidth < 1 || strokeWidth > 16
        || (color !== undefined && !isMarkerColor(color))) return null;
    const colorStyle = isMarkerColor(color) ? { color: color.toLowerCase() } : {};

    if (kind === 'ellipse' || kind === 'rectangle') {
        if (!validRegion(bounds, MIN_MARK_SIZE) || typeof rotation !== 'number'
            || !Number.isFinite(rotation) || rotation < -180 || rotation > 180) return null;
        return { id, kind, strokeWidth, ...colorStyle, bounds: copyRegion(bounds), rotation };
    }

    if (kind !== 'boundary' && kind !== 'freehand' && kind !== 'line' && kind !== 'arrow') return null;
    return validPath(kind, points) ? { id, kind, strokeWidth, ...colorStyle, points: copyPoints(points) } : null;
}

export function readPilotGeometry(value: unknown): PilotGeometry | null {
    if (!value || typeof value !== 'object') return null;
    const { boundary, shapes } = value as Record<string, unknown>;

    if (shapes === undefined && validBoundary(boundary)) {
        return {
            shapes: [{ id: 'legacy-boundary', kind: 'boundary', strokeWidth: DEFAULT_STROKE_WIDTH, points: copyPoints(boundary) }],
        };
    }
    if (!Array.isArray(shapes) || shapes.length > MAX_MARKS) return null;

    const parsed: PilotMark[] = [];
    const ids = new Set<string>();
    for (const item of shapes) {
        const mark = readPilotMark(item);
        if (!mark || ids.has(mark.id)) return null;
        parsed.push(mark);
        ids.add(mark.id);
    }
    return { shapes: parsed };
}

export function regionFromPoints(start: ImagePoint, end: ImagePoint): ImageRegion {
    return {
        x: Math.min(start.x, end.x),
        y: Math.min(start.y, end.y),
        width: Math.abs(start.x - end.x),
        height: Math.abs(start.y - end.y),
    };
}

export function lensViewBox(x: number, y: number, imageScale: number): string {
    const span = LENS_DIAMETER / (LENS_MAGNIFICATION * imageScale);
    return [x - span / 2, y - span / 2, span, span].join(' ');
}

export function f1ImageFileName(imageName: unknown, imageRevision: unknown): string | null {
    if (typeof imageName !== 'string' || !imageName || imageName.length > 180
        || /[\\/\x00-\x1f]/.test(imageName) || imageName.includes('..') || typeof imageRevision !== 'string') {
        return null;
    }

    const match = /^(\d{1,30}):(.+)$/.exec(imageRevision);
    if (!match) return null;
    return EGD_IMAGE_EXTENSIONS.some(ext => displayEgdMonthCode(match[2]) === displayEgdMonthCode(imageName + ext)) ? match[2] : null;
}
