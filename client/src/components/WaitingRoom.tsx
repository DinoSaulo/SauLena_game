import { ROOM_OWNER_SEAT, type GameStateView } from '@saulena/shared';
import { ModePicker } from './ModePicker';
import { RoomCode } from './RoomCode';
import { Button, Card, ErrorMessage, PresenceDot } from './ui';

interface WaitingRoomProps {
  state: GameStateView;
  pending: boolean;
  canAct: boolean;
  actionError: string | null;
  onStart: () => void;
  onSetMode: (modeId: string) => void;
}

export function WaitingRoom({ state, pending, canAct, actionError, onStart, onSetMode }: WaitingRoomProps) {
  const partnerJoined = state.players.length === 2;
  const everyoneOnline = partnerJoined && state.players.every((p) => p.connected);
  const totalLevels = state.levels.length;
  const isOwner = state.you === ROOM_OWNER_SEAT;
  const owner = state.players.find((p) => p.seat === ROOM_OWNER_SEAT);

  return (
    <div className="animate-float-in flex flex-1 flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl font-semibold sm:text-4xl">
          {partnerJoined ? 'Tudo pronto para começar' : 'Sala criada!'}
        </h1>
        <p className="mt-2 text-ink-soft">
          {partnerJoined
            ? `${totalLevels} níveis e ${state.totalQuestions} perguntas esperam por vocês. Quem perguntar primeiro é sorteado.`
            : 'Envia este código ao teu par para entrarem os dois na sala.'}
        </p>
      </div>

      {!partnerJoined && (
        <Card>
          <RoomCode code={state.code} />
        </Card>
      )}

      <Card className="flex flex-col gap-3">
        {isOwner ? (
          <ModePicker
            modes={state.modes}
            value={state.mode.id}
            onChange={onSetMode}
            disabled={!canAct || pending}
            label="Modo de jogo"
          />
        ) : (
          <div aria-live="polite">
            <h2 className="text-sm font-semibold tracking-wide text-ink-soft uppercase">Modo de jogo</h2>
            <p className="mt-1 flex items-baseline justify-between gap-2">
              <span className="font-semibold">{state.mode.name}</span>
              <span className="text-sm font-semibold text-coral-deep">{state.mode.totalQuestions} perguntas</span>
            </p>
            <p className="text-sm text-ink-soft">{state.mode.description}</p>
            <p className="mt-2 text-xs text-ink-soft">Escolhido por {owner?.name ?? 'quem criou a sala'}.</p>
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-4">
        <h2 className="text-sm font-semibold tracking-wide text-ink-soft uppercase">Na sala</h2>
        <ul className="flex flex-col gap-3">
          {[0, 1].map((seat) => {
            const player = state.players.find((p) => p.seat === seat);
            return (
              <li key={seat} className="flex items-center gap-3 rounded-2xl bg-cream px-4 py-3">
                {player ? (
                  <>
                    <PresenceDot online={player.connected} />
                    <span className="font-semibold">{player.name}</span>
                    {player.seat === state.you && <span className="text-sm text-ink-soft">(tu)</span>}
                    <span className="ml-auto text-sm text-ink-soft">{player.connected ? 'online' : 'offline'}</span>
                  </>
                ) : (
                  <>
                    <PresenceDot online={false} />
                    <span className="animate-pulse-soft text-ink-soft">À espera do teu par…</span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {partnerJoined && !everyoneOnline && (
          <p className="text-sm text-ink-soft">À espera de que os dois estejam ligados para começar.</p>
        )}
        <ErrorMessage>{actionError}</ErrorMessage>
        <Button block onClick={onStart} loading={pending} disabled={!everyoneOnline || !canAct} className="min-h-14 text-lg">
          Começar o jogo
        </Button>
      </Card>

      {partnerJoined && (
        <p className="text-center text-sm text-ink-soft">
          Código da sala: <span className="font-display tracking-widest text-ink">{state.code}</span>
        </p>
      )}
    </div>
  );
}
