import { DragEvent, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ChevronRight, FileUp, FlaskConical, Layers, Loader2, ShieldCheck, Trash2, UploadCloud } from 'lucide-react';
import { api, ApiError, formatSize, guessRole, isNifti, Role, Sequence, SEQUENCE_INFO } from '../lib/api';
import { useHealth } from '../lib/hooks';
import { isNative } from '../lib/platform';

interface PickedFile {
  file: File;
  role: Role | '';
}

const SEQUENCES: Sequence[] = ['flair', 't1ce', 't1', 't2'];
const ROLE_LABEL: Record<Role, string> = {
  flair: 'FLAIR',
  t1ce: 'T1 with contrast',
  t1: 'T1',
  t2: 'T2',
  stack: 'All 4 in one file',
};

function Steps({ current }: { current: number }) {
  const steps = ['Add MRI files', 'AI analysis', 'Review results'];
  return (
    <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Progress">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
          <span
            className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
              i === current ? 'bg-brand-600 text-white' : 'bg-surface text-slate-500 ring-1 ring-slate-200'
            }`}
            aria-current={i === current ? 'step' : undefined}
          >
            {i + 1}
          </span>
          <span className={i === current ? 'font-semibold text-slate-900' : 'text-slate-500'}>{s}</span>
          {i < steps.length - 1 && <span className="mx-1 hidden h-px w-8 bg-slate-300 sm:block" />}
        </li>
      ))}
    </ol>
  );
}

export default function NewScanPage() {
  const navigate = useNavigate();
  const { health, offline } = useHealth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [label, setLabel] = useState('');
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);
  const [uploading, setUploading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startingSample, setStartingSample] = useState(false);

  const addFiles = (list: FileList | File[]) => {
    const incoming = Array.from(list);
    const bad = incoming.filter((f) => !isNifti(f.name)).map((f) => f.name);
    setRejected(bad);
    setError(null);
    setFiles((current) => {
      const next = [...current];
      for (const file of incoming.filter((f) => isNifti(f.name))) {
        if (next.some((p) => p.file.name === file.name && p.file.size === file.size)) continue;
        let role: Role | '' = guessRole(file.name) ?? '';
        if (role && next.some((p) => p.role === role)) role = '';
        next.push({ file, role });
      }
      // A single file with no sequence in its name is most likely a 4D stack
      if (next.length === 1 && !next[0].role) next[0] = { ...next[0], role: 'stack' };
      return next;
    });
  };

  const setRole = (index: number, role: Role | '') =>
    setFiles((current) =>
      current.map((p, i) => (i === index ? { ...p, role } : role && p.role === role ? { ...p, role: '' } : p)),
    );

  const assigned = Object.fromEntries(files.filter((p) => p.role).map((p) => [p.role, p.file])) as Partial<Record<Role, File>>;
  const usingStack = Boolean(assigned.stack);
  const missing = usingStack ? [] : SEQUENCES.filter((s) => !assigned[s]);
  const ready = files.length > 0 && missing.length === 0 && !files.some((p) => !p.role && !usingStack);
  const serverReady = Boolean(health?.model_loaded) && !offline;

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  const start = async () => {
    setError(null);
    setUploading(0);
    try {
      const upload = usingStack ? { stack: assigned.stack } : Object.fromEntries(SEQUENCES.map((s) => [s, assigned[s]]));
      const scan = await api.upload(upload, label, setUploading);
      navigate(`/scans/${scan.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
      setUploading(null);
    }
  };

  const startSample = async () => {
    setError(null);
    setStartingSample(true);
    try {
      const scan = await api.sample();
      navigate(`/scans/${scan.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start the sample.');
      setStartingSample(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Analyse a brain MRI</h1>
          <p className="mt-2 max-w-2xl text-slate-600">
            Upload the four MRI sequences of one patient. The AI outlines the tumour in 3D and measures each part of it.
          </p>
        </div>
        <div className="hidden sm:block">
          <Steps current={0} />
        </div>
      </div>

      {/* Phones: the quickest way in, right at the top */}
      <button
        className="card flex w-full items-center gap-4 p-4 text-left lg:hidden"
        onClick={startSample}
        disabled={!serverReady || !health?.sample_available || startingSample}
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
          {startingSample ? <Loader2 className="h-5 w-5 animate-spin" /> : <FlaskConical className="h-5 w-5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900">Try a sample scan</span>
          <span className="block text-sm text-slate-500">See the AI work on a public brain MRI</span>
        </span>
        <ChevronRight className="h-5 w-5 text-slate-300" />
      </button>

      {(offline || (health && !health.model_loaded)) && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="alert">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">{offline ? 'The analysis server is not reachable' : 'The AI model is not loaded'}</p>
            <p className="mt-0.5">
              {offline
                ? 'Start the backend (see README), then refresh this page.'
                : health?.model_error ?? 'Download the model weights, then restart the server.'}
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <section className="card card-pad space-y-6" aria-labelledby="upload-title">
          <div>
            <h2 id="upload-title" className="text-lg font-semibold text-slate-900">
              1. Add MRI files
            </h2>
            <p className="mt-1 text-sm text-slate-500">NIfTI format (.nii or .nii.gz). Select all files at once; we recognise each sequence by its name.</p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), inputRef.current?.click())}
            role="button"
            tabIndex={0}
            aria-label="Choose MRI files"
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
              dragging ? 'border-brand-500 bg-brand-50' : 'border-slate-300 bg-slate-50/60 hover:border-brand-400 hover:bg-brand-50/40'
            }`}
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-surface text-brand-600 shadow-card">
              <UploadCloud className="h-7 w-7" />
            </span>
            <p className="mt-4 text-base font-semibold text-slate-800 [@media(pointer:coarse)]:hidden">Drag and drop files here</p>
            <p className="mt-1 text-sm text-slate-500 [@media(pointer:coarse)]:hidden">
              or <span className="font-semibold text-brand-700 underline underline-offset-2">browse your computer</span>
            </p>
            <p className="mt-4 hidden text-base font-semibold text-slate-800 [@media(pointer:coarse)]:block">Tap to choose MRI files</p>
            <p className="mt-1 hidden text-sm text-slate-500 [@media(pointer:coarse)]:block">From Files, Drive or Downloads</p>
            <p className="mt-3 text-xs text-slate-400">Up to {health?.max_file_mb ?? 200} MB per file</p>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={isNative ? undefined : '.nii,.gz,application/gzip'}
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {rejected.length > 0 && (
            <p className="flex items-center gap-2 text-sm text-rose-700" role="alert">
              <AlertCircle className="h-4 w-4" />
              Skipped (not NIfTI): {rejected.join(', ')}
            </p>
          )}

          {files.length > 0 && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-700">Your files</h3>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {files.map((p, i) => (
                  <li key={p.file.name + p.file.size} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
                        <FileUp className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-800">{p.file.name}</p>
                        <p className="text-xs text-slate-500">{formatSize(p.file.size)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="sr-only" htmlFor={`role-${i}`}>
                        Sequence for {p.file.name}
                      </label>
                      <select
                        id={`role-${i}`}
                        value={p.role}
                        onChange={(e) => setRole(i, e.target.value as Role | '')}
                        className={`input w-48 py-2 ${!p.role ? 'border-amber-300 bg-amber-50' : ''}`}
                      >
                        <option value="">Choose sequence…</option>
                        {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                      <button
                        className="btn-ghost p-2"
                        onClick={() => setFiles(files.filter((_, j) => j !== i))}
                        aria-label={`Remove ${p.file.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!usingStack && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-700">Checklist</h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {SEQUENCES.map((s) => {
                  const file = assigned[s];
                  return (
                    <li
                      key={s}
                      className={`flex items-start gap-3 rounded-xl border p-3 ${file ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-surface'}`}
                    >
                      {file ? (
                        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-label="Added" />
                      ) : (
                        <span className="mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 border-slate-300" aria-label="Missing" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800">{SEQUENCE_INFO[s].name}</p>
                        <p className="truncate text-xs text-slate-500">{file ? file.name : SEQUENCE_INFO[s].hint}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {usingStack && (
            <p className="flex items-start gap-2 rounded-xl border border-brand-100 bg-brand-50 p-3 text-sm text-brand-900">
              <Layers className="mt-0.5 h-4 w-4 shrink-0" />
              One 4D file with all four sequences, in the order FLAIR, T1, T1 contrast, T2 (Medical Segmentation Decathlon format).
            </p>
          )}

          <div>
            <label htmlFor="label" className="label">
              Case name <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              id="label"
              className="input"
              maxLength={60}
              placeholder="e.g. Case 12, follow-up March"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <p className="mt-1.5 text-xs text-slate-500">Do not enter patient names or ID numbers.</p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-500">
              {ready
                ? 'Ready. Analysis takes about 1–3 minutes.'
                : missing.length
                  ? `Still needed: ${missing.map((s) => SEQUENCE_INFO[s].name).join(', ')}`
                  : 'Add your MRI files to begin.'}
            </p>
            <button className="btn-primary px-6 py-3 text-base" disabled={!ready || !serverReady || uploading !== null} onClick={start}>
              {uploading !== null ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Uploading {Math.round(uploading * 100)}%
                </>
              ) : (
                'Start analysis'
              )}
            </button>
          </div>
        </section>

        <aside className="space-y-6">
          <section className="card card-pad hidden lg:block">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <FlaskConical className="h-5 w-5" />
            </span>
            <h2 className="mt-3 font-semibold text-slate-900">No MRI files? Try a sample</h2>
            <p className="mt-1 text-sm text-slate-600">Runs the AI on a public, anonymised brain scan so you can see how it works.</p>
            <button
              className="btn-secondary mt-4 w-full"
              onClick={startSample}
              disabled={!serverReady || !health?.sample_available || startingSample}
              title={health && !health.sample_available ? 'No sample installed (python scripts/download_sample.py)' : undefined}
            >
              {startingSample && <Loader2 className="h-4 w-4 animate-spin" />}
              Analyse sample case
            </button>
          </section>

          <section className="card card-pad">
            <h2 className="font-semibold text-slate-900">What you need</h2>
            <ul className="mt-3 space-y-3 text-sm">
              {SEQUENCES.map((s) => (
                <li key={s} className="flex gap-3">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />
                  <span>
                    <span className="font-medium text-slate-800">{SEQUENCE_INFO[s].name}</span>
                    <span className="text-slate-500"> · {SEQUENCE_INFO[s].hint}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs leading-relaxed text-slate-500">
              Scans should be skull-stripped and aligned to each other, like the BraTS dataset.
            </p>
          </section>

          <section className="flex gap-3 rounded-2xl border border-slate-200/80 bg-surface/60 p-4 text-sm text-slate-600">
            <ShieldCheck className="h-5 w-5 shrink-0 text-brand-600" />
            <p>Files are processed on this server only. The original uploads are deleted after analysis.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
