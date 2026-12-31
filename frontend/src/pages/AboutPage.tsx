import { Link } from 'react-router-dom';
import { Activity, Brain, Cpu, FileScan, ShieldAlert } from 'lucide-react';
import { useHealth } from '../lib/hooks';
import { LABELS } from '../components/Viewer';

const STEPS = [
  { icon: FileScan, title: 'Four MRI sequences', text: 'FLAIR, T1, T1 with contrast and T2 each show different tissue. Together they give the model a full picture.' },
  { icon: Brain, title: 'Swin UNETR looks in 3D', text: 'A transformer encoder reads 128×128×128 blocks of the brain; a CNN decoder draws the tumour outline voxel by voxel.' },
  { icon: Activity, title: 'Regions are measured', text: 'Volumes are counted from voxel size, and the tumour’s side and position are found from the scan orientation.' },
];

export default function AboutPage() {
  const { health } = useHealth();
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">How it works</h1>
        <p className="mt-2 text-slate-600">
          NeuroSeg segments brain tumours (gliomas) in multi-sequence MRI using the Swin UNETR deep-learning model, trained on the BraTS 2021 dataset.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <section key={title} className="card card-pad">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Icon className="h-5 w-5" />
            </span>
            <h2 className="mt-3 font-semibold text-slate-900">
              {i + 1}. {title}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{text}</p>
          </section>
        ))}
      </div>

      <section className="card card-pad">
        <h2 className="font-semibold text-slate-900">What the colours mean</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-3">
          {LABELS.map((l) => (
            <li key={l.value} className="flex gap-3">
              <span className={`mt-1 h-4 w-4 shrink-0 rounded-full ${l.colour}`} />
              <span className="text-sm">
                <span className="block font-medium text-slate-800">{l.name}</span>
                <span className="text-slate-500">
                  {l.value === 1 && 'Dead tissue in the centre of the tumour.'}
                  {l.value === 2 && 'Fluid and swelling around the tumour.'}
                  {l.value === 4 && 'Active tumour that takes up contrast dye.'}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-slate-500">
          <strong className="font-medium text-slate-700">Tumour core</strong> = necrotic core + enhancing tumour.{' '}
          <strong className="font-medium text-slate-700">Whole tumour</strong> = all three.
        </p>
      </section>

      <section className="card card-pad">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <Cpu className="h-4 w-4 text-brand-600" /> Model
        </h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">Weights</dt>
            <dd className="font-medium text-slate-800">{health?.model ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Validation Dice (mean of TC, WT, ET)</dt>
            <dd className="num font-medium text-slate-800">{health?.validation_dice ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Input</dt>
            <dd className="font-medium text-slate-800">4 × 3D MRI, normalised per sequence</dd>
          </div>
          <div>
            <dt className="text-slate-500">Inference</dt>
            <dd className="font-medium text-slate-800">Sliding window, 128³ patches, 50% overlap</dd>
          </div>
        </dl>
        <p className="mt-4 text-sm text-slate-500">
          Training code: <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">notebooks/</code>. Pre-trained weights from Project MONAI; see the README for the fine-tuning notebook.
        </p>
      </section>

      <section className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        <ShieldAlert className="h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Limitations</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>Research and education only: not a medical device, not for diagnosis.</li>
            <li>Trained on adult glioma scans (BraTS). Other tumour types or children’s scans may give wrong results.</li>
            <li>Scans must be skull-stripped and co-registered, like BraTS data.</li>
          </ul>
        </div>
      </section>

      <Link to="/" className="btn-primary">
        Analyse a scan
      </Link>
    </div>
  );
}
