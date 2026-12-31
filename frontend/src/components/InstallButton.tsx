import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** "Install app" button: native prompt on Chrome/Edge/Android, instructions on iPhone/iPad. */
export default function InstallButton() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);
  const [showIosHelp, setShowIosHelp] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed || (!prompt && !isIos())) return null;

  const install = async () => {
    if (prompt) {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') setInstalled(true);
      setPrompt(null);
    } else {
      setShowIosHelp(true);
    }
  };

  return (
    <>
      <button className="btn-secondary px-3 py-1.5 text-xs" onClick={install}>
        <Download className="h-3.5 w-3.5" />
        Install app
      </button>
      {showIosHelp && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center" onClick={() => setShowIosHelp(false)}>
          <div className="card card-pad w-full max-w-sm" role="dialog" aria-modal="true" aria-labelledby="ios-install" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <h2 id="ios-install" className="font-semibold text-slate-900">Install NeuroSeg</h2>
              <button className="btn-ghost -mr-2 -mt-2 p-2" onClick={() => setShowIosHelp(false)} aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="mt-3 space-y-2 text-sm text-slate-600">
              <li className="flex items-center gap-2">
                1. Tap <Share className="h-4 w-4 text-sky-600" aria-label="Share" /> in Safari’s toolbar
              </li>
              <li>2. Choose <strong className="text-slate-800">Add to Home Screen</strong></li>
              <li>3. Tap <strong className="text-slate-800">Add</strong>. NeuroSeg opens like a normal app.</li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
}
