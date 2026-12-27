import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  PLAYER_NAME_MAX_LENGTH,
  ROOM_CODE_LENGTH,
  ROOM_CODE_PATTERN,
  normalizeRoomCode,
  type GameModeInfo,
} from '@saulena/shared';
import { ModePicker } from '../components/ModePicker';
import { Shell } from '../components/Shell';
import { Button, Card, ErrorMessage, TextField } from '../components/ui';
import { api, ApiRequestError } from '../lib/api';
import { deviceId, lastUsedName, rememberName, saveSession } from '../lib/session';

/**
 * One form for both flows: creating a room asks for a name and the game mode, joining for the code and a name.
 */
export function EnterRoomPage({ mode }: { mode: 'create' | 'join' }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [name, setName] = useState(lastUsedName);
  const [code, setCode] = useState(() => normalizeRoomCode(searchParams.get('codigo') ?? ''));
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [gameModes, setGameModes] = useState<GameModeInfo[] | null>(null);
  const [gameMode, setGameMode] = useState<string | null>(null);

  const isJoin = mode === 'join';

  // Only the room creator picks the mode; if the list cannot load, the server default is used.
  useEffect(() => {
    if (isJoin) return;
    let cancelled = false;
    api
      .gameModes()
      .then((response) => {
        if (cancelled) return;
        setGameModes(response.modes);
        setGameMode(response.defaultMode);
      })
      .catch(() => !cancelled && setGameModes([]));
    return () => {
      cancelled = true;
    };
  }, [isJoin]);

  const trimmedName = name.trim();
  const codeValid = ROOM_CODE_PATTERN.test(code);
  const canSubmit = trimmedName.length > 0 && (!isJoin || codeValid);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const device = deviceId();
      const session = isJoin
        ? await api.joinRoom(code, { name: trimmedName, deviceId: device })
        : await api.createRoom({ name: trimmedName, mode: gameMode ?? undefined, deviceId: device });
      saveSession({ ...session, name: trimmedName });
      rememberName(trimmedName);
      navigate(`/sala/${session.code}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Algo correu mal. Tenta novamente.');
      setSubmitting(false);
    }
  }

  return (
    <Shell>
      <div className="animate-float-in flex flex-1 flex-col justify-center gap-6 pb-12">
        <div>
          <h1 className="font-display text-3xl font-semibold sm:text-4xl">
            {isJoin ? 'Entrar numa sala' : 'Criar nova sala'}
          </h1>
          <p className="mt-2 text-ink-soft">
            {isJoin
              ? 'Escreve o código que o teu par te enviou para jogarem juntos.'
              : 'Vais receber um código para enviar ao teu par.'}
          </p>
        </div>
        <Card>
          <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
            {isJoin && (
              <TextField
                label="Código da sala"
                value={code}
                onChange={(e) => setCode(normalizeRoomCode(e.target.value).slice(0, ROOM_CODE_LENGTH))}
                placeholder="EX.: K7M2QX"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                inputMode="text"
                className="font-display text-2xl tracking-[0.3em] uppercase"
                autoFocus={!code}
              />
            )}
            <TextField
              label="Que nome queres usar no jogo?"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={PLAYER_NAME_MAX_LENGTH}
              placeholder="O teu nome ou alcunha"
              autoComplete="nickname"
              autoFocus={!isJoin || Boolean(code)}
            />
            {!isJoin && gameModes && gameModes.length > 0 && (
              <ModePicker modes={gameModes} value={gameMode} onChange={setGameMode} label="Quanto tempo têm?" />
            )}
            {!isJoin && (
              <p className="-mt-2 text-sm text-ink-soft">Podes mudar o modo na sala de espera, antes de começarem.</p>
            )}
            <ErrorMessage>{error}</ErrorMessage>
            <Button type="submit" block loading={submitting} disabled={!canSubmit}>
              {isJoin ? 'Entrar' : 'Criar sala'}
            </Button>
          </form>
        </Card>
      </div>
    </Shell>
  );
}
