import type { GameModeInfo, GameStateView } from '@saulena/shared';

export const MODES: GameModeInfo[] = [
  { id: 'rapido', name: 'Rápido', description: 'Curto', totalQuestions: 18 },
  { id: 'equilibrado', name: 'Equilibrado', description: 'Médio', totalQuestions: 28 },
  { id: 'longo', name: 'Longo', description: 'Longo', totalQuestions: 56 },
];

export function makeState(overrides: Partial<GameStateView> = {}): GameStateView {
  return {
    mode: MODES[1]!,
    modes: MODES,
    code: 'K7M2QX',
    status: 'playing',
    you: 0,
    players: [
      { seat: 0, name: 'Ana', connected: true },
      { seat: 1, name: 'Bruno', connected: true },
    ],
    levels: Array.from({ length: 11 }, (_, level) => ({
      level,
      title: `Título ${level}`,
      description: `Descrição ${level}`,
      questionsPerGame: 3,
    })),
    currentLevel: 0,
    completedInLevel: 0,
    totalCompleted: 0,
    totalQuestions: 33,
    currentTurn: {
      turnNumber: 1,
      level: 0,
      askerSeat: 0,
      question: { id: 'L0-001', text: 'Qual é a tua mania mais engraçada?' },
    },
    ...overrides,
  };
}
