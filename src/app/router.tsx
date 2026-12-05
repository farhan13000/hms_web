import { createBrowserRouter } from 'react-router';
import { HomePage } from '@/features/home/pages/HomePage';
import { NotFoundPage } from '@/features/home/pages/NotFoundPage';

// Routes grow per module (W02 adds login and the app shell).
export const routes = [
  { path: '/', element: <HomePage /> },
  { path: '*', element: <NotFoundPage /> },
];

export const router = createBrowserRouter(routes);
