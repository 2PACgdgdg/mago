import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PublicUser } from '@shared/auth';
import { call } from '../lib/api';

type AuthState = { status: 'loading' } | { status: 'anon' } | { status: 'authed'; user: PublicUser };

interface AuthContextValue {
  state: AuthState;
  /** Chamado pelas telas depois de um login/cadastro bem-sucedido no processo principal. */
  signedIn: (user: PublicUser) => void;
  /** Para quando o processo principal já encerrou a sessão (ex.: conta excluída). */
  signedOut: () => void;
  /** Devolve a mensagem quando o app recusou sair (ex.: uma atualização de programas em andamento); null quando saiu. */
  logout: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  useEffect(() => {
    let alive = true;
    void call('auth:session').then((result) => {
      if (!alive) return;
      setState(result.ok && result.data ? { status: 'authed', user: result.data } : { status: 'anon' });
    });
    return () => {
      alive = false;
    };
  }, []);

  const signedIn = useCallback((user: PublicUser) => setState({ status: 'authed', user }), []);
  const signedOut = useCallback(() => setState({ status: 'anon' }), []);
  const logout = useCallback(async () => {
    const result = await call('auth:logout');
    // Recusado (BUSY): a sessão continua aberta no processo principal, então a tela continua logada também.
    if (!result.ok && result.error.code === 'BUSY') return result.error.message;
    setState({ status: 'anon' });
    return null;
  }, []);

  const value = useMemo(() => ({ state, signedIn, signedOut, logout }), [state, signedIn, signedOut, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>.');
  return ctx;
}

/** Usuário logado; só use dentro de rotas protegidas. */
export function useUser(): PublicUser {
  const { state } = useAuth();
  if (state.status !== 'authed') throw new Error('useUser chamado sem sessão.');
  return state.user;
}
