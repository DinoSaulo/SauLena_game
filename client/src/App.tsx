import { createBrowserRouter, RouterProvider } from 'react-router';
import { Shell } from './components/Shell';
import { EnterRoomPage } from './pages/EnterRoomPage';
import { HomePage } from './pages/HomePage';
import { RoomPage } from './pages/RoomPage';

function NotFound() {
  return (
    <Shell>
      <div className="mt-16 text-center">
        <h1 className="font-display text-3xl font-semibold">Página não encontrada</h1>
        <a href="/" className="mt-4 inline-block font-semibold text-coral-deep">
          Voltar ao início
        </a>
      </div>
    </Shell>
  );
}

const router = createBrowserRouter([
  { path: '/', element: <HomePage /> },
  { path: '/criar', element: <EnterRoomPage key="create" mode="create" /> },
  { path: '/entrar', element: <EnterRoomPage key="join" mode="join" /> },
  { path: '/sala/:code', element: <RoomPage /> },
  { path: '*', element: <NotFound /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
