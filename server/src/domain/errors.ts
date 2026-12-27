import type { ErrorCode } from '@saulena/shared';

const HTTP_STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  ROOM_NOT_FOUND: 404,
  ROOM_FULL: 409,
  UNAUTHORIZED: 401,
  GAME_NOT_STARTED: 409,
  GAME_ALREADY_STARTED: 409,
  GAME_FINISHED: 409,
  WAITING_FOR_PARTNER: 409,
  NOT_YOUR_TURN: 403,
  NOT_ROOM_OWNER: 403,
  STALE_TURN: 409,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};

/** An expected business-rule violation, safe to show to the user. */
export class GameError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }

  get httpStatus(): number {
    return HTTP_STATUS_BY_CODE[this.code];
  }
}
