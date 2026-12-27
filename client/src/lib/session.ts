import type { RoomSessionResponse } from '@saulena/shared';

/**
 * The player token is the only proof of identity in a room, so it is kept in
 * localStorage: closing the tab or refreshing the page brings the player back
 * to the same seat. Storage may be unavailable (private mode), hence the guards.
 */
const KEY_PREFIX = 'saulena:session:';

export interface StoredSession extends RoomSessionResponse {
  name: string;
}

export function saveSession(session: StoredSession): void {
  try {
    localStorage.setItem(KEY_PREFIX + session.code, JSON.stringify(session));
  } catch {
    // Without storage the game still works until the page is closed.
  }
}

export function loadSession(code: string): StoredSession | null {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + code);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof parsed.playerToken !== 'string' || parsed.code !== code) return null;
    return parsed as StoredSession;
  } catch {
    return null;
  }
}

export function clearSession(code: string): void {
  try {
    localStorage.removeItem(KEY_PREFIX + code);
  } catch {
    // ignore
  }
}

/** Most recent rooms first, so the home page can offer "continue playing". */
export function listSessions(): StoredSession[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(KEY_PREFIX))
      .map((key) => loadSession(key.slice(KEY_PREFIX.length)))
      .filter((s): s is StoredSession => s !== null);
  } catch {
    return [];
  }
}

const NAME_KEY = 'saulena:last-name';
const DEVICE_KEY = 'saulena:device-id';

/**
 * Anonymous id of this browser. It lets the server remember which questions were
 * already asked on this device, so new games avoid repeating them. It identifies
 * nothing else and is created once per browser.
 */
export function deviceId(): string | undefined {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const created = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    // Without storage (private mode, blocked cookies) the game works, just without cross-game memory.
    return undefined;
  }
}

export function rememberName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // ignore
  }
}

export function lastUsedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}
