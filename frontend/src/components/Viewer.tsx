import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair, Eye, EyeOff } from 'lucide-react';
import { Plane, Scan, Sequence, SEQUENCE_INFO, sliceUrl } from '../lib/api';

export const LABELS = [
  { value: 1, key: 'ncr', name: 'Necrotic core', colour: 'bg-region-ncr' },
  { value: 2, key: 'ed', name: 'Edema (swelling)', colour: 'bg-region-ed' },
  { value: 4, key: 'et', name: 'Enhancing tumour', colour: 'bg-region-et' },
] as const;

type Overlay = 'seg' | 'prob' | 'none';

const PLANES: { id: Plane; name: string; hint: string }[] = [
  { id: 'axial', name: 'Axial', hint: 'Top-down' },
  { id: 'coronal', name: 'Coronal', hint: 'Front view' },
  { id: 'sagittal', name: 'Sagittal', hint: 'Side view' },
];

// Orientation markers (radiological convention: patient's right on screen left)
const MARKERS: Record<Plane, [string, string, string, string]> = {
  axial: ['A', 'P', 'R', 'L'],
  coronal: ['S', 'I', 'R', 'L'],
  sagittal: ['S', 'I', 'A', 'P'],
};

const SIZE_INDEX: Record<Plane, number> = { sagittal: 0, coronal: 1, axial: 2 };

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; name: string; hint?: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-slate-100 p-1">
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          title={o.hint}
          onClick={() => onChange(o.id)}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
            value === o.id ? 'bg-surface text-slate-900 shadow-card' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {o.name}
        </button>
      ))}
    </div>
  );
}

export default function Viewer({ scan }: { scan: Scan }) {
  const summary = scan.summary!;
  const [plane, setPlane] = useState<Plane>('axial');
  const [indices, setIndices] = useState<Record<Plane, number>>(summary.best_slices);
  const [sequence, setSequence] = useState<Sequence>('flair');
  const [overlay, setOverlay] = useState<Overlay>('seg');
  const [opacity, setOpacity] = useState(0.55);
  const [visible, setVisible] = useState<number[]>([1, 2, 4]);
  const stageRef = useRef<HTMLDivElement>(null);

  const count = summary.shape[SIZE_INDEX[plane]];
  const index = indices[plane];

  const go = useCallback(
    (delta: number) => setIndices((prev) => ({ ...prev, [plane]: Math.min(count - 1, Math.max(0, prev[plane] + delta)) })),
    [plane, count],
  );

  // Mouse wheel / trackpad scrolls through slices
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let acc = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      acc += e.deltaY;
      if (Math.abs(acc) >= 30) {
        go(acc > 0 ? 1 : -1);
        acc = 0;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [go]);

  // Touch / pen: swipe left or right on the image to move through slices (vertical swipes still scroll the page)
  const drag = useRef<{ x: number; id: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    drag.current = { x: e.clientX, id: e.pointerId };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const steps = Math.trunc((e.clientX - d.x) / 10);
    if (steps) {
      go(steps);
      d.x += steps * 10;
    }
  };
  const endDrag = () => {
    drag.current = null;
  };

  // Preload nearby slices so scrolling is smooth
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (let d = -8; d <= 8; d++) {
        const i = index + d;
        if (d === 0 || i < 0 || i >= count) continue;
        new Image().src = sliceUrl(scan.id, plane, i, sequence);
        if (overlay !== 'none') new Image().src = sliceUrl(scan.id, plane, i, overlay, overlay === 'seg' ? visible : undefined);
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [scan.id, plane, index, sequence, overlay, visible, count]);

  const base = sliceUrl(scan.id, plane, index, sequence);
  const layer = overlay === 'none' ? null : sliceUrl(scan.id, plane, index, overlay, overlay === 'seg' ? visible : undefined);
  const [top, bottom, left, right] = MARKERS[plane];
  const sequenceOptions = useMemo(
    () => (Object.keys(SEQUENCE_INFO) as Sequence[]).map((s) => ({ id: s, name: s === 't1ce' ? 'T1ce' : SEQUENCE_INFO[s].name })),
    [],
  );

  return (
    <section className="card overflow-hidden" aria-label="MRI viewer">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
        <Segmented label="View" value={plane} options={PLANES} onChange={setPlane} />
        <Segmented label="MRI sequence" value={sequence} options={sequenceOptions} onChange={setSequence} />
      </div>

      <div
        ref={stageRef}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        style={{ touchAction: 'pan-y' }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') (e.preventDefault(), go(1));
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') (e.preventDefault(), go(-1));
        }}
        aria-label={`${plane} slice ${index + 1} of ${count}. Use arrow keys or scroll to move.`}
        className="relative flex aspect-square w-full md:aspect-auto md:h-[min(70vh,600px)] md:min-h-[360px] select-none items-center justify-center bg-black"
      >
        <div className="relative h-full w-full">
          <img src={base} alt={`${SEQUENCE_INFO[sequence].name} ${plane} slice ${index + 1}`} className="absolute inset-0 h-full w-full object-contain" draggable={false} />
          {layer && (
            <img
              src={layer}
              alt=""
              aria-hidden
              className="absolute inset-0 h-full w-full object-contain"
              style={{ opacity }}
              draggable={false}
            />
          )}
        </div>
        <span className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 text-xs font-semibold text-white/70">{top}</span>
        <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 text-xs font-semibold text-white/70">{bottom}</span>
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-white/70">{left}</span>
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-white/70">{right}</span>
        <span className="num pointer-events-none absolute left-3 top-3 rounded-md bg-black/50 px-2 py-1 text-xs text-white/90">
          Slice {index + 1} / {count}
        </span>
      </div>

      <div className="space-y-4 p-4">
        <div className="flex items-center gap-3">
          <button className="btn-secondary p-2" onClick={() => go(-1)} aria-label="Previous slice" disabled={index === 0}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <input
            type="range"
            min={0}
            max={count - 1}
            value={index}
            onChange={(e) => setIndices((prev) => ({ ...prev, [plane]: Number(e.target.value) }))}
            className="h-2 flex-1 cursor-pointer accent-brand-600"
            aria-label="Slice"
          />
          <button className="btn-secondary p-2" onClick={() => go(1)} aria-label="Next slice" disabled={index === count - 1}>
            <ChevronRight className="h-4 w-4" />
          </button>
          {summary.detected && (
            <button
              className="btn-secondary whitespace-nowrap"
              onClick={() => setIndices((prev) => ({ ...prev, [plane]: summary.best_slices[plane] }))}
              title="Jump to the slice where the tumour is largest"
            >
              <Crosshair className="h-4 w-4" />
              <span className="hidden sm:inline">Largest tumour slice</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Segmented
            label="Overlay"
            value={overlay}
            onChange={setOverlay}
            options={[
              { id: 'seg', name: 'Tumour regions' },
              { id: 'prob', name: 'AI confidence', hint: 'How sure the model is that each voxel is tumour' },
              { id: 'none', name: 'Off' },
            ]}
          />
          {overlay !== 'none' && (
            <label className="flex items-center gap-3 text-sm text-slate-600">
              Opacity
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="w-32 accent-brand-600"
              />
            </label>
          )}
        </div>

        {overlay === 'seg' && (
          <div className="flex flex-wrap gap-2" aria-label="Show or hide regions">
            {LABELS.map((l) => {
              const on = visible.includes(l.value);
              return (
                <button
                  key={l.value}
                  onClick={() => setVisible(on ? visible.filter((v) => v !== l.value) : [...visible, l.value].sort())}
                  aria-pressed={on}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors ${
                    on ? 'border-slate-300 bg-surface text-slate-800' : 'border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  <span className={`h-3 w-3 rounded-full ${l.colour} ${on ? '' : 'opacity-30'}`} />
                  {l.name}
                  {on ? <Eye className="h-3.5 w-3.5 text-slate-400" /> : <EyeOff className="h-3.5 w-3.5" />}
                </button>
              );
            })}
          </div>
        )}
        {overlay === 'prob' && (
          <div className="flex items-center gap-3 text-xs text-slate-500">
            <span>Less sure</span>
            <span className="h-2.5 w-40 rounded-full bg-gradient-to-r from-yellow-200 via-orange-400 to-red-600" />
            <span>Very sure</span>
          </div>
        )}
        <p className="text-xs text-slate-400">Tip: scroll over the image, use the arrow keys, or swipe left and right on a touch screen to move through slices.</p>
      </div>
    </section>
  );
}
