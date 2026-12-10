'use client';

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { authenticatedFetch } from '@/lib/client-authenticated-fetch';
import {
    DEFAULT_STROKE_WIDTH, LENS_DIAMETER, MAX_BOUNDARY_POINTS, MAX_MARKS, MAX_STROKE_POINTS,
    MIN_MARK_SIZE, lensViewBox, readPilotMark, regionFromPoints, validBoundary,
    type ImagePoint, type ImageRegion, type PilotGeometry, type PilotMark,
} from '@/lib/egd-f1-pilot';
import EgdF1PilotDrawing from './EgdF1PilotDrawing';

interface Props {
    imageName: string;
    imageUrl: string;
    imageRevision: string | null;
    answerVisible: boolean;
    canEdit: boolean;
    importedAnnotation?: PilotGeometry | null;
    importedWarning?: string | null;
}

interface Draft extends PilotGeometry {
    editVersion: number;
}

type DrawTool = 'freehand' | 'line' | 'arrow' | 'ellipse' | 'rectangle' | 'bold-rectangle';
type Tool = DrawTool | 'select' | 'boundary';
type Gesture = { pointerId: number; tool: DrawTool; points: ImagePoint[] };
type Lens = { left: number; top: number; viewBox: string };

const tools: Array<[Tool, string]> = [
    ['select', '표시 선택'], ['boundary', '경계 그리기'], ['freehand', '자유곡선'], ['line', '직선'],
    ['arrow', '화살표'], ['ellipse', '타원'], ['rectangle', '사각형'], ['bold-rectangle', '굵은 사각형'],
];
const markNames = { boundary: '경계', freehand: '자유곡선', line: '직선', arrow: '화살표', ellipse: '타원', rectangle: '사각형' };
const control = 'rounded-md border border-white/30 px-2.5 py-1.5 text-xs text-white hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50';
const empty: PilotGeometry = { shapes: [] };

function gestureMark(gesture: Gesture, id: string): PilotMark | null {
    const { tool, points } = gesture;
    const from = points[0];
    const to = points[points.length - 1];
    const strokeWidth = tool === 'bold-rectangle' ? 7 : DEFAULT_STROKE_WIDTH;
    if (tool === 'ellipse' || tool === 'rectangle' || tool === 'bold-rectangle') {
        return { id, kind: tool === 'ellipse' ? 'ellipse' : 'rectangle', strokeWidth, bounds: regionFromPoints(from, to), rotation: 0 };
    }
    return { id, kind: tool, strokeWidth, points: tool === 'freehand' ? points : [from, to] };
}

function NumberSetting({ label, value, min, max, step = 1, onCommit }: {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    onCommit: (value: number) => void;
}) {
    const [input, setInput] = useState<string | null>(null);
    return (
        <label className="flex flex-col gap-0.5 text-xs text-white">
            {label}
            <input type="number" min={min} max={max} step={step}
                className="w-20 rounded border border-slate-500 bg-slate-950 px-1 py-0.5 text-white"
                value={input ?? Math.round(value * 10) / 10}
                onChange={event => setInput(event.currentTarget.value)}
                onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                onBlur={event => {
                    const next = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(next)) onCommit(Math.max(min, Math.min(max, next)));
                    setInput(null);
                }}
            />
        </label>
    );
}

export default function EgdF1PilotViewer({ imageName, imageUrl, imageRevision, answerVisible, canEdit, importedAnnotation, importedWarning }: Props) {
    const [importedView, setImportedView] = useState({ phase: answerVisible, shown: false });
    const showImported = importedView.phase === answerVisible && importedView.shown;
    const [size, setSize] = useState<{ width: number; height: number } | null>(null);
    const [published, setPublished] = useState<PilotGeometry | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [tool, setTool] = useState<Tool>('select');
    const [boundaryPoints, setBoundaryPoints] = useState<ImagePoint[]>([]);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [gesture, setGesture] = useState<Gesture | null>(null);
    const gestureRef = useRef<Gesture | null>(null);
    const markSequence = useRef(0);
    const [lens, setLens] = useState<Lens | null>(null);
    const [busy, setBusy] = useState(false);
    const [readError, setReadError] = useState(false);
    const [message, setMessage] = useState<{ text: string; error?: boolean; warning?: boolean } | null>(null);
    const query = new URLSearchParams({ imageName, imageRevision: imageRevision ?? '' }).toString();
    const endpoint = '/api/egd-dx-f1-pilot';
    const editing = draft !== null;

    useEffect(() => {
        if (!answerVisible || !imageRevision || editing) return;
        const controller = new AbortController();
        setReadError(false);
        const load = async () => {
            try {
                const response = await authenticatedFetch(endpoint + '?' + query, { signal: controller.signal });
                if (!response.ok) throw new Error('Annotation read failed');
                const data = await response.json();
                if (!controller.signal.aborted) setPublished(data.annotation);
            } catch {
                if (!controller.signal.aborted) setReadError(true);
            }
        };
        void load();
        return () => controller.abort();
    }, [answerVisible, editing, imageRevision, query]);

    const lensOpen = lens !== null;
    useEffect(() => {
        if (!lensOpen) return;
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setLens(null);
        };
        window.addEventListener('keydown', closeOnEscape);
        return () => window.removeEventListener('keydown', closeOnEscape);
    }, [lensOpen]);

    const visible = answerVisible && published?.shapes.length ? published : null;
    const geometry = draft ?? visible ?? empty;
    const importedShapes = !editing && showImported ? importedAnnotation?.shapes ?? [] : [];
    const selectedMarks = draft?.shapes.filter(mark => selectedIds.includes(mark.id)) ?? [];
    const allSelected = !!draft?.shapes.length && selectedMarks.length === draft.shapes.length;
    const selected = selectedMarks.length === 1 ? selectedMarks[0] : null;
    const box = selected && 'bounds' in selected ? selected : null;
    const boundaryReady = validBoundary(boundaryPoints);
    const canStore = !!draft && !busy && !gesture && (!boundaryPoints.length || boundaryReady)
        && (draft.editVersion > 0 || draft.shapes.length > 0 || boundaryReady);
    const previewMark = gesture ? gestureMark(gesture, 'preview') : null;

    function nextMarkId() {
        return 'mark-' + Date.now().toString(36) + '-' + (++markSequence.current).toString(36);
    }

    function setPointerGesture(next: Gesture | null) {
        gestureRef.current = next;
        setGesture(next);
    }

    function addMark(mark: PilotMark) {
        if (!draft || draft.shapes.length >= MAX_MARKS) return;
        setDraft({ ...draft, shapes: [...draft.shapes, mark] });
        setSelectedIds([mark.id]);
    }

    function pendingBoundary(): PilotMark {
        return { id: nextMarkId(), kind: 'boundary', points: boundaryPoints, strokeWidth: DEFAULT_STROKE_WIDTH };
    }

    function chooseTool(next: Tool) {
        if (busy || gestureRef.current) return;
        if (next !== tool && boundaryPoints.length > 0) {
            if (boundaryReady) addMark(pendingBoundary());
            setBoundaryPoints([]);
        }
        if (next !== 'select') setLens(null);
        setTool(next);
    }

    function clearBoundaries() {
        if (!draft) return;
        const shapes = draft.shapes.filter(mark => mark.kind !== 'boundary');
        setDraft({ ...draft, shapes });
        setBoundaryPoints([]);
        setSelectedIds(ids => ids.filter(id => shapes.some(mark => mark.id === id)));
    }

    function toggleSelection(id: string) {
        setSelectedIds(ids => ids.includes(id) ? ids.filter(selected => selected !== id) : [...ids, id]);
    }

    function deleteSelected() {
        if (!draft || !selectedIds.length) return;
        setDraft({ ...draft, shapes: draft.shapes.filter(mark => !selectedIds.includes(mark.id)) });
        setSelectedIds([]);
    }

    function updateSelected(updated: PilotMark) {
        if (!draft) return;
        setDraft({ ...draft, shapes: draft.shapes.map(mark => mark.id === updated.id ? updated : mark) });
    }

    function updateBox(field: keyof ImageRegion, pct: number) {
        if (!box) return;
        const bounds = box.bounds;
        const unit = pct / 100;
        const limit = field === 'x' ? 1 - bounds.width : field === 'y' ? 1 - bounds.height
            : field === 'width' ? 1 - bounds.x : 1 - bounds.y;
        updateSelected({ ...box, bounds: { ...bounds, [field]: Math.min(limit, unit) } });
    }

    async function startEditing() {
        setBusy(true);
        setMessage(null);
        try {
            const response = await authenticatedFetch(endpoint + '?' + query + '&edit=1');
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || '편집을 열지 못했습니다.');
            setDraft({ ...(data.annotation ?? empty), editVersion: data.editVersion });
            if (data.warning) setMessage({ text: data.warning, warning: true });
            setBoundaryPoints([]);
            setSelectedIds([]);
            setTool('select');
            setLens(null);
        } catch (cause) {
            setMessage({ text: cause instanceof Error ? cause.message : '편집을 열지 못했습니다.', error: true });
        } finally {
            setBusy(false);
        }
    }

    async function save() {
        if (!draft || !canStore) return;
        const shapes = boundaryReady ? [...draft.shapes, pendingBoundary()] : draft.shapes;
        setBusy(true);
        setMessage(null);
        try {
            const response = await authenticatedFetch(endpoint, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ imageName, imageRevision, editVersion: draft.editVersion, shapes }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || '저장에 실패했습니다.');
            setPublished(data.annotation);
            setLens(null);
            setDraft(null);
            setBoundaryPoints([]);
            setSelectedIds([]);
            setMessage({ text: '증례의 표시를 저장했습니다.' });
        } catch (cause) {
            setMessage({ text: cause instanceof Error ? cause.message : '저장에 실패했습니다.', error: true });
        } finally {
            setBusy(false);
        }
    }

    function imagePoint(event: MouseEvent<SVGSVGElement>, clamp = false): ImagePoint | null {
        const transform = event.currentTarget.getScreenCTM();
        if (!size || !transform) return null;
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
        const x = point.x / size.width;
        const y = point.y / size.height;
        if (!clamp && (x < 0 || y < 0 || x > 1 || y > 1)) return null;
        return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
    }

    function lensAt(event: MouseEvent<SVGSVGElement>): Lens | null {
        const point = imagePoint(event);
        const transform = event.currentTarget.getScreenCTM();
        if (!size || !point || !transform) return null;
        const displayScale = Math.hypot(transform.a, transform.b);
        if (!displayScale) return null;
        const radius = LENS_DIAMETER / 2;
        return {
            left: Math.max(0, Math.min(window.innerWidth - LENS_DIAMETER, event.clientX - radius)),
            top: Math.max(0, Math.min(window.innerHeight - LENS_DIAMETER, event.clientY - radius)),
            viewBox: lensViewBox(point.x * size.width, point.y * size.height, displayScale),
        };
    }

    function beginDrawing(event: PointerEvent<SVGSVGElement>) {
        if (!draft || busy || tool === 'select' || !event.isPrimary || event.button !== 0) return;
        if (draft.shapes.length >= MAX_MARKS) {
            setMessage({ text: '표시는 최대 ' + MAX_MARKS + '개까지 저장할 수 있습니다.', error: true });
            return;
        }
        const point = imagePoint(event);
        if (!point) return;
        if (tool === 'boundary') {
            if (boundaryPoints.length < MAX_BOUNDARY_POINTS) setBoundaryPoints([...boundaryPoints, point]);
            return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        setPointerGesture({ pointerId: event.pointerId, tool, points: [point, point] });
    }

    function updateGesture(event: PointerEvent<SVGSVGElement>, final = false): Gesture | null {
        const active = gestureRef.current;
        if (active?.pointerId !== event.pointerId) return null;
        const next = imagePoint(event, true);
        if (!next) return active;
        if (active.tool !== 'freehand') return { ...active, points: [active.points[0], next] };
        const last = active.points[active.points.length - 1];
        if (!final && Math.hypot(next.x - last.x, next.y - last.y) < 0.002) return active;
        const points = active.points.length >= MAX_STROKE_POINTS ? active.points.filter((_, i) => i % 2 === 0) : active.points;
        return { ...active, points: [...points, next] };
    }

    function finishDrawing(event: PointerEvent<SVGSVGElement>) {
        const ended = updateGesture(event, true);
        if (!draft || !ended) return;
        setPointerGesture(null);
        const mark = readPilotMark(gestureMark(ended, nextMarkId()));
        if (mark) addMark(mark);
    }

    return (
        <>
            <div className="relative w-full flex-1 min-h-0 overflow-hidden">
                {size ? (
                    <svg
                        aria-label={imageName + ' 전체 사진'}
                        role="img"
                        viewBox={'0 0 ' + size.width + ' ' + size.height}
                        className={'block w-full h-full ' + (draft && tool !== 'select' ? 'touch-none select-none cursor-crosshair' : 'cursor-zoom-in')}
                        onClick={event => {
                            if (!draft || tool === 'select') setLens(lensOpen ? null : lensAt(event));
                        }}
                        onPointerDown={beginDrawing}
                        onPointerMove={event => {
                            if (lensOpen) setLens(lensAt(event));
                            const next = updateGesture(event);
                            if (next && next !== gestureRef.current) setPointerGesture(next);
                        }}
                        onPointerLeave={() => setLens(null)}
                        onPointerUp={finishDrawing}
                        onPointerCancel={() => setPointerGesture(null)}
                        onLostPointerCapture={() => setPointerGesture(null)}
                    >
                        <image href={imageUrl} width={size.width} height={size.height} />
                        {importedShapes.map(mark => (
                            <EgdF1PilotDrawing key={"imported-" + mark.id} mark={mark} color="#ef4444" {...size} />
                        ))}
                        {geometry.shapes.map(mark => (
                            <EgdF1PilotDrawing key={mark.id} mark={mark} {...size}
                                selected={editing && selectedIds.includes(mark.id)}
                                onSelect={editing && tool === 'select' ? () => toggleSelection(mark.id) : undefined} />
                        ))}
                        {previewMark && <EgdF1PilotDrawing mark={previewMark} {...size} selected />}
                        {editing && boundaryPoints.length > 0 && (
                            <EgdF1PilotDrawing mark={{
                                id: 'pending-boundary', kind: 'boundary', points: boundaryPoints, strokeWidth: DEFAULT_STROKE_WIDTH,
                            }} {...size} selected />
                        )}
                        {editing && boundaryPoints.map((point, index) => (
                            <circle key={index} cx={point.x * size.width} cy={point.y * size.height}
                                r={Math.min(size.width, size.height) * 0.004} fill="#67e8f9" />
                        ))}
                    </svg>
                ) : (
                    <img src={imageUrl} alt={imageName} className="w-full h-full object-contain rounded-lg"
                        onLoad={event => {
                            const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
                            if (width && height) setSize({ width, height });
                        }} />
                )}
                {size && lens && createPortal(
                    <div aria-hidden="true" className="pointer-events-none fixed z-[100] overflow-hidden rounded-full bg-black ring-2 ring-white shadow-lg"
                        style={{ width: LENS_DIAMETER, height: LENS_DIAMETER, left: lens.left, top: lens.top }}>
                        <svg data-f1-magnifier="" viewBox={lens.viewBox} className="block w-full h-full">
                            <image href={imageUrl} width={size.width} height={size.height} />
                            {importedShapes.map(mark => (
                                <EgdF1PilotDrawing key={"imported-" + mark.id} mark={mark} color="#ef4444" {...size} />
                            ))}
                            {geometry.shapes.map(mark => (
                                <EgdF1PilotDrawing key={mark.id} mark={mark} {...size} />
                            ))}
                        </svg>
                    </div>,
                    document.body
                )}
            </div>

            {draft ? (
                <div className="flex-none max-h-[46%] w-full overflow-y-auto rounded-lg border border-white/20 bg-white/10 p-2 text-white">
                    <div className="flex flex-wrap gap-1.5" aria-label="그리기 도구">
                        {tools.map(([value, label]) => (
                            <button key={value} type="button" className={control + (tool === value ? ' bg-blue-700' : '')}
                                aria-pressed={tool === value} disabled={busy || Boolean(gesture)}
                                onClick={() => chooseTool(value)}>{label}</button>
                        ))}
                    </div>
                    <p className="my-1 text-xs" aria-live="polite">
                        {tool === 'boundary' ? '경계점을 3개 이상 찍으세요. (현재 ' + boundaryPoints.length + '개)'
                            : tool === 'select' ? '사진이나 목록에서 표시를 선택하세요. 사진을 클릭하면 2배 확대경이 켜집니다.'
                                : '사진에서 드래그하여 ' + tools.find(([value]) => value === tool)?.[1] + '을 그리세요.'}
                    </p>
                    <fieldset className="rounded border border-white/20 px-2 pb-1.5">
                        <legend className="px-1 text-xs">저장할 표시</legend>
                        <div className="max-h-24 overflow-y-auto">
                            {draft.shapes.map((mark, i) => (
                                <label key={mark.id} className="mr-3 inline-flex items-center gap-1 text-xs">
                                    <input type="checkbox" checked={selectedIds.includes(mark.id)} disabled={busy}
                                        onChange={() => toggleSelection(mark.id)} />
                                    {i + 1}. {markNames[mark.kind]}
                                </label>
                            ))}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <button type="button" className={control} disabled={busy || !draft.shapes.length}
                                onClick={() => setSelectedIds(allSelected ? [] : draft.shapes.map(mark => mark.id))}>
                                {allSelected ? '전체 선택 해제' : '전체 선택'}
                            </button>
                            <button type="button" className={control} disabled={busy || !selectedMarks.length}
                                onClick={deleteSelected}>선택한 표시 지우기</button>
                        </div>
                    </fieldset>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <button type="button" className={control} disabled={busy || boundaryPoints.length === 0}
                            onClick={() => setBoundaryPoints(boundaryPoints.slice(0, -1))}>점 되돌리기</button>
                        <button type="button" className={control}
                            disabled={busy || (!boundaryPoints.length && !draft.shapes.some(mark => mark.kind === 'boundary'))}
                            onClick={clearBoundaries}>경계 지우기</button>
                    </div>

                    {selected && !busy && (
                        <div className="my-1 flex flex-wrap gap-2" key={selected.id}>
                            <NumberSetting label="선 굵기 (px)" value={selected.strokeWidth} min={1} max={16} step={0.5}
                                onCommit={strokeWidth => updateSelected({ ...selected, strokeWidth })} />
                            {box && (
                                <>
                                    <NumberSetting label="가로 위치 (%)" value={box.bounds.x * 100} min={0} max={100}
                                        onCommit={value => updateBox('x', value)} />
                                    <NumberSetting label="세로 위치 (%)" value={box.bounds.y * 100} min={0} max={100}
                                        onCommit={value => updateBox('y', value)} />
                                    <NumberSetting label="가로 길이 (%)" value={box.bounds.width * 100} min={MIN_MARK_SIZE * 100} max={100} step={0.5}
                                        onCommit={value => updateBox('width', value)} />
                                    <NumberSetting label="세로 길이 (%)" value={box.bounds.height * 100} min={MIN_MARK_SIZE * 100} max={100} step={0.5}
                                        onCommit={value => updateBox('height', value)} />
                                    <NumberSetting label="회전 (도)" value={box.rotation} min={-180} max={180}
                                        onCommit={rotation => updateSelected({ ...box, rotation })} />
                                </>
                            )}
                        </div>
                    )}
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <button type="button" className={control} disabled={busy}
                            onClick={() => { setDraft(null); setLens(null); setPointerGesture(null); setMessage(null); }}>취소</button>
                        <button type="button" className={control + ' bg-blue-700'} disabled={!canStore}
                            onClick={save}>{busy ? '저장 중…' : '저장'}</button>
                    </div>
                </div>
            ) : (
                <div className="flex-none flex flex-wrap items-center justify-center gap-2 pt-2">
                    <button type="button" className={control} aria-pressed={showImported}
                        disabled={!importedAnnotation?.shapes.length}
                        onClick={() => setImportedView({ phase: answerVisible, shown: !showImported })}>
                        {showImported ? '표시 숨기기' : '표시보기'}
                    </button>
                    {canEdit && <button type="button" className={control} disabled={busy || !size || !imageRevision}
                        onClick={startEditing}>경계·도형 편집</button>}
                    <p className="text-white/70 text-xs">사진을 클릭하면 2배 확대경이 켜집니다. 다시 클릭하거나 Esc로 닫습니다.</p>
                </div>
            )}
            {canEdit && size && !imageRevision && (
                <p className="mt-1 text-xs text-amber-200" role="status">사진 버전을 확인하지 못했습니다. 편집하려면 증례를 다시 열어 주세요.</p>
            )}
            {readError && answerVisible && !editing && <p className="mt-1 text-sm text-amber-200" role="status">표시를 불러오지 못했습니다. 증례를 다시 열어 주세요.</p>}
            {importedWarning && <p className="mt-1 text-xs text-amber-200" role="status">{importedWarning}</p>}
            {message && <p className={'mt-1 text-sm ' + (message.error ? 'text-red-300' : message.warning ? 'text-amber-200' : 'text-green-200')}
                role={message.error ? 'alert' : 'status'}>{message.text}</p>}
        </>
    );
}
