import { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { BookOpen, Brain, History, Info, Monitor, Moon, ScanLine, Settings, Sun, UserRound } from 'lucide-react';
import { motion } from 'framer-motion';
import { initials, useAuth } from '../lib/auth';
import { tap } from '../lib/native';
import { ThemeChoice, useTheme } from '../lib/theme';
import InstallButton from './InstallButton';
import { useHealth } from '../lib/hooks';

const NAV = [
  { to: '/', label: 'New scan', short: 'Scan', end: true, Icon: ScanLine },
  { to: '/history', label: 'History', short: 'History', end: false, Icon: History },
  { to: '/about', label: 'How it works', short: 'Guide', end: false, Icon: BookOpen },
  { to: '/settings', label: 'Settings', short: 'Settings', end: false, Icon: Settings },
];

/** Phone tabs: Settings lives inside Profile, like most apps */
const TABS = [...NAV.slice(0, 3), { to: '/profile', label: 'Profile', short: 'Profile', end: false, Icon: UserRound }];

const DEVICE: Record<string, string> = { mps: 'Apple GPU', cuda: 'NVIDIA GPU', cpu: 'CPU' };

export function ModelStatus({ compact = false }: { compact?: boolean }) {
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
      {compact ? { offline: 'Offline', loading: '…', ready: 'Ready', missing: 'No model' }[state] : text}
    </span>
  );
}

const THEMES: { id: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'system', label: 'Match device', Icon: Monitor },
];

export function ThemeSwitch() {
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

/** Phone / app navigation: bottom tab bar, like most mobile apps. */
function TabBar() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-surface/95 backdrop-blur md:hidden print:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="mx-auto grid max-w-lg grid-cols-4">
        {TABS.map(({ to, short, end, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={tap}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition-colors ${
                isActive ? 'text-brand-600' : 'text-slate-500 active:text-slate-800'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className="relative flex h-7 w-12 items-center justify-center">
                  {isActive && (
                    <motion.span
                      layoutId="tab-pill"
                      className="absolute inset-0 rounded-full bg-brand-50"
                      transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                    />
                  )}
                  <motion.span
                    className="relative"
                    animate={{ scale: isActive ? 1.08 : 1, y: isActive ? -1 : 0 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 26 }}
                  >
                    <Icon className="h-5 w-5" strokeWidth={isActive ? 2.3 : 2} />
                  </motion.span>
                </span>
                {short}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

function AccountButton() {
  const { user } = useAuth();
  if (!user) return null;
  return (
    <NavLink
      to="/profile"
      title={`${user.name} · Profile`}
      className={({ isActive }) =>
        `flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold transition-shadow ${
          isActive ? 'bg-brand-600 text-white ring-4 ring-brand-100' : 'bg-brand-50 text-brand-700 hover:ring-4 hover:ring-brand-50'
        }`
      }
    >
      {initials(user.name)}
    </NavLink>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;
  return (
    <div className="flex min-h-screen flex-col">
      <header
        className="sticky top-0 z-30 border-b border-slate-200/80 bg-surface/90 backdrop-blur print:hidden"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4 sm:px-6 md:h-16">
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
            <AccountButton />
          </div>
          <div className="ml-auto md:hidden">
            <ModelStatus compact />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-6 sm:px-6 md:py-8">{children}</main>

      <footer className="hidden border-t border-slate-200/80 bg-surface print:hidden md:block">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 text-slate-400" />
            For research and education only. Not a medical device and not for diagnosis.
          </p>
          <p>Swin UNETR · MONAI · BraTS 2021</p>
        </div>
      </footer>

      <TabBar />
    </div>
  );
}
