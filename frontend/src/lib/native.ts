/** Native-app behaviour (Android / iOS). Everything here is a no-op in the browser. */
import { App } from '@capacitor/app';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { isNative, platform } from './platform';

/** Match the status bar to the current theme. */
export async function syncStatusBar() {
  if (!isNative) return;
  const dark = document.documentElement.classList.contains('dark');
  await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
  if (platform === 'android') {
    await StatusBar.setBackgroundColor({ color: dark ? '#111927' : '#ffffff' }).catch(() => {});
  }
}

/** Call once at start-up. `goBack` returns false when there is nowhere to go back to. */
export function initNative(goBack: () => boolean) {
  if (!isNative) return;
  document.documentElement.classList.add('native', `native-${platform}`);
  syncStatusBar();
  new MutationObserver(syncStatusBar).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  // Android back button: go back in the app, leave the app from the first screen
  App.addListener('backButton', () => {
    if (!goBack()) App.exitApp();
  });
  window.setTimeout(() => SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => {}), 150);
}

export const tap = () => {
  if (isNative) Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
};

export const notifyDone = (ok: boolean) => {
  if (isNative) Haptics.notification({ type: ok ? NotificationType.Success : NotificationType.Error }).catch(() => {});
};

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * Save a file from the server. In the app, opens the share sheet
 * (save to Files / Drive, send by email…). In the browser, a normal download.
 */
export async function saveFile(url: string, filename: string) {
  if (!isNative) {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    return;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const written = await Filesystem.writeFile({
    path: filename,
    data: await toBase64(await res.blob()),
    directory: Directory.Cache,
  });
  await Share.share({ title: filename, files: [written.uri], dialogTitle: 'Save segmentation' });
}
