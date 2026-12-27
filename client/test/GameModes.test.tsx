import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WaitingRoom } from '../src/components/WaitingRoom';
import { EnterRoomPage } from '../src/pages/EnterRoomPage';
import { MODES, makeState } from './fixtures';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => vi.unstubAllGlobals());

const waiting = (you: 0 | 1) => makeState({ status: 'waiting', currentTurn: null, you });

describe('game mode in the waiting room', () => {
  it('lets the room owner pick a mode', async () => {
    const onSetMode = vi.fn();
    render(<WaitingRoom state={waiting(0)} pending={false} canAct actionError={null} onStart={vi.fn()} onSetMode={onSetMode} />);
    expect(screen.getByRole('radio', { name: /Equilibrado/ })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: /Rápido/ }));
    expect(onSetMode).toHaveBeenCalledWith('rapido');
  });

  it('shows the partner the chosen mode without letting them change it', () => {
    render(<WaitingRoom state={waiting(1)} pending={false} canAct actionError={null} onStart={vi.fn()} onSetMode={vi.fn()} />);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByText('Equilibrado')).toBeInTheDocument();
    expect(screen.getByText('28 perguntas')).toBeInTheDocument();
    expect(screen.getByText('Escolhido por Ana.')).toBeInTheDocument();
  });
});

describe('game mode when creating a room', () => {
  it('loads the modes, preselects the default and sends the chosen one', async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        url === '/api/game-modes'
          ? jsonResponse({ defaultMode: 'equilibrado', modes: MODES })
          : jsonResponse({ code: 'K7M2QX', seat: 0, playerToken: 'tok-1234567890abcdef' }, 201),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const router = createMemoryRouter(
      [
        { path: '/criar', element: <EnterRoomPage mode="create" /> },
        { path: '/sala/:code', element: <p>Sala aberta</p> },
      ],
      { initialEntries: ['/criar'] },
    );
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('radio', { name: /Equilibrado/ })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: /Longo/ }));
    await userEvent.type(screen.getByLabelText('Que nome queres usar no jogo?'), 'Ana');
    await userEvent.click(screen.getByRole('button', { name: 'Criar sala' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/sala/K7M2QX'));
    const createCall = fetchMock.mock.calls.find(([url]) => url === '/api/rooms') as unknown as [string, RequestInit];
    expect(JSON.parse(String(createCall[1].body))).toEqual({ name: 'Ana', mode: 'longo', deviceId: expect.any(String) });
  });
});
