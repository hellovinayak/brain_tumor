/**
 * Client for the NeuroSeg FastAPI backend.
 * Dev: requests go to /api and Vite proxies them (see vite.config.ts).
 * Production: the API serves the app itself, or set VITE_API_URL.
 * Android / iOS app: the server address comes from Settings (see platform.ts).
 */
import { getServer } from './platform';

const apiUrl = () => getServer();

export type Sequence = 'flair' | 't1ce' | 't1' | 't2';
export type Role = Sequence | 'stack';
export type Plane = 'axial' | 'coronal' | 'sagittal';
export type Status = 'queued' | 'preparing' | 'segmenting' | 'finishing' | 'done' | 'failed';
export type RegionKey = 'wt' | 'tc' | 'et' | 'ncr' | 'ed';

export interface Region {
  name: string;
  description: string;
  voxels: number;
  volume_cm3: number;
}

export interface Summary {
  regions: Record<RegionKey, Region>;
  brain_volume_cm3: number;
  tumour_percent_of_brain: number;
  detected: boolean;
  shape: [number, number, number];
  voxel_mm: [number, number, number];
  best_slices: Record<Plane, number>;
  hemisphere?: 'left' | 'right' | 'midline';
  front_back?: 'front' | 'middle' | 'back';
  extent_mm?: { left_right: number; front_back: number; top_bottom: number };
  seconds: number;
  device: string;
}

export interface Scan {
  id: string;
  label: string;
  source: 'upload' | 'sample';
  status: Status;
  progress: number;
  created_at: number;
  finished_at: number | null;
  error: string | null;
  summary: Summary | null;
  model: string;
  sequences: Role[];
  queue_position?: number;
}

export interface Health {
  status: 'ok' | 'model_missing';
  model: string;
  model_loaded: boolean;
  model_error: string | null;
  validation_dice: number | null;
  device: string;
  sample_available: boolean;
  max_file_mb: number;
}

/** Random id for this browser: the server lists only the scans this browser created. */
const CLIENT_KEY = 'neuroseg-client';
export const clientId = (() => {
  try {
    let id = localStorage.getItem(CLIENT_KEY);
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(CLIENT_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
})();

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  organisation: string;
  created_at: number;
  stats?: { scans: number; tumours_found: number; last_scan_at: number | null };
}

/** Sign-in token. "Keep me signed in" keeps it across restarts; otherwise only for this session. */
const TOKEN_KEY = 'neuroseg-token';
export const session = {
  get: () => localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || '',
  set(token: string, remember: boolean) {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  },
};

let onUnauthorised: () => void = () => {};
/** Called when the server says the sign-in has expired (see auth.tsx). */
export const setUnauthorisedHandler = (fn: () => void) => {
  onUnauthorised = fn;
};

const authHeaders = (): Record<string, string> => {
  const token = session.get();
  return token ? { 'X-Client-Id': clientId, Authorization: `Bearer ${token}` } : { 'X-Client-Id': clientId };
};

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const errorMessage = async (res: Response) => {
  try {
    const body = await res.json();
    if (typeof body.detail === 'string') return body.detail;
  } catch {
    /* not JSON */
  }
  return `Request failed (${res.status})`;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl() + path, { ...init, headers: { ...(init?.headers || {}), ...authHeaders() } });
  } catch {
    throw new ApiError('Cannot reach the analysis server. Check your connection and the server address in Settings.', 0);
  }
  if (res.status === 401 && session.get() && !path.startsWith('/api/auth/login')) onUnauthorised();
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  return res.json() as Promise<T>;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  health: () => request<Health>('/api/health'),
  /** Check a server address before saving it. */
  async ping(server: string): Promise<Health> {
    const res = await fetch(server.replace(/\/+$/, '') + '/api/health', { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new ApiError(`Server answered ${res.status}`, res.status);
    const body = await res.json();
    if (!('model_loaded' in body)) throw new ApiError('That address is not a NeuroSeg server.', 0);
    return body as Health;
  },
  scans: () => request<{ scans: Scan[] }>('/api/scans').then((r) => r.scans),
  scan: (id: string) => request<Scan>(`/api/scans/${id}`),
  deleteScan: (id: string) => request<{ deleted: string }>(`/api/scans/${id}`, { method: 'DELETE' }),
  sample: () => request<Scan>('/api/scans/sample', { method: 'POST' }),

  // Accounts
  login: (email: string, password: string) => request<{ token: string; user: User }>('/api/auth/login', json('POST', { email, password })),
  signup: (body: { name: string; email: string; password: string; role?: string; organisation?: string }) =>
    request<{ token: string; user: User }>('/api/auth/signup', json('POST', body)),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<User>('/api/auth/me'),
  updateMe: (body: { name: string; role: string; organisation: string }) => request<User>('/api/auth/me', json('PATCH', body)),
  changePassword: (current: string, next: string) => request<{ ok: boolean }>('/api/auth/password', json('POST', { current, new: next })),
  deleteAccount: (password: string) => request<{ deleted: boolean }>('/api/auth/me', json('DELETE', { password })),

  /** Upload with progress (fetch has no upload progress). */
  upload(files: Partial<Record<Role, File>>, label: string, onProgress: (fraction: number) => void): Promise<Scan> {
    const form = new FormData();
    form.append('label', label);
    for (const [role, file] of Object.entries(files)) if (file) form.append(role, file);
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${apiUrl()}/api/scans`);
      for (const [k, v] of Object.entries(authHeaders())) xhr.setRequestHeader(k, v);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
      xhr.onerror = () => reject(new ApiError('Upload failed. Check your connection and that the server is running.', 0));
      xhr.onload = () => {
        let body: { detail?: string } & Partial<Scan> = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* ignore */
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body as Scan);
        else reject(new ApiError(typeof body.detail === 'string' ? body.detail : `Upload failed (${xhr.status})`, xhr.status));
      };
      xhr.send(form);
    });
  },
};

export const sliceUrl = (id: string, plane: Plane, index: number, layer: Sequence | 'seg' | 'prob', labels?: number[]) =>
  `${apiUrl()}/api/scans/${id}/slice/${plane}/${index}.png?layer=${layer}${labels ? `&labels=${labels.join(',')}` : ''}`;

export const maskUrl = (id: string) => `${apiUrl()}/api/scans/${id}/mask.nii.gz`;

export const PROFILE_ROLES = ['Radiologist', 'Neurosurgeon', 'Oncologist', 'Resident', 'Researcher', 'Student', 'Other'];

export const isActive = (s: Status) => s === 'queued' || s === 'preparing' || s === 'segmenting' || s === 'finishing';

export const SEQUENCE_INFO: Record<Sequence, { name: string; hint: string }> = {
  flair: { name: 'FLAIR', hint: 'Shows swelling (edema) brightly' },
  t1ce: { name: 'T1 with contrast', hint: 'T1ce / T1Gd, shows the active tumour' },
  t1: { name: 'T1', hint: 'Plain T1, shows anatomy' },
  t2: { name: 'T2', hint: 'Shows fluid and swelling' },
};

/** Guess the sequence from a file name like BraTS2021_00001_t1ce.nii.gz */
export function guessRole(name: string): Role | null {
  const n = name.toLowerCase().replace(/\.nii(\.gz)?$/, '');
  if (/(t1ce|t1gd|t1c\b|t1_c|t1post|t1-ce|contrast|_ce\b)/.test(n)) return 't1ce';
  if (/flair/.test(n)) return 'flair';
  if (/t2/.test(n)) return 't2';
  if (/t1/.test(n)) return 't1';
  return null;
}

export const isNifti = (name: string) => /\.nii(\.gz)?$/i.test(name);

export const formatDate = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const formatSize = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
