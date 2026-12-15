import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiError, claimLegacyRecords, resolveLegacyFollows } from '../api/client';
import { supabase } from '../supabase.js';
import type { Me } from '../api/types';

type AuthStatus = 'loading' | 'authenticated' | 'anonymous';

interface AuthValue {
  status: AuthStatus;
  me: Me | null;
  error: string | null;
  notice: string | null;
  refreshMe: () => Promise<void>;
  loginGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshMe = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      setMe(null);
      setStatus('anonymous');
      setError(null);
      return;
    }
    try {
      const loaded = await api.getMe();
      setMe(loaded);
      setStatus('authenticated');
      setError(null);
      // 예전 앱(Render·Supabase)에 쌓인 기록이 있으면 첫 로그인에 한 번 옮겨 온다.
      try {
        const claimed = await claimLegacyRecords();
        if (claimed) {
          setNotice(claimed);
          // 이전 기록을 받은 직후 화면 숫자도 바로 맞춘다.
          setMe(await api.getMe());
        }
      } catch {
        /* 이전 기록 가져오기는 실패해도 로그인을 막지 않는다 */
      }
      // 이전 앱에서 팔로우하던 사람이 나중에 들어오면 그때 이어 준다(이미 이어졌으면 그대로).
      try {
        await resolveLegacyFollows();
      } catch {
        /* 팔로우 잇기는 실패해도 화면을 막지 않는다 */
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setMe(null);
        setStatus('anonymous');
        return;
      }
      setError(caught instanceof Error ? caught.message : '내 정보를 불러오지 못했습니다.');
      setMe(null);
      setStatus('anonymous');
    }
  }, []);

  useEffect(() => {
    void refreshMe();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setMe(null);
        setStatus('anonymous');
      }
    });
    return () => data.subscription.unsubscribe();
  }, [refreshMe]);

  const loginGoogle = useCallback(async () => {
    setError(null);
    setStatus('loading');
    const appUrl = new URL(import.meta.env.BASE_URL, window.location.origin).href;
    const { error: signInError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: appUrl },
    });
    if (signInError) {
      setError('구글 로그인을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      setStatus('anonymous');
    }
  }, []);

  const logout = useCallback(async () => {
    setMe(null);
    setStatus('anonymous');
    await api.logout();
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ status, me, error, notice, refreshMe, loginGoogle, logout }),
    [status, me, error, notice, refreshMe, loginGoogle, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return value;
}
