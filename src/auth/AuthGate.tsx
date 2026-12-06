import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { SplashScreen } from '@/components/hms/SplashScreen';
import { bootstrapSession, lockSession } from './session';
import { useAuthStore } from './store';
import { useIdleLock } from './useIdleLock';

/** The root of every route: restores the sign-in on load, clears cached data on sign-out, runs the idle lock. */
export function AuthGate() {
  const status = useAuthStore((s) => s.status);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (status === 'loading') void bootstrapSession();
  }, [status]);

  // Data of the previous user must not stay in memory after sign-out or lock.
  useEffect(() => {
    if (status === 'anonymous' || status === 'locked') queryClient.clear();
  }, [status, queryClient]);

  if (status === 'loading') return <SplashScreen />;
  return (
    <>
      {status === 'authenticated' && <IdleWatcher />}
      <Outlet />
    </>
  );
}

function IdleWatcher() {
  useIdleLock(() => void lockSession());
  return null;
}
