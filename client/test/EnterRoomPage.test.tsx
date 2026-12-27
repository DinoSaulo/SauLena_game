import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSession } from '../src/lib/session';
import { EnterRoomPage } from '../src/pages/EnterRoomPage';

const NAME_LABEL = 'Que nome queres usar no jogo?';

function renderJoin(initialUrl = '/entrar') {
  const router = createMemoryRouter(
    [
      { path: '/entrar', element: <EnterRoomPage mode="join" /> },
      { path: '/sala/:code', element: <p>Sala aberta</p> },
    ],
    { initialEntries: [initialUrl] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function jsonResponse(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => vi.unstubAllGlobals());

describe('EnterRoomPage (join)', () => {
  it('prefills the code from the share link and normalises typing', async () => {
    renderJoin('/entrar?codigo=k7m2qx');
    const codeInput = screen.getByLabelText('Código da sala');
    expect(codeInput).toHaveValue('K7M2QX');
    await userEvent.clear(codeInput);
    await userEvent.type(codeInput, 'ab-c 123');
    expect(codeInput).toHaveValue('ABC123');
  });

  it('joins the room, stores the session and opens the room', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ code: 'K7M2QX', seat: 1, playerToken: 'tok-1234567890abcdef' }, 201));
    vi.stubGlobal('fetch', fetchMock);
    const router = renderJoin('/entrar?codigo=K7M2QX');
    await userEvent.type(screen.getByLabelText(NAME_LABEL), 'Bruno');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByText('Sala aberta')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sala/K7M2QX');
    expect(fetchMock).toHaveBeenCalledWith('/api/rooms/K7M2QX/join', expect.objectContaining({ method: 'POST' }));
    expect(loadSession('K7M2QX')).toMatchObject({ seat: 1, name: 'Bruno' });
  });

  it('shows the server error when the room is full', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: { code: 'ROOM_FULL', message: 'Esta sala já tem dois participantes.' } }, 409)),
    );
    renderJoin('/entrar?codigo=K7M2QX');
    await userEvent.type(screen.getByLabelText(NAME_LABEL), 'Carla');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Esta sala já tem dois participantes.');
  });

  it('keeps the submit disabled until the code is complete', async () => {
    renderJoin();
    await userEvent.type(screen.getByLabelText(NAME_LABEL), 'Bruno');
    await userEvent.type(screen.getByLabelText('Código da sala'), 'K7M');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeDisabled();
  });
});
