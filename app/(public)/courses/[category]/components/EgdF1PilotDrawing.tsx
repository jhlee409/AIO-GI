import type { PilotMark } from '@/lib/egd-f1-pilot';

interface Props {
    mark: PilotMark;
    width: number;
    height: number;
    selected?: boolean;
    color?: string;
    onSelect?: () => void;
}

export default function EgdF1PilotDrawing({ mark, width, height, selected, onSelect, color = '#facc15' }: Props) {
    const style = {
        fill: 'none',
        stroke: selected ? '#67e8f9' : color,
        strokeWidth: mark.strokeWidth,
        strokeLinecap: 'round' as const,
        strokeLinejoin: 'round' as const,
        vectorEffect: 'non-scaling-stroke',
    };
    let drawing;
    if (mark.kind === 'ellipse' || mark.kind === 'rectangle') {
        const x = mark.bounds.x * width;
        const y = mark.bounds.y * height;
        const w = mark.bounds.width * width;
        const h = mark.bounds.height * height;
        const cx = x + w / 2;
        const cy = y + h / 2;
        const transform = 'rotate(' + mark.rotation + ' ' + cx + ' ' + cy + ')';
        drawing = mark.kind === 'ellipse'
            ? <ellipse {...style} cx={cx} cy={cy} rx={w / 2} ry={h / 2} transform={transform} />
            : <rect {...style} x={x} y={y} width={w} height={h} transform={transform} />;
    } else if (mark.kind === 'arrow') {
        const [start, tip] = mark.points;
        const startX = start.x * width;
        const startY = start.y * height;
        const tipX = tip.x * width;
        const tipY = tip.y * height;
        const dx = tipX - startX;
        const dy = tipY - startY;
        const length = Math.hypot(dx, dy);
        if (length === 0) return null;
        const head = Math.min(length * 0.42, Math.min(width, height) * 0.06);
        const baseX = tipX - (dx / length) * head;
        const baseY = tipY - (dy / length) * head;
        const wingX = (-dy / length) * head * 0.5;
        const wingY = (dx / length) * head * 0.5;
        const shaftX = wingX * 0.46;
        const shaftY = wingY * 0.46;
        const outline = [
            [tipX, tipY],
            [baseX + wingX, baseY + wingY],
            [baseX + shaftX, baseY + shaftY],
            [startX + shaftX, startY + shaftY],
            [startX - shaftX, startY - shaftY],
            [baseX - shaftX, baseY - shaftY],
            [baseX - wingX, baseY - wingY],
        ];
        const d = outline.map(([x, y], index) => (index ? 'L ' : 'M ') + x + ' ' + y).join(' ') + ' Z';
        drawing = <path {...style} d={d} />;
    } else if ('points' in mark) {
        const d = mark.points.map((point, index) =>
            (index === 0 ? 'M ' : 'L ') + (point.x * width) + ' ' + (point.y * height)
        ).join(' ');
        drawing = <path {...style} d={d + (mark.kind === 'boundary' && mark.points.length >= 3 ? ' Z' : '')} />;
    }
    return (
        <g data-mark-kind={mark.kind} data-mark-id={mark.id} onClick={onSelect ? event => {
            event.stopPropagation();
            onSelect();
        } : undefined}
            pointerEvents={onSelect ? 'visibleStroke' : 'none'}>
            {drawing}
        </g>
    );
}

