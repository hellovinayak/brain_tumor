import { ReactNode, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Brain, Info, Menu, Monitor, Moon, Sun, X } from 'lucide-react';
import { ThemeChoice, useTheme } from '../lib/theme';
import InstallButton from './InstallButton';
import { useHealth } from '../lib/hooks';

const NAV = [
  { to: '/', label: 'New scan', end: true },
  { to: '/history', label: 'History', end: false },
  { to: '/about', label: 'How it works', end: false },
];

const DEVICE: Record<string, string> = { mps: 'Apple GPU', cuda: 'NVIDIA GPU', cpu: 'CPU' };

function ModelStatus() {
  const { health, offline } = useHealth();
  const state = offline ? 'offline' : !health ? 'loading' : health.model_loaded ? 'ready' : 'missing';
  const text = {
    offline: 'Server offline',
    loading: 'Connecting…',
    ready: `Model ready · ${DEVICE[health?.device ?? ''] ?? health?.device}`,
    missing: 'Model not loaded',
  }[state];
  const dot = { offline: 'bg-rose-500', loading: 'bg-slate-300', ready: 'bg-emerald-500', missing: 'bg-amber-500' }[state];
  return (
    <span
      className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-surface px-3 py-1 text-xs font-medium text-slate-600"
      title={health?.model_error ?? health?.model ?? ''}
      role="status"
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {text}
    </span>
  );
}

const THEMES: { id: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'system', label: 'Match device', Icon: Monitor },
];

function ThemeSwitch() {
  const [choice, setChoice] = useTheme();
  return (
    <div role="radiogroup" aria-label="Colour theme" className="inline-flex rounded-full border border-slate-200 bg-surface p-0.5">
      {THEMES.map(({ id, label, Icon }) => (
        <button
          key={id}
          role="radio"
          aria-checked={choice === id}
          aria-label={label}
          title={label}
          onClick={() => setChoice(id)}
          className={`rounded-full p-1.5 transition-colors ${
            choice === id ? 'bg-brand-600 text-white' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-surface/90 backdrop-blur print:hidden">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
          <NavLink to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white">
              <Brain className="h-5 w-5" />
            </span>
            <span className="leading-tight">
              <span className="block text-[15px] font-bold text-slate-900">NeuroSeg</span>
              <span className="block text-[11px] text-slate-500">Brain MRI tumour segmentation</span>
            </span>
          </NavLink>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={link}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto hidden items-center gap-3 md:flex">
            <ModelStatus />
            <InstallButton />
            <ThemeSwitch />
          </div>
          <button className="btn-ghost ml-auto p-2 md:hidden" onClick={() => setOpen(!open)} aria-label="Menu" aria-expanded={open}>
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {open && (
          <nav className="flex flex-col gap-1 border-t border-slate-100 px-4 py-3 md:hidden" aria-label="Main">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={link} onClick={() => setOpen(false)}>
                {n.label}
              </NavLink>
            ))}
            <div className="flex items-center justify-between gap-3 pt-2">
              <ModelStatus />
              <div className="flex items-center gap-2">
                <InstallButton />
                <ThemeSwitch />
              </div>
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">{children}</main>

      <footer className="border-t border-slate-200/80 bg-surface print:hidden">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 text-slate-400" />
            For research and education only. Not a medical device and not for diagnosis.
          </p>
          <p>Swin UNETR · MONAI · BraTS 2021</p>
        </div>
      </footer>
    </div>
  );
}
