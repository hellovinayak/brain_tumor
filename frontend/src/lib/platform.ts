import { Capacitor } from '@capacitor/core';

/** True inside the Android / iOS app (Capacitor), false in a browser. */
export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // 'android' | 'ios' | 'web'

const SERVER_KEY = 'neuroseg-server';
const clean = (url: string) => url.trim().replace(/\/+$/, '');

/**
 * Address of the NeuroSeg server.
 * Browser: '' (same address as the page) unless VITE_API_URL is set.
 * App: the address saved in Settings, else the one baked in at build time.
 */
export function getServer(): string {
  try {
    const saved = localStorage.getItem(SERVER_KEY);
    if (saved) return clean(saved);
  } catch {
    /* storage unavailable */
  }
  return clean(import.meta.env.VITE_API_URL || '');
}

export function setServer(url: string) {
  try {
    if (url.trim()) localStorage.setItem(SERVER_KEY, clean(url));
    else localStorage.removeItem(SERVER_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** The app needs an explicit server; the website can use its own address. */
export const needsServerSetup = () => isNative && !getServer();
