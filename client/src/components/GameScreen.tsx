import { useEffect, useState } from 'react';
import type { GameStateView, PlayerView } from '@saulena/shared';
import { levelTheme } from '../theme/levels';
import { Button, ErrorMessage, PresenceDot } from './ui';

interface GameScreenProps {
  state: GameStateView;
  pending: boolean;
  canAct: boolean;
  actionError: string | null;
  onComplete: () => void;
}

export function PlayerChip({ player, active, isYou }: { player: PlayerView; active: boolean; isYou: boolean }) {
  return (
    <div
      className={`flex min-w-0 flex-1 items-center gap-2 rounded-2xl px-3 py-2 text-sm transition ${
        active ? 'bg-white text-ink shadow-lg shadow-black/10' : 'bg-white/20 text-current'
      }`}
    >
      <PresenceDot online={player.connected} />
      <span className="truncate font-semibold">{player.name}</span>
      {isYou && <span className="shrink-0 text-xs opacity-70">(tu)</span>}
      <span className="sr-only">{player.connected ? 'online' : 'offline'}</span>
    </div>
  );
}

/** One dot per level; the journey so far is filled in. */
export function LevelTrack({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center gap-1" aria-hidden="true">
      {Array.from({ length: total }, (_, level) => (
        <span
          key={level}
          className={`h-1.5 flex-1 rounded-full transition-all duration-500 ${
            level < current ? 'bg-white/80' : level === current ? 'bg-white' : 'bg-white/20'
          } ${level === current ? 'h-2.5' : ''}`}
        />
      ))}
    </div>
  );
}

export function GameScreen({ state, pending, canAct, actionError, onComplete }: GameScreenProps) {
  const turn = state.currentTurn!;
  const level = state.levels[state.currentLevel]!;
  const theme = levelTheme(state.currentLevel);
  const isAsker = turn.askerSeat === state.you;
  const asker = state.players.find((p) => p.seat === turn.askerSeat);
  const partner = state.players.find((p) => p.seat !== state.you);
  const [revealed, setRevealed] = useState(false);

  // Each new question starts hidden for the person answering.
  useEffect(() => setRevealed(false), [turn.turnNumber]);

  const textColor = theme.dark ? 'text-white' : 'text-ink';
  const questionNumber = state.completedInLevel + 1;

  return (
    <div className={`flex flex-1 flex-col gap-5 ${textColor}`}>
      <section aria-label="Progresso" className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-semibold tracking-wide uppercase opacity-80">
            Nível {level.level} de {state.levels.length - 1}
          </p>
          <p className="text-sm opacity-80">
            Pergunta {questionNumber} de {level.questionsPerGame}
          </p>
        </div>
        <h1 className="font-display text-2xl leading-tight font-semibold sm:text-3xl">
          <span aria-hidden="true" className="mr-2">
            {theme.symbol}
          </span>
          {level.title}
        </h1>
        <LevelTrack current={state.currentLevel} total={state.levels.length} />
        <div
          role="progressbar"
          aria-label="Progresso total do jogo"
          aria-valuemin={0}
          aria-valuemax={state.totalQuestions}
          aria-valuenow={state.totalCompleted}
          className="text-xs opacity-75"
        >
          {state.totalCompleted} de {state.totalQuestions} perguntas no total
        </div>
      </section>

      <section aria-label="Participantes" className="flex gap-2">
        {state.players.map((player) => (
          <PlayerChip key={player.seat} player={player} active={player.seat === turn.askerSeat} isYou={player.seat === state.you} />
        ))}
      </section>

      {partner && !partner.connected && (
        <p className="rounded-2xl bg-black/15 px-4 py-3 text-sm backdrop-blur-sm">
          {partner.name} perdeu a ligação. O progresso está guardado e continuam assim que voltar.
        </p>
      )}

      <article
        key={turn.turnNumber}
        className="animate-float-in flex flex-1 flex-col justify-between gap-6 rounded-[2rem] bg-white p-6 text-ink shadow-2xl shadow-black/15 sm:p-8"
        aria-live="polite"
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm font-semibold" style={{ color: theme.to }}>
            {isAsker
              ? `É a tua vez de perguntar${partner ? ` a ${partner.name}` : ''}`
              : `${asker?.name ?? 'O teu par'} vai perguntar-te`}
          </p>
          {isAsker || revealed ? (
            <p className="font-display text-[1.75rem] leading-snug font-medium text-balance sm:text-4xl">
              {turn.question.text}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setRevealed(true)}
              className="group relative overflow-hidden rounded-2xl bg-sand/60 p-5 text-left"
            >
              <span aria-hidden="true" className="block font-display text-[1.75rem] leading-snug blur-md select-none">
                {turn.question.text}
              </span>
              <span className="absolute inset-0 flex items-center justify-center text-base font-semibold text-ink-soft group-hover:text-ink">
                Ouve a pergunta — ou toca para ver
              </span>
            </button>
          )}
        </div>

        {isAsker ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ink-soft">
              Lê em voz alta, ouve com calma e confirma quando {partner?.name ?? 'o teu par'} acabar de responder.
            </p>
            <ErrorMessage>{actionError}</ErrorMessage>
            <Button block onClick={onComplete} loading={pending} disabled={!canAct} className="min-h-14 text-lg">
              Resposta concluída
            </Button>
          </div>
        ) : (
          <p className="text-sm text-ink-soft">
            Responde em voz alta. Quando acabares, {asker?.name ?? 'o teu par'} confirma e a próxima pergunta é tua.
          </p>
        )}
      </article>
    </div>
  );
}
