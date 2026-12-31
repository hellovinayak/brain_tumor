import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Clock, Download, Loader2, Printer, Ruler, Sparkles } from 'lucide-react';
import { formatDate, maskUrl, Plane, Scan, sliceUrl, Status, Summary } from '../lib/api';
import { useScan } from '../lib/hooks';
import Viewer, { LABELS } from '../components/Viewer';
import { notifyDone, saveFile } from '../lib/native';
import { isNative } from '../lib/platform';

const STAGES: { id: Status; name: string; detail: string }[] = [
  { id: 'queued', name: 'Waiting', detail: 'In line for analysis' },
  { id: 'preparing', name: 'Preparing', detail: 'Reading and normalising the MRI' },
  { id: 'segmenting', name: 'Segmenting', detail: 'The AI is scanning the brain in 3D' },
  { id: 'finishing', name: 'Measuring', detail: 'Measuring each tumour region' },
];

const DEVICE: Record<string, string> = { mps: 'Apple GPU', cuda: 'NVIDIA GPU', cpu: 'CPU' };

function Progress({ scan }: { scan: Scan }) {
  const current = STAGES.findIndex((s) => s.id === scan.status);
  const percent = Math.round(scan.progress * 100);
  return (
    <section className="card card-pad mx-auto max-w-2xl" aria-live="polite">
      <div className="flex items-center gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <Loader2 className="h-6 w-6 animate-spin" />
        </span>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Analysing “{scan.label}”</h2>
          <p className="text-sm text-slate-500">
            {scan.status === 'queued' && scan.queue_position
              ? `Waiting for ${scan.queue_position - 1 > 0 ? `${scan.queue_position - 1} other scan(s)` : 'the AI to start'}…`
              : 'This usually takes 1–3 minutes. You can leave this page and come back.'}
          </p>
        </div>
      </div>

      <div className="mt-6">
        <div className="flex justify-between text-sm">
          <span className="font-medium text-slate-700">{STAGES[Math.max(current, 0)].detail}</span>
          <span className="num text-slate-500">{percent}%</span>
        </div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-brand-500 transition-[width] duration-700" style={{ width: `${Math.max(percent, 3)}%` }} />
        </div>
      </div>

      <ol className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {STAGES.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2 text-sm">
            {i < current ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : i === current ? (
              <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
            ) : (
              <span className="h-4 w-4 rounded-full border-2 border-slate-200" />
            )}
            <span className={i <= current ? 'font-medium text-slate-800' : 'text-slate-400'}>{s.name}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function locationText(s: Summary) {
  if (!s.hemisphere) return null;
  const side = s.hemisphere === 'midline' ? 'Near the midline' : `${s.hemisphere === 'right' ? 'Right' : 'Left'} side of the brain`;
  const fb = s.front_back === 'middle' ? 'central' : s.front_back === 'front' ? 'towards the front' : 'towards the back';
  return `${side}, ${fb}`;
}

function DownloadButton({ scan }: { scan: Scan }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = `${scan.label.replace(/[^\w-]+/g, '_').slice(0, 40) || scan.id}_segmentation.nii.gz`;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveFile(maskUrl(scan.id), name);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/cancel/i.test(msg)) setError('Could not save the file.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button className="btn-primary w-full" onClick={save} disabled={busy}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        {isNative ? 'Save or share segmentation' : 'Download segmentation (.nii.gz)'}
      </button>
      {error && <p className="text-sm text-rose-700">{error}</p>}
    </>
  );
}

function SummaryPanel({ scan }: { scan: Scan }) {
  const s = scan.summary!;
  const wt = s.regions.wt.volume_cm3;
  const parts = LABELS.map((l) => ({ ...l, volume: s.regions[l.key].volume_cm3 }));
  return (
    <div className="space-y-6">
      <section className={`card card-pad ${s.detected ? 'border-amber-200' : 'border-emerald-200'}`}>
        <div className="flex items-start gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${s.detected ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}>
            {s.detected ? <AlertCircle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
          </span>
          <div>
            <h2 className="font-semibold text-slate-900">{s.detected ? 'Tumour region found' : 'No tumour found'}</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              {s.detected ? locationText(s) : 'The AI did not find tumour tissue in this scan.'}
            </p>
          </div>
        </div>
        {s.detected && (
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Whole tumour</dt>
              <dd className="num mt-1 text-2xl font-bold text-slate-900">
                {wt.toFixed(1)} <span className="text-sm font-medium text-slate-500">cm³</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">Of brain volume</dt>
              <dd className="num mt-1 text-2xl font-bold text-slate-900">
                {s.tumour_percent_of_brain.toFixed(1)} <span className="text-sm font-medium text-slate-500">%</span>
              </dd>
            </div>
          </dl>
        )}
      </section>

      {s.detected && (
        <section className="card card-pad">
          <h2 className="font-semibold text-slate-900">Tumour regions</h2>
          <ul className="mt-4 space-y-4">
            {parts.map((p) => (
              <li key={p.key}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2 font-medium text-slate-800">
                    <span className={`h-3 w-3 rounded-full ${p.colour}`} />
                    {p.name}
                  </span>
                  <span className="num text-slate-700">{p.volume.toFixed(1)} cm³</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full ${p.colour}`} style={{ width: `${wt ? (100 * p.volume) / wt : 0}%` }} />
                </div>
                <p className="mt-1 text-xs text-slate-500">{s.regions[p.key].description}</p>
              </li>
            ))}
          </ul>
          <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-sm">
            <div>
              <dt className="text-slate-500">Tumour core</dt>
              <dd className="num font-semibold text-slate-800">{s.regions.tc.volume_cm3.toFixed(1)} cm³</dd>
            </div>
            {s.extent_mm && (
              <div>
                <dt className="flex items-center gap-1 text-slate-500">
                  <Ruler className="h-3.5 w-3.5" /> Size (mm)
                </dt>
                <dd className="num font-semibold text-slate-800" title="Left-right × front-back × top-bottom">
                  {Math.round(s.extent_mm.left_right)} × {Math.round(s.extent_mm.front_back)} × {Math.round(s.extent_mm.top_bottom)}
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      <section className="card card-pad space-y-3">
        <DownloadButton scan={scan} />
        {!isNative && (
          <button className="btn-secondary w-full" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print report
          </button>
        )}
        <p className="text-xs leading-relaxed text-slate-500">
          The file opens in medical viewers such as 3D Slicer or ITK-SNAP. Labels: 1 necrotic core, 2 edema, 4 enhancing tumour.
        </p>
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-surface/60 p-4 text-xs leading-relaxed text-slate-500">
        <p className="flex items-center gap-1.5 font-medium text-slate-600">
          <Clock className="h-3.5 w-3.5" /> Analysed in {s.seconds.toFixed(0)} s on {DEVICE[s.device] ?? s.device}
        </p>
        <p className="mt-1">{scan.model}</p>
        <p className="mt-2">
          AI results can be wrong. They are for research and education, not for diagnosis or treatment decisions.
        </p>
      </section>
    </div>
  );
}

/** Shown only when printing. */
function Report({ scan }: { scan: Scan }) {
  const s = scan.summary!;
  const views: Plane[] = ['axial', 'coronal', 'sagittal'];
  return (
    <div className="hidden print:block">
      <h1 className="text-xl font-bold">NeuroSeg segmentation report</h1>
      <p className="text-sm text-slate-600">
        {scan.label} · {formatDate(scan.created_at)} · {scan.model}
      </p>
      <div className="mt-5 grid grid-cols-3 gap-3">
        {views.map((p) => (
          <figure key={p} className="break-inside-avoid">
            <div className="relative aspect-square bg-black">
              <img src={sliceUrl(scan.id, p, s.best_slices[p], 'flair')} alt="" className="absolute inset-0 h-full w-full object-contain" />
              <img src={sliceUrl(scan.id, p, s.best_slices[p], 'seg')} alt="" className="absolute inset-0 h-full w-full object-contain opacity-60" />
            </div>
            <figcaption className="mt-1 text-center text-xs capitalize text-slate-600">{p} · slice {s.best_slices[p] + 1}</figcaption>
          </figure>
        ))}
      </div>
      <table className="mt-6 w-full text-sm">
        <thead>
          <tr className="border-b text-left text-slate-500">
            <th className="py-1.5">Region</th>
            <th className="py-1.5 text-right">Volume (cm³)</th>
          </tr>
        </thead>
        <tbody>
          {(['wt', 'tc', 'et', 'ncr', 'ed'] as const).map((k) => (
            <tr key={k} className="border-b border-slate-100">
              <td className="py-1.5">{s.regions[k].name}</td>
              <td className="num py-1.5 text-right">{s.regions[k].volume_cm3.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-sm">
        {s.detected ? `Location: ${locationText(s)}. ` : 'No tumour tissue found. '}
        Tumour is {s.tumour_percent_of_brain.toFixed(2)}% of brain volume ({s.brain_volume_cm3} cm³).
      </p>
      <p className="mt-6 text-xs text-slate-500">
        Generated by an AI model for research and education. Not a medical device; not for diagnosis or treatment decisions.
      </p>
    </div>
  );
}

export default function ScanPage() {
  const { id } = useParams();
  const { scan, error } = useScan(id);
  // Vibrate once when an analysis we watched finishes (app only)
  const watched = useRef(false);
  useEffect(() => {
    if (!scan) return;
    if (scan.status !== 'done' && scan.status !== 'failed') watched.current = true;
    else if (watched.current) {
      watched.current = false;
      notifyDone(scan.status === 'done');
    }
  }, [scan?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error && !scan) {
    return (
      <div className="card card-pad mx-auto max-w-lg text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-rose-500" />
        <p className="mt-3 font-semibold text-slate-900">{error}</p>
        <Link to="/history" className="btn-secondary mt-5">
          Back to history
        </Link>
      </div>
    );
  }
  if (!scan) {
    return (
      <div className="flex justify-center py-24 text-slate-400">
        <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 print:hidden sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link to="/history" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
            <ArrowLeft className="h-4 w-4" /> All scans
          </Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">{scan.label}</h1>
          <p className="text-sm text-slate-500">
            {formatDate(scan.created_at)}
            {scan.source === 'sample' && ' · public sample (Medical Segmentation Decathlon, CC BY-SA 4.0)'}
          </p>
        </div>
        {scan.status === 'done' && (
          <Link to="/" className="btn-secondary">
            <Sparkles className="h-4 w-4" />
            New scan
          </Link>
        )}
      </div>

      {scan.status === 'failed' && (
        <div className="card card-pad mx-auto max-w-2xl border-rose-200" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-6 w-6 shrink-0 text-rose-500" />
            <div>
              <h2 className="font-semibold text-slate-900">The analysis could not be completed</h2>
              <p className="mt-1 text-sm text-slate-600">{scan.error}</p>
              <Link to="/" className="btn-primary mt-4">
                Try again
              </Link>
            </div>
          </div>
        </div>
      )}

      {scan.status !== 'done' && scan.status !== 'failed' && <Progress scan={scan} />}

      {scan.status === 'done' && scan.summary && (
        <>
          <div className="grid gap-6 print:hidden lg:grid-cols-[1fr_380px]">
            <Viewer scan={scan} />
            <SummaryPanel scan={scan} />
          </div>
          <Report scan={scan} />
        </>
      )}
    </div>
  );
}
