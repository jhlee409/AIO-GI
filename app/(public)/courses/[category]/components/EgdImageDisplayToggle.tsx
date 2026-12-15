type Props = {
    size: { width: number; height: number } | null;
    shown: boolean;
    disabled: boolean;
    onToggle: () => void;
};

export default function EgdImageDisplayToggle({ size, shown, disabled, onToggle }: Props) {
    const aspect = size ? size.width / size.height : null;
    // The photo is centered inside its frame. Offset past any letterboxing.
    const position = aspect === null ? undefined : {
        right: `max(.5rem, calc((100% - ${aspect} * 100cqh) / 2 + .5rem))`,
        top: `max(.5rem, calc((100% - 100cqw / ${aspect}) / 2 + .5rem))`,
    };

    return (
        <button type="button" aria-pressed={shown} disabled={disabled} style={position}
            className="absolute right-2 top-2 z-10 rounded-md border border-white/40 bg-slate-950/85 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-60"
            onClick={onToggle}>
            {shown ? '마커 숨기기' : '마커 보이기'}
        </button>
    );
}
