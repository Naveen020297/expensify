import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { apiClient } from '@src/services/apiClient';

interface User {
  id: string;
  email: string;
  username: string;
  name: string;
}

interface AuthState {
  user: User | null;
  token: string | null;
  hasHydrated: boolean;
  isAuthenticated: boolean;
  loading: boolean;
  error: string | null;
  setAuth: (payload: { user: User; token: string }) => Promise<void>;
  logout: () => Promise<void>;
  hydrate: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
}

const STORAGE_KEY = 'expensify_auth';

const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  hasHydrated: false,
  isAuthenticated: false,
  loading: false,
  error: null,

  setAuth: async ({ user, token }) => {
    set({ user, token, isAuthenticated: true });
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ user, token }));
  },

  logout: async () => {
    await AsyncStorage.removeItem(STORAGE_KEY);
    set({ user: null, token: null, isAuthenticated: false });
  },

  hydrate: async () => {
    try {
      const stored = await AsyncStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as { user: User; token: string };
        set({
          user: parsed.user,
          token: parsed.token,
          isAuthenticated: true,
          hasHydrated: true
        });
      } else {
        set({ hasHydrated: true });
      }
    } catch {
      set({ hasHydrated: true });
    }
  },

  // ST-003-01: wire login to backend /auth/login, issue short-lived JWT session,
  // store accessToken (never the password), and surface a generic invalid-credentials
  // error without hinting at account existence.
  login: async (identifier: string, password: string) => {
    set({ loading: true, error: null });
    try {
      const response = await apiClient.post('/auth/login', { identifier, password });
      const data = response.data || {};
      const user = data.user;
      const token = data.accessToken || data.token;

      await get().setAuth({ user, token });
      set({ loading: false, error: null });
    } catch (err: any) {
      const status = err?.response?.status;
      const problemType = err?.response?.data?.type;
      let message = INVALID_CREDENTIALS_MESSAGE;

      if (status === 401 || problemType === '/problems/invalid-credentials') {
        // Never expose whether the account exists or which field was wrong.
        message = INVALID_CREDENTIALS_MESSAGE;
      } else {
        message = err?.response?.data?.message || err?.message || 'Login failed';
      }

      set({ loading: false, error: message, isAuthenticated: false, user: null, token: null });
      throw new Error(message);
    }
  }
}));

export function isSessionExpired(issuedAtMs: number, ttlMs: number): boolean {
  return Date.now() - issuedAtMs > ttlMs;
}

function buildStorageKey(suffix: string): string {
  return `${STORAGE_KEY}_${suffix}`;
}
