import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  AckResponse,
  ApiError,
  ClientToServerEvents,
  GameStateView,
  ServerToClientEvents,
} from '@saulena/shared';
import { detectMoment, type GameMoment } from '../lib/transitions';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'failed';

/** Errors that mean the stored session can never work again (no point retrying). */
const FATAL_CODES = new Set<ApiError['code']>(['UNAUTHORIZED', 'ROOM_NOT_FOUND']);

/** Errors caused by a stale screen or a double tap; the next state broadcast fixes the UI. */
const BENIGN_CODES = new Set<ApiError['code']>(['STALE_TURN', 'GAME_ALREADY_STARTED']);

const ACK_TIMEOUT_MS = 8000;

export interface GameRoom {
  state: GameStateView | null;
  status: ConnectionStatus;
  fatalError: ApiError | null;
  actionError: string | null;
  pending: boolean;
  moment: GameMoment | null;
  dismissMoment: () => void;
  startGame: () => void;
  setMode: (modeId: string) => void;
  completeTurn: () => void;
}

export function useGameRoom(code: string, token: string): GameRoom {
  const [state, setState] = useState<GameStateView | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [fatalError, setFatalError] = useState<ApiError | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [moment, setMoment] = useState<GameMoment | null>(null);
  const socketRef = useRef<GameSocket | null>(null);
  const stateRef = useRef<GameStateView | null>(null);

  useEffect(() => {
    const socket: GameSocket = io({
      auth: { code, token },
      reconnectionDelay: 500,
      reconnectionDelayMax: 4000,
    });
    socketRef.current = socket;
    let everConnected = false;

    socket.on('connect', () => {
      everConnected = true;
      setStatus('connected');
    });

    socket.on('disconnect', () => {
      setStatus('reconnecting');
      // A fresh snapshot arrives on reconnect; it must not replay celebrations.
      stateRef.current = null;
    });

    socket.on('connect_error', (error: Error & { data?: { code?: ApiError['code'] } }) => {
      const errorCode = error.data?.code;
      if (errorCode && FATAL_CODES.has(errorCode)) {
        setFatalError({ code: errorCode, message: error.message });
        setStatus('failed');
        socket.disconnect();
        return;
      }
      // Network problems: socket.io keeps retrying on its own.
      setStatus(everConnected ? 'reconnecting' : 'connecting');
    });

    socket.on('room:state', (next) => {
      const detected = detectMoment(stateRef.current, next);
      if (detected) setMoment(detected);
      stateRef.current = next;
      setState(next);
      setPending(false);
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [code, token]);

  const handleAck = useCallback((response: AckResponse) => {
    if (response.ok) return; // pending clears when the new state arrives
    setPending(false);
    if (!BENIGN_CODES.has(response.error.code)) setActionError(response.error.message);
  }, []);

  const startGame = useCallback(() => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    setActionError(null);
    setPending(true);
    socket.timeout(ACK_TIMEOUT_MS).emit('game:start', (err, response) => {
      if (err) {
        setPending(false);
        setActionError('O servidor demorou a responder. Tenta de novo.');
        return;
      }
      handleAck(response);
    });
  }, [handleAck]);

  const setMode = useCallback(
    (modeId: string) => {
      const socket = socketRef.current;
      if (!socket?.connected || stateRef.current?.mode.id === modeId) return;
      setActionError(null);
      setPending(true);
      socket.timeout(ACK_TIMEOUT_MS).emit('room:set-mode', { mode: modeId }, (err, response) => {
        if (err) {
          setPending(false);
          setActionError('O servidor demorou a responder. Tenta de novo.');
          return;
        }
        handleAck(response);
      });
    },
    [handleAck],
  );

  const completeTurn = useCallback(() => {
    const socket = socketRef.current;
    const turn = stateRef.current?.currentTurn;
    if (!socket?.connected || !turn) return;
    setActionError(null);
    setPending(true);
    socket.timeout(ACK_TIMEOUT_MS).emit('turn:complete', { turnNumber: turn.turnNumber }, (err, response) => {
      if (err) {
        setPending(false);
        setActionError('O servidor demorou a responder. Tenta de novo.');
        return;
      }
      handleAck(response);
    });
  }, [handleAck]);

  const dismissMoment = useCallback(() => setMoment(null), []);

  return { state, status, fatalError, actionError, pending, moment, dismissMoment, startGame, setMode, completeTurn };
}
