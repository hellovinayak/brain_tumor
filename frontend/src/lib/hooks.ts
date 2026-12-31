import { useEffect, useState } from 'react';
import { api, ApiError, Health, isActive, Scan } from './api';

export function useHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api.health().then(
        (h) => !cancelled && (setHealth(h), setOffline(false)),
        () => !cancelled && setOffline(true),
      );
    load();
    const timer = window.setInterval(load, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
  return { health, offline };
}

/** Loads a scan and keeps polling while it is being analysed. */
export function useScan(id: string | undefined) {
  const [scan, setScan] = useState<Scan | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      try {
        const s = await api.scan(id);
        if (cancelled) return;
        setScan(s);
        setError(null);
        if (isActive(s.status)) timer = window.setTimeout(load, 1200);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Could not load this scan.');
        if (!(err instanceof ApiError && err.status === 404)) timer = window.setTimeout(load, 4000);
      }
    };
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [id]);
  return { scan, error };
}
