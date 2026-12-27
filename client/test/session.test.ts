import { describe, expect, it } from 'vitest';
import { clearSession, deviceId, listSessions, loadSession, saveSession } from '../src/lib/session';

const session = { code: 'K7M2QX', seat: 1 as const, playerToken: 'secret-token-123456', name: 'Bruno' };

describe('session storage', () => {
  it('saves, loads, lists and clears a room session', () => {
    saveSession(session);
    expect(loadSession('K7M2QX')).toEqual(session);
    expect(listSessions()).toEqual([session]);
    clearSession('K7M2QX');
    expect(loadSession('K7M2QX')).toBeNull();
  });

  it('creates one anonymous device id and keeps reusing it', () => {
    const first = deviceId();
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(deviceId()).toBe(first);
  });

  it('ignores corrupted entries', () => {
    localStorage.setItem('saulena:session:K7M2QX', '{not json');
    expect(loadSession('K7M2QX')).toBeNull();
    expect(listSessions()).toEqual([]);
  });
});
