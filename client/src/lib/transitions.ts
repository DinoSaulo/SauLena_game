import type { GameStateView } from '@saulena/shared';

export type GameMoment =
  | { kind: 'level-up'; from: number; to: number }
  | { kind: 'finished' };

/**
 * Decides whether a state update deserves a special moment on screen.
 * Only live changes count: the first state after loading or reconnecting never
 * triggers a celebration, so refreshing the page does not replay it.
 */
export function detectMoment(previous: GameStateView | null, next: GameStateView): GameMoment | null {
  if (!previous || previous.status !== 'playing') return null;
  if (next.status === 'finished') return { kind: 'finished' };
  if (next.status === 'playing' && next.currentLevel > previous.currentLevel) {
    return { kind: 'level-up', from: previous.currentLevel, to: next.currentLevel };
  }
  return null;
}
