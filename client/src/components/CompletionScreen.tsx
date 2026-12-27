import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { GameStateView, HistoryEntry } from '@saulena/shared';
import { api } from '../lib/api';
import { levelTheme } from '../theme/levels';

interface CompletionScreenProps {
  state: GameStateView;
  token: string;
}

export function CompletionScreen({ state, token }: CompletionScreenProps) {
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const names = state.players.map((p) => p.name);

  useEffect(() => {
    let cancelled = false;
    api
      .history(state.code, token)
      .then((response) => !cancelled && setHistory(response.entries))
      .catch(() => !cancelled && setHistoryError(true));
    return () => {
      cancelled = true;
    };
  }, [state.code, token]);

  return (
    <div className="animate-float-in flex flex-col gap-8 text-white">
      <section className="flex flex-col items-center gap-4 pt-8 text-center">
        <span aria-hidden="true" className="animate-pop text-7xl">
          ♡
        </span>
        <h1 className="font-display text-4xl leading-tight font-semibold text-balance sm:text-5xl">
          {names.join(' & ')}, vocês chegaram ao fim.
        </h1>
        <p className="max-w-md text-lg opacity-90 text-pretty">
          Foram {state.totalCompleted} perguntas, do riso às conversas mais profundas. O mais importante não estava nas
          perguntas — estava no que ouviram um do outro.
        </p>
        <p className="font-display text-xl italic opacity-90">Que esta conversa continue fora do jogo.</p>
        <Link
          to="/criar"
          className="mt-2 inline-flex min-h-12 items-center justify-center rounded-2xl bg-white px-6 font-semibold text-ink shadow-lg shadow-black/15 transition hover:bg-white/90"
        >
          Jogar de novo
        </Link>
      </section>

      <section aria-labelledby="historico" className="rounded-[2rem] bg-white p-5 text-ink shadow-2xl shadow-black/20 sm:p-7">
        <h2 id="historico" className="font-display text-2xl font-semibold">
          O vosso caminho
        </h2>
        <p className="mb-4 text-sm text-ink-soft">Todas as perguntas desta partida, para revisitar quando quiserem.</p>
        {historyError && <p className="text-sm text-ink-soft">Não foi possível carregar o histórico agora.</p>}
        {!history && !historyError && <p className="animate-pulse-soft text-sm text-ink-soft">A carregar…</p>}
        {history && (
          <div className="flex flex-col gap-2">
            {state.levels.map((level) => {
              const entries = history.filter((h) => h.level === level.level);
              if (entries.length === 0) return null;
              const theme = levelTheme(level.level);
              return (
                <details key={level.level} className="group rounded-2xl bg-cream px-4 py-3 open:pb-4">
                  <summary className="flex cursor-pointer list-none items-center gap-3 font-semibold">
                    <span
                      aria-hidden="true"
                      className="flex size-8 items-center justify-center rounded-full text-sm text-white"
                      style={{ background: theme.to }}
                    >
                      {level.level}
                    </span>
                    {level.title}
                    <span aria-hidden="true" className="ml-auto text-ink-soft transition group-open:rotate-180">
                      ⌄
                    </span>
                  </summary>
                  <ol className="mt-3 flex flex-col gap-2 pl-11">
                    {entries.map((entry) => (
                      <li key={entry.turnNumber} className="text-ink">
                        {entry.question.text}
                        <span className="block text-xs text-ink-soft">
                          perguntado por {state.players.find((p) => p.seat === entry.askerSeat)?.name}
                        </span>
                      </li>
                    ))}
                  </ol>
                </details>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
