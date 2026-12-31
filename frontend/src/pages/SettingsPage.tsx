import { FormEvent, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronRight, Info, Loader2, Server, ShieldAlert, Smartphone, XCircle } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { getServer, isNative, platform, setServer } from '../lib/platform';
import { ModelStatus, ThemeSwitch } from '../components/Layout';
import InstallButton from '../components/InstallButton';

const DEVICE: Record<string, string> = { mps: 'Apple GPU', cuda: 'NVIDIA GPU', cpu: 'CPU' };

function ServerForm({ onSaved }: { onSaved: () => void }) {
  const [value, setValue] = useState(getServer());
  const [state, setState] = useState<{ kind: 'idle' | 'testing' | 'ok' | 'error'; text?: string }>({ kind: 'idle' });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    let url = value.trim();
    if (!url) {
      if (isNative) return setState({ kind: 'error', text: 'Enter the server address.' });
      setServer('');
      setState({ kind: 'ok', text: 'Using this website’s own server.' });
      return onSaved();
    }
    if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
    setValue(url);
    setState({ kind: 'testing' });
    try {
      const h = await api.ping(url);
      setServer(url);
      setState({
        kind: 'ok',
        text: h.model_loaded ? `Connected. Model ready on ${DEVICE[h.device] ?? h.device}.` : 'Connected, but the server has no model loaded.',
      });
      onSaved();
    } catch (err) {
      setState({
        kind: 'error',
        text: err instanceof ApiError && err.status ? err.message : 'Could not connect. Check the address and that the server is running.',
      });
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <label htmlFor="server" className="label">
        Server address
      </label>
      <input
        id="server"
        className="input"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder={isNative ? 'e.g. https://name-neuroseg.hf.space' : 'Leave empty to use this website'}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setState({ kind: 'idle' });
        }}
      />
      <button className="btn-primary w-full sm:w-auto" disabled={state.kind === 'testing'}>
        {state.kind === 'testing' && <Loader2 className="h-4 w-4 animate-spin" />}
        Test and save
      </button>
      {state.kind === 'ok' && (
        <p className="flex items-center gap-2 text-sm text-emerald-700" role="status">
          <CheckCircle2 className="h-4 w-4" /> {state.text}
        </p>
      )}
      {state.kind === 'error' && (
        <p className="flex items-start gap-2 text-sm text-rose-700" role="alert">
          <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {state.text}
        </p>
      )}
    </form>
  );
}

export default function SettingsPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const setup = params.get('setup') === '1';

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {setup ? (
        <div className="card card-pad text-center">
          <img src="/icons/icon-192.png" alt="" className="mx-auto h-16 w-16 rounded-2xl" />
          <h1 className="mt-4 text-2xl font-bold text-slate-900">Welcome to NeuroSeg</h1>
          <p className="mt-2 text-slate-600">
            The AI runs on a NeuroSeg server. Enter its address below to get started. You can change it later in Settings.
          </p>
        </div>
      ) : (
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Settings</h1>
          <p className="mt-1 text-slate-600">Connection, appearance and app information.</p>
        </div>
      )}

      <section className="card card-pad space-y-4">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <Server className="h-4 w-4 text-brand-600" /> Server
        </h2>
        <ServerForm onSaved={() => setup && window.setTimeout(() => navigate('/', { replace: true }), 700)} />
        {!setup && (
          <div className="flex items-center justify-between border-t border-slate-100 pt-4 text-sm">
            <span className="text-slate-600">Status</span>
            <ModelStatus />
          </div>
        )}
        <p className="text-xs leading-relaxed text-slate-500">
          On the same Wi-Fi as your computer, use <code className="rounded bg-slate-100 px-1">http://&lt;computer-ip&gt;:8100</code>. From anywhere, use your
          hosted address (for example a Hugging Face Space).
        </p>
      </section>

      {!setup && (
        <>
          <section className="card card-pad">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-semibold text-slate-900">Appearance</h2>
                <p className="text-sm text-slate-500">Light, dark, or match your device</p>
              </div>
              <ThemeSwitch />
            </div>
          </section>

          {!isNative && (
            <section className="card card-pad">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <Smartphone className="mt-0.5 h-5 w-5 text-brand-600" />
                  <div>
                    <h2 className="font-semibold text-slate-900">Install as an app</h2>
                    <p className="text-sm text-slate-500">Home-screen icon and full-screen window.</p>
                  </div>
                </div>
                <InstallButton />
              </div>
            </section>
          )}

          <section className="card divide-y divide-slate-100">
            <button className="flex w-full items-center justify-between p-5 text-left" onClick={() => navigate('/about')}>
              <span className="flex items-center gap-3">
                <Info className="h-5 w-5 text-brand-600" />
                <span>
                  <span className="block font-medium text-slate-800">How it works</span>
                  <span className="text-sm text-slate-500">Model, colours and limitations</span>
                </span>
              </span>
              <ChevronRight className="h-5 w-5 text-slate-300" />
            </button>
            <div className="flex items-center justify-between p-5 text-sm">
              <span className="text-slate-600">Version</span>
              <span className="num text-slate-800">
                1.1.0 · {isNative ? (platform === 'ios' ? 'iOS app' : 'Android app') : 'Web'}
              </span>
            </div>
          </section>

          <section className="flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <ShieldAlert className="h-5 w-5 shrink-0" />
            <p>For research and education only. Not a medical device and not for diagnosis.</p>
          </section>
        </>
      )}
    </div>
  );
}
