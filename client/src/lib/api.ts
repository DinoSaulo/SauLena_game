import type {
  ApiError,
  CreateRoomRequest,
  ErrorResponse,
  GameModesResponse,
  HistoryResponse,
  JoinRoomRequest,
  RoomSessionResponse,
} from '@saulena/shared';

export class ApiRequestError extends Error {
  readonly code: ApiError['code'];

  constructor(error: ApiError) {
    super(error.message);
    this.name = 'ApiRequestError';
    this.code = error.code;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...init.headers },
    });
  } catch {
    throw new ApiRequestError({ code: 'INTERNAL_ERROR', message: 'Sem ligação ao servidor. Verifica a internet.' });
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (body as ErrorResponse | null)?.error;
    throw new ApiRequestError(error ?? { code: 'INTERNAL_ERROR', message: 'Algo correu mal. Tenta novamente.' });
  }
  return body as T;
}

export const api = {
  gameModes: () => request<GameModesResponse>('/game-modes'),

  createRoom: (payload: CreateRoomRequest) =>
    request<RoomSessionResponse>('/rooms', { method: 'POST', body: JSON.stringify(payload) }),

  joinRoom: (code: string, payload: JoinRoomRequest) =>
    request<RoomSessionResponse>(`/rooms/${encodeURIComponent(code)}/join`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  history: (code: string, token: string) =>
    request<HistoryResponse>(`/rooms/${encodeURIComponent(code)}/history`, {
      headers: { authorization: `Bearer ${token}` },
    }),
};
