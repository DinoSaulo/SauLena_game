import { describe, expect, it } from 'vitest';
import { detectMoment } from '../src/lib/transitions';
import { makeState } from './fixtures';

describe('detectMoment', () => {
  it('celebrates a live level change', () => {
    expect(detectMoment(makeState({ currentLevel: 2 }), makeState({ currentLevel: 3 }))).toEqual({
      kind: 'level-up',
      from: 2,
      to: 3,
    });
  });

  it('does not celebrate on first load or after reconnecting', () => {
    expect(detectMoment(null, makeState({ currentLevel: 5 }))).toBeNull();
  });

  it('ignores normal turns within a level', () => {
    expect(detectMoment(makeState(), makeState({ completedInLevel: 1 }))).toBeNull();
  });

  it('marks the end of the game', () => {
    expect(detectMoment(makeState({ currentLevel: 10 }), makeState({ status: 'finished', currentLevel: 10 }))).toEqual({
      kind: 'finished',
    });
  });

  it('does not treat the game start as a level change', () => {
    expect(detectMoment(makeState({ status: 'waiting', currentTurn: null }), makeState())).toBeNull();
  });
});
