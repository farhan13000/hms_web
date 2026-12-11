// The waiting-area TV remembers its set-up (device token + doctors) in its own browser.
// This is a display-only device token (it can read tokens and rooms, nothing else), not a user sign-in,
// so keeping it in localStorage is fine; a user's access token never goes here.

export type DisplayConfig = { token: string; doctorIds: string[] };

const KEY = 'hms.opdDisplay';

export function loadDisplayConfig(): DisplayConfig | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<DisplayConfig>;
    if (typeof value.token !== 'string' || !Array.isArray(value.doctorIds) || !value.doctorIds.length)
      return null;
    return { token: value.token, doctorIds: value.doctorIds.filter((d) => typeof d === 'string') };
  } catch {
    return null;
  }
}

export const saveDisplayConfig = (config: DisplayConfig) => localStorage.setItem(KEY, JSON.stringify(config));
export const clearDisplayConfig = () => localStorage.removeItem(KEY);

/** Reads "#token=…&doctors=a,b" (the set-up link from Admin → TV displays). */
export function parseSetupHash(hash: string): DisplayConfig | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const token = params.get('token')?.trim() ?? '';
  const doctorIds = (params.get('doctors') ?? '')
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean)
    .slice(0, 12);
  return token.length >= 20 && doctorIds.length ? { token, doctorIds } : null;
}

/** The link an admin opens on the TV once. */
export const setupLink = (origin: string, token: string, doctorIds: string[]) =>
  `${origin}/display#token=${encodeURIComponent(token)}&doctors=${doctorIds.join(',')}`;
