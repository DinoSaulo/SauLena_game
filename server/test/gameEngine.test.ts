import { describe, expect, it } from 'vitest';
import { GameError } from '../src/domain/errors.js';
import { completeTurn, initialProgress, pickQuestion, startGame } from '../src/domain/gameEngine.js';
import type { GameProgress } from '../src/domain/types.js';
import { makeBank, makeMode, seededRandom } from './helpers.js';

const bank = makeBank({ levels: 3, questionsPerLevel: 6 });
const mode = makeMode([2, 2, 2]);

function started(random = seededRandom()): GameProgress {
  return startGame(initialProgress(), { playerCount: 2, usedQuestionIds: new Set() }, bank, random).progress;
}

function expectGameError(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(GameError);
    expect((error as GameError).code).toBe(code);
    return;
  }
  throw new Error(`Expected GameError ${code}`);
}

describe('startGame', () => {
  it('requires both players', () => {
    expectGameError(
      () => startGame(initialProgress(), { playerCount: 1, usedQuestionIds: new Set() }, bank, seededRandom()),
      'WAITING_FOR_PARTNER',
    );
  });

  it('starts at level 0, turn 1, with a level-0 question', () => {
    const progress = started();
    expect(progress).toMatchObject({ status: 'playing', currentLevel: 0, completedInLevel: 0, turnNumber: 1 });
    expect(progress.currentQuestion?.id).toMatch(/^L0-/);
    expect([0, 1]).toContain(progress.askerSeat);
  });

  it('picks the first asker randomly', () => {
    expect(startGame(initialProgress(), { playerCount: 2, usedQuestionIds: new Set() }, bank, () => 0.1).progress.askerSeat).toBe(0);
    expect(startGame(initialProgress(), { playerCount: 2, usedQuestionIds: new Set() }, bank, () => 0.9).progress.askerSeat).toBe(1);
  });

  it('cannot start twice', () => {
    expectGameError(
      () => startGame(started(), { playerCount: 2, usedQuestionIds: new Set() }, bank, seededRandom()),
      'GAME_ALREADY_STARTED',
    );
  });
});

describe('completeTurn', () => {
  it('alternates the asker and advances the turn', () => {
    const progress = started();
    const asker = progress.askerSeat!;
    const next = completeTurn(progress, { actorSeat: asker, turnNumber: 1, usedQuestionIds: new Set(), mode }, bank, seededRandom());
    expect(next.outcome).toBe('next-turn');
    expect(next.progress.askerSeat).toBe(asker === 0 ? 1 : 0);
    expect(next.progress.turnNumber).toBe(2);
    expect(next.progress.completedInLevel).toBe(1);
    expect(next.progress.totalCompleted).toBe(1);
  });

  it('only lets the asker complete the turn', () => {
    const progress = started();
    const listener = progress.askerSeat === 0 ? 1 : 0;
    expectGameError(
      () => completeTurn(progress, { actorSeat: listener, turnNumber: 1, usedQuestionIds: new Set(), mode }, bank, seededRandom()),
      'NOT_YOUR_TURN',
    );
  });

  it('rejects stale turn numbers (double click / outdated screen)', () => {
    const progress = started();
    expectGameError(
      () =>
        completeTurn(progress, { actorSeat: progress.askerSeat!, turnNumber: 0, usedQuestionIds: new Set(), mode }, bank, seededRandom()),
      'STALE_TURN',
    );
  });

  it('rejects completing before the game starts', () => {
    expectGameError(
      () => completeTurn(initialProgress(), { actorSeat: 0, turnNumber: 0, usedQuestionIds: new Set(), mode }, bank, seededRandom()),
      'GAME_NOT_STARTED',
    );
  });

  it('levels up only after all questions of the level, without skipping levels, then finishes', () => {
    let progress = started();
    const used = new Set([progress.currentQuestion!.id]);
    const outcomes: string[] = [];
    const levelsSeen: number[] = [progress.currentLevel];

    while (progress.status === 'playing') {
      const t = completeTurn(
        progress,
        { actorSeat: progress.askerSeat!, turnNumber: progress.turnNumber, usedQuestionIds: used, mode },
        bank,
        seededRandom(progress.turnNumber),
      );
      outcomes.push(t.outcome);
      progress = t.progress;
      if (progress.currentQuestion) {
        expect(progress.currentQuestion.id.startsWith(`L${progress.currentLevel}-`)).toBe(true);
        used.add(progress.currentQuestion.id);
      }
      levelsSeen.push(progress.currentLevel);
    }

    expect(outcomes).toEqual(['next-turn', 'level-up', 'next-turn', 'level-up', 'next-turn', 'finished']);
    expect(levelsSeen).toEqual([0, 0, 1, 1, 2, 2, 2]);
    expect(progress).toMatchObject({ status: 'finished', totalCompleted: 6, askerSeat: null, currentQuestion: null });
    expectGameError(
      () => completeTurn(progress, { actorSeat: 0, turnNumber: progress.turnNumber, usedQuestionIds: used, mode }, bank, seededRandom()),
      'GAME_FINISHED',
    );
  });

  it('uses the game mode quota of each level', () => {
    const uneven = makeMode([3, 1, 2]);
    let progress = started();
    const used = new Set([progress.currentQuestion!.id]);
    const levelsPerTurn = [progress.currentLevel];
    while (progress.status === 'playing') {
      progress = completeTurn(
        progress,
        { actorSeat: progress.askerSeat!, turnNumber: progress.turnNumber, usedQuestionIds: used, mode: uneven },
        bank,
        seededRandom(progress.turnNumber),
      ).progress;
      if (progress.currentQuestion) {
        used.add(progress.currentQuestion.id);
        levelsPerTurn.push(progress.currentLevel);
      }
    }
    expect(levelsPerTurn).toEqual([0, 0, 0, 1, 2, 2]);
    expect(progress.totalCompleted).toBe(uneven.totalQuestions);
  });
});

describe('pickQuestion with the couple history', () => {
  const ids = bank.getLevel(0).questions.map((q) => q.id); // L0-001 … L0-006
  const seen = (entries: Array<[string, number, string]>) =>
    new Map(entries.map(([id, timesSeen, lastSeenAt]) => [id, { timesSeen, lastSeenAt }]));

  it('always prefers questions the couple has never seen', () => {
    const history = seen(ids.slice(0, 5).map((id) => [id, 1, '2026-01-01T00:00:00Z']));
    for (let i = 0; i < 30; i++) {
      expect(pickQuestion(bank, 0, new Set(), seededRandom(i), history).id).toBe(ids[5]);
    }
  });

  it('when everything was seen, picks among the least seen and longest ago', () => {
    const history = seen([
      [ids[0]!, 3, '2026-01-01T00:00:00Z'],
      [ids[1]!, 1, '2026-06-01T00:00:00Z'],
      [ids[2]!, 1, '2026-01-01T00:00:00Z'], // seen once, the longest ago
      [ids[3]!, 1, '2026-05-01T00:00:00Z'],
      [ids[4]!, 2, '2025-01-01T00:00:00Z'],
      [ids[5]!, 1, '2026-07-01T00:00:00Z'],
    ]);
    // 4 questions were seen once; the oldest quarter of them is exactly one question.
    for (let i = 0; i < 30; i++) {
      expect(pickQuestion(bank, 0, new Set(), seededRandom(i), history).id).toBe(ids[2]);
    }
  });

  it('still never repeats a question inside the same game', () => {
    const history = seen(ids.map((id) => [id, 1, '2026-01-01T00:00:00Z']));
    const used = new Set(ids.slice(0, 5));
    expect(pickQuestion(bank, 0, used, seededRandom(), history).id).toBe(ids[5]);
  });
});

describe('pickQuestion', () => {
  it('never returns a question already used in the game', () => {
    const level = bank.getLevel(0);
    const used = new Set(level.questions.slice(0, 5).map((q) => q.id));
    for (let i = 0; i < 20; i++) {
      expect(pickQuestion(bank, 0, used, seededRandom(i)).id).toBe(level.questions[5]!.id);
    }
  });

  it('fails loudly when the level is exhausted', () => {
    const used = new Set(bank.getLevel(1).questions.map((q) => q.id));
    expect(() => pickQuestion(bank, 1, used, seededRandom())).toThrow(/No unused questions/);
  });

  it('handles a random source returning values close to 1', () => {
    expect(pickQuestion(bank, 0, new Set(), () => 0.9999999999)).toBeDefined();
  });
});
