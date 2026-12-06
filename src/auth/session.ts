import { getMe, logout, logoutAll } from '@/api/generated/auth/auth';
import { refreshAccessToken } from '@/api/http';
import { useAuthStore } from './store';

/** After login / unlock: keep the token, load the user with roles and permissions. */
export async function startSession(accessToken: string): Promise<void> {
  useAuthStore.getState().setAccessToken(accessToken);
  const me = await getMe();
  useAuthStore.getState().signIn(accessToken, me);
}

let bootstrapping: Promise<void> | null = null;

/** On app load: a page reload loses the in-memory token, so ask for a new one with the refresh cookie. */
export function bootstrapSession(): Promise<void> {
  bootstrapping ??= (async () => {
    try {
      const token = await refreshAccessToken();
      await startSession(token);
    } catch {
      useAuthStore.getState().signOut();
    } finally {
      bootstrapping = null;
    }
  })();
  return bootstrapping;
}

/** Sign out here (or on every device). The local sign-out happens even if the API cannot be reached. */
export async function endSession(everywhere = false): Promise<void> {
  try {
    await (everywhere ? logoutAll() : logout());
  } catch {
    // the session ends on the server when its 8 hours are up anyway
  } finally {
    useAuthStore.getState().signOut();
  }
}

/** Idle lock: end the sign-in on the server too, so a locked screen holds no live session. */
export async function lockSession(): Promise<void> {
  useAuthStore.getState().lock();
  try {
    await logout();
  } catch {
    // ignore: the refresh token expires on its own
  }
}
