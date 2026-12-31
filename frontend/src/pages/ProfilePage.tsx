import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { BookOpen, Building2, CheckCircle2, ChevronDown, ChevronRight, History, KeyRound, Loader2, LogOut, Pencil, Settings, Trash2 } from 'lucide-react';
import { api, ApiError, PROFILE_ROLES } from '../lib/api';
import { initials, useAuth } from '../lib/auth';
import { tap } from '../lib/native';
import Sheet from '../components/Sheet';

const ease = [0.22, 1, 0.36, 1] as const;

function CountUp({ value }: { value: number }) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => Math.round(v).toString());
  useEffect(() => {
    const c = animate(mv, value, { duration: 0.9, ease });
    return () => c.stop();
  }, [mv, value]);
  return <motion.span>{text}</motion.span>;
}

const since = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

function relative(seconds: number | null | undefined) {
  if (!seconds) return '—';
  const days = Math.floor((Date.now() / 1000 - seconds) / 86400);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(seconds * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/** A row that opens a panel underneath it. */
function Expander({ icon, title, subtitle, open, onToggle, children }: { icon: ReactNode; title: string; subtitle: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div>
      <button className="flex w-full items-center gap-3.5 px-5 py-4 text-left" onClick={onToggle} aria-expanded={open}>
        <span className="text-brand-600">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-slate-800">{title}</span>
          <span className="block truncate text-sm text-slate-500">{subtitle}</span>
        </span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.25, ease }} className="text-slate-300">
          <ChevronDown className="h-5 w-5" />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease }}
            className="overflow-hidden"
          >
            <div className="px-5 pb-5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Row({ icon, title, subtitle, onClick, danger = false }: { icon: ReactNode; title: string; subtitle?: string; onClick: () => void; danger?: boolean }) {
  return (
    <button className="flex w-full items-center gap-3.5 px-5 py-4 text-left active:bg-slate-50" onClick={onClick}>
      <span className={danger ? 'text-rose-600' : 'text-brand-600'}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block font-medium ${danger ? 'text-rose-600' : 'text-slate-800'}`}>{title}</span>
        {subtitle && <span className="block truncate text-sm text-slate-500">{subtitle}</span>}
      </span>
      {!danger && <ChevronRight className="h-5 w-5 text-slate-300" />}
    </button>
  );
}

function Saved({ show, text }: { show: boolean; text: string }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.span
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0 }}
          className="flex items-center gap-1.5 text-sm font-medium text-emerald-700"
        >
          <CheckCircle2 className="h-4 w-4" /> {text}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

function EditProfile({ onDone }: { onDone: () => void }) {
  const { user, setUser } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [role, setRole] = useState(user?.role ?? '');
  const [org, setOrg] = useState(user?.organisation ?? '');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setUser(await api.updateMe({ name, role, organisation: org }));
      setSaved(true);
      tap();
      window.setTimeout(onDone, 900);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <div>
        <label className="label" htmlFor="p-name">Full name</label>
        <input id="p-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </div>
      <div>
        <label className="label" htmlFor="p-role">Role</label>
        <select id="p-role" className="input" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">Not specified</option>
          {PROFILE_ROLES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="p-org">Hospital or institution</label>
        <input id="p-org" className="input" value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Optional" autoComplete="organization" />
      </div>
      {error && <p className="text-sm text-rose-700">{error}</p>}
      <div className="flex items-center gap-4 pt-1">
        <button className="btn-primary" disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save changes
        </button>
        <Saved show={saved} text="Saved" />
      </div>
    </form>
  );
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.changePassword(current, next);
      setSaved(true);
      setCurrent('');
      setNext('');
      tap();
      window.setTimeout(onDone, 1400);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not change the password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <div>
        <label className="label" htmlFor="pw-cur">Current password</label>
        <input id="pw-cur" type="password" className="input" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
      </div>
      <div>
        <label className="label" htmlFor="pw-new">New password</label>
        <input id="pw-new" type="password" className="input" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" placeholder="At least 8 characters" />
      </div>
      {error && <p className="text-sm text-rose-700">{error}</p>}
      <p className="text-xs text-slate-500">Other devices signed in to this account will be signed out.</p>
      <div className="flex items-center gap-4 pt-1">
        <button className="btn-primary" disabled={busy || !current || next.length < 8}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Update password
        </button>
        <Saved show={saved} text="Password updated" />
      </div>
    </form>
  );
}

export default function ProfilePage() {
  const { user, logout, refresh } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState<'' | 'edit' | 'password'>('');
  const [sheet, setSheet] = useState<'' | 'logout' | 'delete'>('');
  const [leaving, setLeaving] = useState(false);
  const [deletePw, setDeletePw] = useState('');
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    refresh(); // fresh scan counts
  }, [refresh]);

  if (!user) return null;
  const stats = user.stats ?? { scans: 0, tumours_found: 0, last_scan_at: null };
  const toggle = (k: 'edit' | 'password') => {
    tap();
    setOpen(open === k ? '' : k);
  };

  const doLogout = async () => {
    setLeaving(true);
    await logout();
  };

  const doDelete = async (e: FormEvent) => {
    e.preventDefault();
    setLeaving(true);
    setDeleteError('');
    try {
      await api.deleteAccount(deletePw);
      await logout();
    } catch (err) {
      setLeaving(false);
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete the account.');
    }
  };

  const block = (i: number) => ({
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.4, ease, delay: i * 0.06 },
  });

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <motion.section {...block(0)} className="card card-pad">
        <div className="flex items-center gap-4">
          <motion.div
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.05 }}
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-xl font-bold text-white"
            aria-hidden
          >
            {initials(user.name)}
          </motion.div>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold text-slate-900">{user.name}</h1>
            <p className="truncate text-sm text-slate-500">{user.email}</p>
            {(user.role || user.organisation) && (
              <p className="mt-1 flex items-center gap-1.5 truncate text-sm text-slate-600">
                {user.organisation && <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                {[user.role, user.organisation].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-3 divide-x divide-slate-100 rounded-xl border border-slate-100 bg-slate-50/60">
          {[
            { label: 'Scans analysed', value: <CountUp value={stats.scans} /> },
            { label: 'Tumours found', value: <CountUp value={stats.tumours_found} /> },
            { label: 'Last scan', value: relative(stats.last_scan_at) },
          ].map((s) => (
            <div key={s.label} className="px-3 py-3 text-center">
              <div className="num text-lg font-bold text-slate-900">{s.value}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">{s.label}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-400">Member since {since(user.created_at)}</p>
      </motion.section>

      <motion.section {...block(1)} className="card divide-y divide-slate-100 overflow-hidden">
        <Expander icon={<Pencil className="h-5 w-5" />} title="Edit profile" subtitle="Name, role and institution" open={open === 'edit'} onToggle={() => toggle('edit')}>
          <EditProfile onDone={() => setOpen('')} />
        </Expander>
        <Expander icon={<KeyRound className="h-5 w-5" />} title="Change password" subtitle="Signs out your other devices" open={open === 'password'} onToggle={() => toggle('password')}>
          <ChangePassword onDone={() => setOpen('')} />
        </Expander>
      </motion.section>

      <motion.section {...block(2)} className="card divide-y divide-slate-100 overflow-hidden">
        <Row icon={<History className="h-5 w-5" />} title="Scan history" subtitle="All your analysed scans" onClick={() => navigate('/history')} />
        <Row icon={<Settings className="h-5 w-5" />} title="Settings" subtitle="Server, appearance, app" onClick={() => navigate('/settings')} />
        <Row icon={<BookOpen className="h-5 w-5" />} title="How it works" subtitle="Model, colours and limitations" onClick={() => navigate('/about')} />
      </motion.section>

      <motion.section {...block(3)} className="card divide-y divide-slate-100 overflow-hidden">
        <Row icon={<LogOut className="h-5 w-5" />} title="Log out" danger onClick={() => setSheet('logout')} />
      </motion.section>

      <motion.div {...block(4)} className="pb-2 text-center">
        <button className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-rose-600" onClick={() => setSheet('delete')}>
          <Trash2 className="h-4 w-4" /> Delete account
        </button>
      </motion.div>

      <Sheet open={sheet === 'logout'} onClose={() => !leaving && setSheet('')} label="Log out">
        <h2 className="text-lg font-bold text-slate-900">Log out of NeuroSeg?</h2>
        <p className="mt-1 text-sm text-slate-500">Your scans stay in your account. Log in again any time to see them.</p>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button className="btn-secondary h-12" onClick={() => setSheet('')} disabled={leaving}>
            Cancel
          </button>
          <button className="btn h-12 bg-rose-600 text-white hover:bg-rose-700" onClick={doLogout} disabled={leaving}>
            {leaving && <Loader2 className="h-4 w-4 animate-spin" />} Log out
          </button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'delete'} onClose={() => !leaving && setSheet('')} label="Delete account">
        <form onSubmit={doDelete}>
          <h2 className="text-lg font-bold text-slate-900">Delete your account?</h2>
          <p className="mt-1 text-sm text-slate-500">This permanently removes your profile and all {stats.scans || ''} of your scans. It can’t be undone.</p>
          <label className="label mt-4" htmlFor="del-pw">Enter your password to confirm</label>
          <input id="del-pw" type="password" className="input" value={deletePw} onChange={(e) => setDeletePw(e.target.value)} autoComplete="current-password" />
          {deleteError && <p className="mt-2 text-sm text-rose-700">{deleteError}</p>}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" className="btn-secondary h-12" onClick={() => setSheet('')} disabled={leaving}>
              Cancel
            </button>
            <button className="btn h-12 bg-rose-600 text-white hover:bg-rose-700" disabled={leaving || !deletePw}>
              {leaving && <Loader2 className="h-4 w-4 animate-spin" />} Delete
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
