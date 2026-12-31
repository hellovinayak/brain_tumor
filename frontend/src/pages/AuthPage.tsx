import { FormEvent, ReactNode, useEffect, useId, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import { AlertCircle, Brain, Check, Eye, EyeOff, Loader2, Lock, Mail, Server, User as UserIcon } from 'lucide-react';
import { ApiError, PROFILE_ROLES } from '../lib/api';
import { useAuth } from '../lib/auth';
import { tap } from '../lib/native';
import { getServer, isNative } from '../lib/platform';

type Mode = 'login' | 'signup';

const ease = [0.22, 1, 0.36, 1] as const;

/* ── MRI panel: a real axial FLAIR slice; a scan line passes and the tumour outline appears behind it ── */
function ScanPreview({ run, tall = false }: { run: number; tall?: boolean }) {
  return (
    <div className={`relative overflow-hidden rounded-2xl bg-black ${tall ? 'aspect-square w-full max-w-md' : 'h-44 w-full sm:h-52'}`}>
      <img src="/auth/mri.png" alt="Axial FLAIR MRI slice" className="absolute inset-0 h-full w-full object-contain opacity-90" draggable={false} />
      <motion.img
        key={`seg-${run}`}
        src="/auth/mri-seg.png"
        alt=""
        aria-hidden
        className="absolute inset-0 h-full w-full object-contain opacity-80 mix-blend-screen"
        initial={{ clipPath: 'inset(0 0 100% 0)' }}
        animate={{ clipPath: 'inset(0 0 0% 0)' }}
        transition={{ duration: 1.6, ease: 'linear', delay: 0.35 }}
        draggable={false}
      />
      <motion.div
        key={`line-${run}`}
        aria-hidden
        className="absolute inset-x-0 h-px bg-brand-300 shadow-[0_0_8px_1px_rgba(94,234,212,0.55)]"
        initial={{ top: '0%', opacity: 0 }}
        animate={{ top: ['0%', '100%'], opacity: [0, 1, 1, 0] }}
        transition={{ duration: 1.6, ease: 'linear', delay: 0.35, times: [0, 0.05, 0.9, 1] }}
      />
      {/* viewer-style corner labels */}
      <div className="pointer-events-none absolute inset-0 p-3 font-mono text-[10px] uppercase tracking-wider text-white/55">
        <span className="absolute left-3 top-3">Axial · FLAIR</span>
        <span className="absolute right-3 top-3">67 / 155</span>
        <span className="absolute bottom-3 left-3">R</span>
        <span className="absolute bottom-3 right-3">MSD BraTS · sample</span>
      </div>
    </div>
  );
}

function Field({
  label,
  icon,
  error,
  children,
  hint,
}: {
  label: string;
  icon: ReactNode;
  error?: boolean;
  children: (id: string) => ReactNode;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">
        {label}
      </label>
      <div
        className={`flex items-center gap-2.5 rounded-xl border bg-surface px-3.5 transition-[border-color,box-shadow] duration-200 focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/10 ${
          error ? 'border-rose-300' : 'border-slate-200'
        }`}
      >
        <span className="text-slate-400">{icon}</span>
        {children(id)}
      </div>
      {hint}
    </div>
  );
}

const inputCls = 'h-12 w-full min-w-0 bg-transparent text-[15px] text-slate-900 outline-none placeholder:text-slate-400';

function strength(pw: string) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  if (pw.length < 8) score = Math.min(score, 1);
  return score; // 0..4
}
const STRENGTH = [
  { label: 'Too short', colour: 'bg-rose-500' },
  { label: 'Weak', colour: 'bg-rose-500' },
  { label: 'Fair', colour: 'bg-amber-500' },
  { label: 'Good', colour: 'bg-emerald-500' },
  { label: 'Strong', colour: 'bg-emerald-600' },
];

function StrengthMeter({ password }: { password: string }) {
  const s = strength(password);
  return (
    <AnimatePresence initial={false}>
      {password && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.25, ease }}
          className="overflow-hidden"
        >
          <div className="mt-2 flex items-center gap-3">
            <div className="grid flex-1 grid-cols-4 gap-1">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-1 overflow-hidden rounded-full bg-slate-200">
                  <motion.div
                    className={`h-full ${STRENGTH[s].colour}`}
                    initial={false}
                    animate={{ width: s >= i ? '100%' : '0%' }}
                    transition={{ duration: 0.3, ease, delay: s >= i ? (i - 1) * 0.04 : 0 }}
                  />
                </div>
              ))}
            </div>
            <span className="w-16 text-right text-xs font-medium text-slate-500">{STRENGTH[s].label}</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  return (
    <div role="tablist" className="relative grid grid-cols-2 rounded-xl bg-slate-100 p-1">
      {(['login', 'signup'] as const).map((m) => (
        <button
          key={m}
          role="tab"
          type="button"
          aria-selected={mode === m}
          onClick={() => onChange(m)}
          className={`relative z-10 h-10 rounded-lg text-sm font-semibold transition-colors ${mode === m ? 'text-slate-900' : 'text-slate-500'}`}
        >
          {mode === m && (
            <motion.span
              layoutId="auth-mode"
              className="absolute inset-0 -z-10 rounded-lg bg-surface shadow-card"
              transition={{ type: 'spring', stiffness: 500, damping: 38 }}
            />
          )}
          {m === 'login' ? 'Log in' : 'Sign up'}
        </button>
      ))}
    </div>
  );
}

export default function AuthPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { login, signup, status } = useAuth();
  const [mode, setMode] = useState<Mode>(location.pathname === '/signup' ? 'signup' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState('');
  const [sweep, setSweep] = useState(0);
  const shake = useAnimationControls();
  const from = (location.state as { from?: string } | null)?.from || '/';

  useEffect(() => {
    setMode(location.pathname === '/signup' ? 'signup' : 'login');
  }, [location.pathname]);

  // Already signed in (opened /login directly): go to the app
  useEffect(() => {
    if (status === 'signed-in') navigate('/', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchMode = (m: Mode) => {
    if (m === mode) return;
    tap();
    setError('');
    setSweep((n) => n + 1);
    navigate(m === 'signup' ? '/signup' : '/login', { replace: true, state: location.state });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state !== 'idle') return;
    setError('');
    if (mode === 'signup' && password.length < 8) {
      setError('Use at least 8 characters for the password.');
      shake.start({ x: [0, -8, 8, -5, 5, 0], transition: { duration: 0.4 } });
      return;
    }
    setState('busy');
    try {
      if (mode === 'login') await login(email, password, remember);
      else await signup({ name, email, password, role }, remember);
      setState('done');
      tap();
      window.setTimeout(() => navigate(from, { replace: true }), 650);
    } catch (err) {
      setState('idle');
      setError(
        err instanceof ApiError
          ? err.status === 0
            ? 'Can’t reach the NeuroSeg server. Check your connection or the server address.'
            : err.message
          : 'Something went wrong. Please try again.',
      );
      shake.start({ x: [0, -8, 8, -5, 5, 0], transition: { duration: 0.4 } });
    }
  };

  const busy = state !== 'idle';
  const firstName = name.trim().split(/\s+/)[0];

  const item = (i: number) => ({
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.45, ease, delay: 0.05 + i * 0.06 },
  });

  return (
    <div className="min-h-screen bg-canvas" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="mx-auto grid min-h-screen max-w-6xl lg:grid-cols-2 lg:gap-12 lg:px-8">
        {/* Desktop: the scan on the left */}
        <div className="hidden flex-col justify-center lg:flex">
          <motion.div {...item(0)}>
            <ScanPreview run={sweep} tall />
          </motion.div>
          <motion.p {...item(1)} className="mt-6 max-w-md text-sm leading-relaxed text-slate-500">
            Swin UNETR outlines the necrotic core, the swelling around it and the enhancing tumour, slice by slice, from four MRI sequences.
          </motion.p>
        </div>

        <div className="flex flex-col justify-center px-5 py-8 sm:px-8 lg:px-0">
          <div className="mx-auto w-full max-w-md">
            <motion.div {...item(0)} className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white">
                <Brain className="h-5 w-5" />
              </span>
              <span className="text-lg font-bold tracking-tight text-slate-900">NeuroSeg</span>
            </motion.div>

            <motion.div {...item(1)} className="mt-6 lg:hidden">
              <ScanPreview run={sweep} />
            </motion.div>

            <motion.div {...item(2)} className="mt-7">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={mode}
                  initial={{ opacity: 0, x: mode === 'signup' ? 16 : -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: mode === 'signup' ? -16 : 16 }}
                  transition={{ duration: 0.22, ease }}
                >
                  <h1 className="text-[26px] font-bold tracking-tight text-slate-900">{mode === 'login' ? 'Log in' : 'Create your account'}</h1>
                  <p className="mt-1 text-slate-500">
                    {mode === 'login' ? 'Your scans and results are kept in your account.' : 'Takes a minute. Your scans stay private to you.'}
                  </p>
                </motion.div>
              </AnimatePresence>
            </motion.div>

            <motion.div {...item(3)} className="mt-6">
              <ModeSwitch mode={mode} onChange={switchMode} />
            </motion.div>

            <motion.form {...item(4)} onSubmit={submit} className="mt-6" noValidate>
              <motion.div animate={shake} className="space-y-4">
                <AnimatePresence initial={false}>
                  {mode === 'signup' && (
                    <motion.div
                      key="name"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease }}
                      className="overflow-hidden"
                    >
                      <Field label="Full name" icon={<UserIcon className="h-[18px] w-[18px]" />}>
                        {(id) => (
                          <input
                            id={id}
                            className={inputCls}
                            autoComplete="name"
                            placeholder="e.g. Asha Rao"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            required
                            disabled={busy}
                          />
                        )}
                      </Field>
                    </motion.div>
                  )}
                </AnimatePresence>

                <Field label="Email" icon={<Mail className="h-[18px] w-[18px]" />} error={!!error && mode === 'login'}>
                  {(id) => (
                    <input
                      id={id}
                      type="email"
                      inputMode="email"
                      autoCapitalize="none"
                      autoComplete="email"
                      className={inputCls}
                      placeholder="you@hospital.org"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      disabled={busy}
                    />
                  )}
                </Field>

                <Field
                  label="Password"
                  icon={<Lock className="h-[18px] w-[18px]" />}
                  error={!!error && mode === 'login'}
                  hint={mode === 'signup' && <StrengthMeter password={password} />}
                >
                  {(id) => (
                    <>
                      <input
                        id={id}
                        type={show ? 'text' : 'password'}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        className={inputCls}
                        placeholder={mode === 'login' ? 'Your password' : 'At least 8 characters'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        disabled={busy}
                      />
                      <button
                        type="button"
                        onClick={() => setShow((v) => !v)}
                        className="-mr-1 rounded-lg p-1.5 text-slate-400 hover:text-slate-700"
                        aria-label={show ? 'Hide password' : 'Show password'}
                      >
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.span
                            key={show ? 'hide' : 'show'}
                            initial={{ opacity: 0, rotate: -30, scale: 0.8 }}
                            animate={{ opacity: 1, rotate: 0, scale: 1 }}
                            exit={{ opacity: 0, rotate: 30, scale: 0.8 }}
                            transition={{ duration: 0.15 }}
                            className="block"
                          >
                            {show ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                          </motion.span>
                        </AnimatePresence>
                      </button>
                    </>
                  )}
                </Field>

                <AnimatePresence initial={false}>
                  {mode === 'signup' && (
                    <motion.div
                      key="role"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease }}
                      className="overflow-hidden"
                    >
                      <p className="mb-2 text-sm font-medium text-slate-700">
                        I am a <span className="font-normal text-slate-400">(optional)</span>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {PROFILE_ROLES.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => {
                              tap();
                              setRole(role === r ? '' : r);
                            }}
                            className={`relative rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
                              role === r ? 'border-brand-600 text-white' : 'border-slate-200 bg-surface text-slate-600'
                            }`}
                          >
                            {role === r && (
                              <motion.span
                                layoutId="role-pill"
                                className="absolute inset-0 rounded-full bg-brand-600"
                                transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                              />
                            )}
                            <span className="relative">{r}</span>
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>

              <label className="mt-5 flex cursor-pointer select-none items-center gap-2.5 text-sm text-slate-600">
                <span className="relative flex h-5 w-5 items-center justify-center">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="peer h-5 w-5 cursor-pointer appearance-none rounded-md border border-slate-300 bg-surface transition-colors checked:border-brand-600 checked:bg-brand-600"
                  />
                  <AnimatePresence>
                    {remember && (
                      <motion.span
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        exit={{ scale: 0 }}
                        transition={{ type: 'spring', stiffness: 600, damping: 30 }}
                        className="pointer-events-none absolute text-white"
                      >
                        <Check className="h-3.5 w-3.5" strokeWidth={3} />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
                Keep me signed in on this device
              </label>

              <AnimatePresence initial={false}>
                {error && (
                  <motion.p
                    key={error}
                    role="alert"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="mt-4 flex items-start gap-2 rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    {error}
                  </motion.p>
                )}
              </AnimatePresence>

              <motion.button
                type="submit"
                disabled={busy}
                whileTap={busy ? undefined : { scale: 0.98 }}
                className={`mt-6 flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-[15px] font-semibold text-white shadow-sm transition-colors duration-300 ${
                  state === 'done' ? 'bg-emerald-600' : 'bg-brand-600 hover:bg-brand-700'
                }`}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={state}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.18 }}
                    className="flex items-center gap-2"
                  >
                    {state === 'idle' && (mode === 'login' ? 'Log in' : 'Create account')}
                    {state === 'busy' && (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {mode === 'login' ? 'Checking…' : 'Creating account…'}
                      </>
                    )}
                    {state === 'done' && (
                      <>
                        <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 22 }}>
                          <Check className="h-5 w-5" strokeWidth={3} />
                        </motion.span>
                        {mode === 'signup' && firstName ? `Welcome, ${firstName}` : 'Signed in'}
                      </>
                    )}
                  </motion.span>
                </AnimatePresence>
              </motion.button>

              <p className="mt-5 text-center text-sm text-slate-500">
                {mode === 'login' ? 'New to NeuroSeg? ' : 'Already have an account? '}
                <button type="button" onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')} className="font-semibold text-brand-700">
                  {mode === 'login' ? 'Create an account' : 'Log in'}
                </button>
              </p>
            </motion.form>

            <motion.div {...item(6)} className="mt-10 space-y-2 border-t border-slate-200/80 pt-5 text-xs text-slate-400">
              {isNative && (
                <Link to="/settings?setup=1" className="flex items-center gap-1.5 text-slate-500">
                  <Server className="h-3.5 w-3.5" />
                  <span className="truncate">Server: {getServer().replace(/^https?:\/\//, '') || 'not set'}</span>
                  <span className="font-semibold text-brand-700">Change</span>
                </Link>
              )}
              <p>For research and education only. Not a medical device and not for diagnosis.</p>
            </motion.div>
          </div>
        </div>
      </div>
    </div>
  );
}
