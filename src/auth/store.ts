import { create } from 'zustand';
import type { Me } from '@/api/generated/model';

/**
 * loading: the app is asking the API whether a sign-in still exists (refresh cookie) ·
 * anonymous: show the login page · authenticated: signed in ·
 * locked: the idle lock signed out on the server; the lock screen asks for the password again.
 */
export type AuthStatus = 'loading' | 'anonymous' | 'authenticated' | 'locked';

type AuthState = {
  status: AuthStatus;
  /** JWT, 15 min. Memory only: never localStorage (CLAUDE.md). A page reload gets a new one from the cookie. */
  accessToken: string | null;
  user: Me | null;
  /** Who the lock screen unlocks as. */
  lockedUser: { username: string; name: string } | null;

  setAccessToken: (token: string) => void;
  signIn: (token: string, user: Me) => void;
  setUser: (user: Me) => void;
  /** The API answered 403 PASSWORD_CHANGE_REQUIRED: send the user to the change-password screen. */
  requirePasswordChange: () => void;
  lock: () => void;
  signOut: () => void;
};

export const useAuthStore = create<AuthState>()((set) => ({
  status: 'loading',
  accessToken: null,
  user: null,
  lockedUser: null,

  setAccessToken: (accessToken) => set({ accessToken }),
  signIn: (accessToken, user) => set({ status: 'authenticated', accessToken, user, lockedUser: null }),
  setUser: (user) => set({ user }),
  requirePasswordChange: () => set((s) => (s.user ? { user: { ...s.user, mustChangePassword: true } } : {})),
  lock: () =>
    set((s) => ({
      status: 'locked',
      accessToken: null,
      lockedUser: s.user ? { username: s.user.username, name: s.user.name } : s.lockedUser,
      user: null,
    })),
  signOut: () => set({ status: 'anonymous', accessToken: null, user: null, lockedUser: null }),
}));

/** ADMIN gets every permission from the API, so this is a plain lookup. */
export const hasPermission = (user: Me | null, code: string): boolean => !!user?.permissions.includes(code);
