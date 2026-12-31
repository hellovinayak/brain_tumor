import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Brain, ChevronRight, Loader2, Plus, Trash2 } from 'lucide-react';
import { api, ApiError, formatDate, isActive, Scan, sliceUrl } from '../lib/api';

function Thumb({ scan }: { scan: Scan }) {
  const s = scan.summary;
  if (scan.status !== 'done' || !s) {
    return (
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
        {isActive(scan.status) ? <Loader2 className="h-5 w-5 animate-spin" /> : <Brain className="h-5 w-5" />}
      </span>
    );
  }
  const i = s.best_slices.axial;
  return (
    <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-black">
      <img src={sliceUrl(scan.id, 'axial', i, 'flair')} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
      <img src={sliceUrl(scan.id, 'axial', i, 'seg')} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" loading="lazy" />
    </span>
  );
}

function StatusBadge({ scan }: { scan: Scan }) {
  if (scan.status === 'done') {
    return scan.summary?.detected ? (
      <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 ring-1 ring-amber-200">Tumour found</span>
    ) : (
      <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">No tumour</span>
    );
  }
  if (scan.status === 'failed') return <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 ring-1 ring-rose-200">Failed</span>;
  return <span className="rounded-full bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-700 ring-1 ring-sky-200">Analysing {Math.round(scan.progress * 100)}%</span>;
}

export default function HistoryPage() {
  const [scans, setScans] = useState<Scan[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = () =>
      api.scans().then(
        (list) => {
          if (cancelled) return;
          setScans(list);
          setError(null);
          if (list.some((s) => isActive(s.status))) timer = window.setTimeout(load, 2000);
        },
        (err) => !cancelled && setError(err instanceof ApiError ? err.message : 'Could not load scans.'),
      );
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const remove = async (scan: Scan) => {
    if (!window.confirm(`Delete “${scan.label}” and its results? This cannot be undone.`)) return;
    try {
      await api.deleteScan(scan.id);
      setScans((list) => list?.filter((s) => s.id !== scan.id) ?? null);
    } catch (err) {
      window.alert(err instanceof ApiError ? err.message : 'Could not delete the scan.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Scan history</h1>
          <p className="mt-1 text-slate-600">All analysed scans on this server.</p>
        </div>
        <Link to="/" className="btn-primary">
          <Plus className="h-4 w-4" /> New scan
        </Link>
      </div>

      {error && (
        <p className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">
          <AlertCircle className="h-4 w-4" /> {error}
        </p>
      )}

      {!scans && !error && (
        <div className="flex justify-center py-16 text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading" />
        </div>
      )}

      {scans && scans.length === 0 && (
        <div className="card card-pad flex flex-col items-center py-14 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
            <Brain className="h-7 w-7" />
          </span>
          <p className="mt-4 font-semibold text-slate-900">No scans yet</p>
          <p className="mt-1 text-sm text-slate-500">Upload an MRI or try the sample case to see results here.</p>
          <Link to="/" className="btn-primary mt-5">
            Analyse a scan
          </Link>
        </div>
      )}

      {scans && scans.length > 0 && (
        <ul className="card divide-y divide-slate-100">
          {scans.map((scan) => (
            <li key={scan.id} className="flex items-center gap-4 p-4">
              <Link to={`/scans/${scan.id}`} className="flex min-w-0 flex-1 items-center gap-4 rounded-xl">
                <Thumb scan={scan} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">{scan.label}</p>
                  <p className="text-sm text-slate-500">{formatDate(scan.created_at)}</p>
                </div>
                <div className="hidden text-right sm:block">
                  {scan.summary?.detected && (
                    <p className="num text-sm font-semibold text-slate-800">{scan.summary.regions.wt.volume_cm3.toFixed(1)} cm³</p>
                  )}
                  {scan.summary?.detected && <p className="text-xs text-slate-500">whole tumour</p>}
                </div>
                <StatusBadge scan={scan} />
                <ChevronRight className="h-5 w-5 text-slate-300" />
              </Link>
              <button
                className="btn-ghost p-2 text-slate-400 hover:text-rose-600"
                onClick={() => remove(scan)}
                aria-label={`Delete ${scan.label}`}
                disabled={isActive(scan.status) && scan.status !== 'queued'}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
