import { useEffect } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { normalizeRoomCode } from '@saulena/shared';
import { CompletionScreen } from '../components/CompletionScreen';
import { GameScreen } from '../components/GameScreen';
import { LevelTransition } from '../components/LevelTransition';
import { Shell } from '../components/Shell';
import { Card, Spinner } from '../components/ui';
import { WaitingRoom } from '../components/WaitingRoom';
import { useGameRoom, type ConnectionStatus } from '../hooks/useGameRoom';
import { clearSession, loadSession } from '../lib/session';
import { levelGradient, levelTheme } from '../theme/levels';

export function RoomPage() {
  const code = normalizeRoomCode(useParams().code ?? '');
  const session = loadSession(code);
  // No stored identity for this room on this device: go through the join form.
  if (!session) return <Navigate to={`/entrar?codigo=${code}`} replace />;
  return <ConnectedRoom code={code} token={session.playerToken} />;
}

function ConnectionBadge({ status, light }: { status: ConnectionStatus; light: boolean }) {
  if (status === 'connected') return null;
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ${
        light ? 'bg-white/20 text-white' : 'bg-ink/5 text-ink-soft'
      }`}
    >
      <Spinner className="size-3" />
      {status === 'connecting' ? 'A ligar…' : 'Sem ligação, a tentar de novo…'}
    </span>
  );
}

function ConnectedRoom({ code, token }: { code: string; token: string }) {
  const room = useGameRoom(code, token);
  const { state, status, fatalError, moment } = room;

  // The stored session is no longer valid (room gone or token rejected): forget it.
  useEffect(() => {
    if (fatalError) clearSession(code);
  }, [fatalError, code]);

  if (fatalError) {
    return (
      <Shell>
        <Card className="mt-10 flex flex-col gap-4 text-center">
          <h1 className="font-display text-2xl font-semibold">Não foi possível entrar na sala</h1>
          <p className="text-ink-soft">{fatalError.message}</p>
          <Link to="/" className="font-semibold text-coral-deep underline-offset-4 hover:underline">
            Voltar ao início
          </Link>
        </Card>
      </Shell>
    );
  }

  if (!state) {
    return (
      <Shell>
        <div className="flex flex-1 items-center justify-center gap-3 text-ink-soft" role="status">
          <Spinner /> A entrar na sala {code}…
        </div>
      </Shell>
    );
  }

  const inGame = state.status !== 'waiting';
  // The finished screen keeps the deepest level's colours.
  const themedLevel = state.status === 'finished' ? state.levels.length - 1 : state.currentLevel;
  const light = inGame && (state.status === 'finished' || levelTheme(themedLevel).dark);
  const canAct = status === 'connected';

  return (
    <Shell
      background={inGame ? levelGradient(themedLevel) : undefined}
      light={light}
      headerRight={<ConnectionBadge status={status} light={light} />}
    >
      {state.status === 'waiting' && (
        <WaitingRoom
          state={state}
          pending={room.pending}
          canAct={canAct}
          actionError={room.actionError}
          onStart={room.startGame}
          onSetMode={room.setMode}
        />
      )}
      {state.status === 'playing' && state.currentTurn && (
        <GameScreen
          state={state}
          pending={room.pending}
          canAct={canAct}
          actionError={room.actionError}
          onComplete={room.completeTurn}
        />
      )}
      {state.status === 'finished' && <CompletionScreen state={state} token={token} />}

      {moment?.kind === 'level-up' && state.levels[moment.from] && state.levels[moment.to] && (
        <LevelTransition
          from={state.levels[moment.from]!}
          to={state.levels[moment.to]!}
          totalLevels={state.levels.length}
          onContinue={room.dismissMoment}
        />
      )}
    </Shell>
  );
}
