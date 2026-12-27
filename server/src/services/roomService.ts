import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  MAX_PLAYERS_PER_ROOM,
  PLAYER_NAME_MAX_LENGTH,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_CODE_PATTERN,
  ROOM_OWNER_SEAT,
  DEVICE_ID_PATTERN,
  normalizeRoomCode,
  type GameModesResponse,
  type GameStateView,
  type HistoryEntry,
  type RoomSessionResponse,
  type Seat,
} from '@saulena/shared';
import { GameError } from '../domain/errors.js';
import * as engine from '../domain/gameEngine.js';
import type { TransitionOutcome } from '../domain/gameEngine.js';
import type { GameMode, GameModeCatalog, QuestionBank, RandomSource } from '../domain/types.js';
import type { PlayerRecord, RoomRecord, RoomRepository } from '../persistence/roomRepository.js';
import { toGameModeInfo } from '../questions/gameModes.js';

export interface RoomServiceOptions {
  repository: RoomRepository;
  questionBank: QuestionBank;
  gameModes: GameModeCatalog;
  random?: RandomSource;
  now?: () => Date;
}

export interface AuthenticatedPlayer {
  room: RoomRecord;
  player: PlayerRecord;
}

const MAX_CODE_ATTEMPTS = 20;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  return code;
}

export function sanitizePlayerName(name: unknown): string {
  if (typeof name !== 'string') throw new GameError('VALIDATION_ERROR', 'Indica o teu nome.');
  // Strip control characters and collapse whitespace.
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) throw new GameError('VALIDATION_ERROR', 'Indica o teu nome.');
  if (cleaned.length > PLAYER_NAME_MAX_LENGTH) {
    throw new GameError('VALIDATION_ERROR', `O nome pode ter no máximo ${PLAYER_NAME_MAX_LENGTH} caracteres.`);
  }
  return cleaned;
}

/** The device id is optional and only improves question variety, so invalid values are ignored. */
export function parseDeviceId(deviceId: unknown): string | null {
  return typeof deviceId === 'string' && DEVICE_ID_PATTERN.test(deviceId) ? deviceId : null;
}

export function parseRoomCode(code: unknown): string {
  const normalized = typeof code === 'string' ? normalizeRoomCode(code) : '';
  if (!ROOM_CODE_PATTERN.test(normalized)) throw new GameError('ROOM_NOT_FOUND', 'Código de sala inválido.');
  return normalized;
}

/**
 * Application use cases. Each mutating method runs in a single transaction and
 * delegates the rules to the pure game engine.
 */
export class RoomService {
  private readonly repository: RoomRepository;
  private readonly bank: QuestionBank;
  private readonly modes: GameModeCatalog;
  private readonly random: RandomSource;
  private readonly now: () => Date;

  constructor(options: RoomServiceOptions) {
    this.repository = options.repository;
    this.bank = options.questionBank;
    this.modes = options.gameModes;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? (() => new Date());
  }

  listGameModes(): GameModesResponse {
    return { defaultMode: this.modes.defaultMode.id, modes: this.modes.modes.map(toGameModeInfo) };
  }

  createRoom(name: unknown, mode?: unknown, deviceId?: unknown): RoomSessionResponse {
    const playerName = sanitizePlayerName(name);
    const gameMode = mode === undefined || mode === null ? this.modes.defaultMode : this.parseMode(mode);
    return this.repository.transaction(() => {
      const code = this.uniqueRoomCode();
      const roomId = randomUUID();
      const now = this.timestamp();
      this.repository.insertRoom({ id: roomId, code, mode: gameMode.id, now });
      return { code, ...this.addPlayer(roomId, ROOM_OWNER_SEAT, playerName, parseDeviceId(deviceId), now) };
    });
  }

  joinRoom(rawCode: unknown, name: unknown, deviceId?: unknown): RoomSessionResponse {
    const code = parseRoomCode(rawCode);
    const playerName = sanitizePlayerName(name);
    return this.repository.transaction(() => {
      const room = this.repository.findRoomByCode(code);
      if (!room) throw new GameError('ROOM_NOT_FOUND', 'Não encontrámos nenhuma sala com esse código.');
      const players = this.repository.listPlayers(room.id);
      if (players.length >= MAX_PLAYERS_PER_ROOM) {
        throw new GameError('ROOM_FULL', 'Esta sala já tem dois participantes.');
      }
      const takenSeats = new Set(players.map((p) => p.seat));
      const seat: Seat = takenSeats.has(0) ? 1 : 0;
      return { code, ...this.addPlayer(room.id, seat, playerName, parseDeviceId(deviceId), this.timestamp()) };
    });
  }

  /** Resolves a player from the secret token issued on create/join. */
  authenticate(rawCode: unknown, token: unknown): AuthenticatedPlayer {
    const code = parseRoomCode(rawCode);
    if (typeof token !== 'string' || token.length < 16) {
      throw new GameError('UNAUTHORIZED', 'Sessão inválida. Volta a entrar na sala.');
    }
    const room = this.repository.findRoomByCode(code);
    if (!room) throw new GameError('ROOM_NOT_FOUND', 'Não encontrámos nenhuma sala com esse código.');
    const player = this.repository.findPlayerByTokenHash(room.id, hashToken(token));
    if (!player) throw new GameError('UNAUTHORIZED', 'Sessão inválida. Volta a entrar na sala.');
    return { room, player };
  }

  /** Only the room owner may change the mode, and only before the game starts. */
  setGameMode(roomId: string, actorSeat: Seat, mode: unknown): void {
    if (actorSeat !== ROOM_OWNER_SEAT) {
      throw new GameError('NOT_ROOM_OWNER', 'Só quem criou a sala pode escolher o modo de jogo.');
    }
    const gameMode = this.parseMode(mode);
    this.repository.transaction(() => {
      const room = this.requireRoom(roomId);
      if (room.progress.status !== 'waiting' || !this.repository.updateMode(roomId, gameMode.id, this.timestamp())) {
        throw new GameError('GAME_ALREADY_STARTED', 'O modo de jogo já não pode ser alterado.');
      }
    });
  }

  startGame(roomId: string): TransitionOutcome {
    return this.repository.transaction(() => {
      const room = this.requireRoom(roomId);
      const transition = engine.startGame(
        room.progress,
        {
          playerCount: this.repository.listPlayers(roomId).length,
          usedQuestionIds: this.repository.usedQuestionIds(roomId),
          questionHistory: this.repository.questionHistory(roomId),
        },
        this.bank,
        this.random,
      );
      this.persistTransition(room, transition.progress);
      return transition.outcome;
    });
  }

  completeTurn(roomId: string, actorSeat: Seat, turnNumber: number): TransitionOutcome {
    if (!Number.isInteger(turnNumber)) throw new GameError('VALIDATION_ERROR', 'Turno inválido.');
    return this.repository.transaction(() => {
      const room = this.requireRoom(roomId);
      const transition = engine.completeTurn(
        room.progress,
        {
          actorSeat,
          turnNumber,
          usedQuestionIds: this.repository.usedQuestionIds(roomId),
          questionHistory: this.repository.questionHistory(roomId),
          mode: this.modes.resolve(room.mode),
        },
        this.bank,
        this.random,
      );
      const now = this.timestamp();
      if (!this.repository.markTurnCompleted(roomId, room.progress.turnNumber, now)) {
        throw new GameError('STALE_TURN', 'Esta pergunta já foi concluída.');
      }
      this.persistTransition(room, transition.progress, now);
      return transition.outcome;
    });
  }

  getState(roomId: string, viewerSeat: Seat, isConnected: (seat: Seat) => boolean): GameStateView {
    const room = this.requireRoom(roomId);
    const { progress } = room;
    const mode = this.modes.resolve(room.mode);
    return {
      code: room.code,
      status: progress.status,
      you: viewerSeat,
      players: this.repository.listPlayers(roomId).map((p) => ({
        seat: p.seat,
        name: p.name,
        connected: isConnected(p.seat),
      })),
      mode: toGameModeInfo(mode),
      modes: this.modes.modes.map(toGameModeInfo),
      levels: this.bank.levels.map(({ level, title, description }) => ({
        level,
        title,
        description,
        questionsPerGame: mode.questionsPerLevel[level] ?? 1,
      })),
      currentLevel: progress.currentLevel,
      completedInLevel: progress.completedInLevel,
      totalCompleted: progress.totalCompleted,
      totalQuestions: mode.totalQuestions,
      currentTurn:
        progress.status === 'playing' && progress.currentQuestion && progress.askerSeat !== null
          ? {
              turnNumber: progress.turnNumber,
              level: progress.currentLevel,
              askerSeat: progress.askerSeat,
              question: progress.currentQuestion,
            }
          : null,
    };
  }

  getHistory(roomId: string): HistoryEntry[] {
    return this.repository.listCompletedTurns(roomId).map((turn) => ({
      turnNumber: turn.turnNumber,
      level: turn.level,
      askerSeat: turn.askerSeat,
      question: { id: turn.questionId, text: turn.questionText },
      completedAt: turn.completedAt!,
    }));
  }

  private parseMode(mode: unknown): GameMode {
    const found = typeof mode === 'string' ? this.modes.find(mode) : undefined;
    if (!found) throw new GameError('VALIDATION_ERROR', 'Modo de jogo desconhecido.');
    return found;
  }

  private persistTransition(room: RoomRecord, next: RoomRecord['progress'], now = this.timestamp()): void {
    if (!this.repository.updateProgress(room.id, room.progress.turnNumber, next, now)) {
      throw new GameError('STALE_TURN', 'O estado do jogo mudou. Tenta novamente.');
    }
    if (next.currentQuestion && next.askerSeat !== null) {
      this.repository.insertTurn(room.id, {
        turnNumber: next.turnNumber,
        level: next.currentLevel,
        askerSeat: next.askerSeat,
        questionId: next.currentQuestion.id,
        questionText: next.currentQuestion.text,
        presentedAt: now,
      });
    }
  }

  private addPlayer(
    roomId: string,
    seat: Seat,
    name: string,
    deviceId: string | null,
    now: string,
  ): Omit<RoomSessionResponse, 'code'> {
    const playerToken = randomBytes(32).toString('base64url');
    this.repository.insertPlayer({
      id: randomUUID(),
      roomId,
      seat,
      name,
      tokenHash: hashToken(playerToken),
      deviceId,
      now,
    });
    return { seat, playerToken };
  }

  private uniqueRoomCode(): string {
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
      const code = generateRoomCode();
      if (!this.repository.codeExists(code)) return code;
    }
    throw new Error('Could not generate a unique room code');
  }

  private requireRoom(roomId: string): RoomRecord {
    const room = this.repository.findRoomById(roomId);
    if (!room) throw new GameError('ROOM_NOT_FOUND', 'Sala não encontrada.');
    return room;
  }

  private timestamp(): string {
    return this.now().toISOString();
  }
}
