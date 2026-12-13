import type { ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { OnboardingProvider, useOnboarding } from './onboarding/OnboardingContext';
import { Landing } from './pages/Landing';
import { Dashboard } from './pages/app/Dashboard';
import { Home as AppHome } from './pages/app/Home';
import { AppLayout } from './pages/app/AppLayout';
import { Care } from './pages/app/Care';
import { Components } from './pages/app/Components';
import { Diagnostics } from './pages/app/Diagnostics';
import { Execution } from './pages/app/Execution';
import { History } from './pages/app/History';
import { InputLag } from './pages/app/InputLag';
import { Extremo } from './pages/app/Extremo';
import { GameMode } from './pages/app/GameMode';
import { Cleanup } from './pages/app/Cleanup';
import { VideoTweaks } from './pages/app/VideoTweaks';
import { CleanInstall } from './pages/app/CleanInstall';
import { Overclock } from './pages/app/Overclock';
import { Monitor } from './pages/app/Monitor';
import { PatchNotes } from './pages/app/PatchNotes';
import { Updates } from './pages/app/Updates';
import { Profile } from './pages/app/Profile';
import { FpsScore } from './pages/app/FpsScore';
import { Report } from './pages/app/Report';
import { Recommendations } from './pages/app/Recommendations';
import { Settings } from './pages/app/Settings';
import { Privileges } from './pages/app/Privileges';
import { Tutorial } from './pages/app/Tutorial';
import { Tutorials } from './pages/app/Tutorials';
import { Onboarding } from './pages/onboarding/Onboarding';
import { Login } from './pages/auth/Login';
import { Recover } from './pages/auth/Recover';
import { Register } from './pages/auth/Register';

function RequireAuth({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  if (state.status === 'loading') return <div className="boot" role="status" aria-label="Carregando…" />;
  if (state.status === 'anon') return <Navigate to="/entrar" replace />;
  return <>{children}</>;
}

/** Primeiro acesso: enquanto a apresentação inicial não foi concluída, as rotas do app levam a ela. */
function RequireOnboarding({ children }: { children: ReactNode }) {
  const { status, done } = useOnboarding();
  if (status === 'loading') return <div className="boot" role="status" aria-label="Carregando…" />;
  if (!done) return <Navigate to="/boas-vindas" replace />;
  return <>{children}</>;
}

/** Quem já está conectado (inclusive por "Manter-me conectado") vai direto ao app; os demais veem a apresentação do Mago. */
function Home() {
  const { state } = useAuth();
  if (state.status === 'loading') return <div className="boot" role="status" aria-label="Carregando…" />;
  if (state.status === 'authed') return <Navigate to="/app" replace />;
  return <Landing />;
}

export function App() {
  // HashRouter: o app é carregado de um arquivo local, sem servidor para resolver rotas.
  return (
    <HashRouter>
      <AuthProvider>
        <OnboardingProvider>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/entrar" element={<Login />} />
          <Route path="/cadastro" element={<Register />} />
          <Route path="/recuperar" element={<Recover />} />
          <Route
            path="/boas-vindas"
            element={
              <RequireAuth>
                <Onboarding />
              </RequireAuth>
            }
          />
          <Route
            path="/app"
            element={
              <RequireAuth>
                <RequireOnboarding>
                  <AppLayout />
                </RequireOnboarding>
              </RequireAuth>
            }
          >
            <Route index element={<AppHome />} />
            <Route path="painel" element={<Dashboard />} />
            <Route path="componentes" element={<Components />} />
            <Route path="diagnostico" element={<Diagnostics />} />
            <Route path="monitoramento" element={<Monitor />} />
            <Route path="patch-notes" element={<PatchNotes />} />
            <Route path="atualizacoes" element={<Updates />} />
            <Route path="objetivo" element={<Profile />} />
            <Route path="recomendacoes" element={<Recommendations />} />
            <Route path="execucao" element={<Execution />} />
            <Route path="input-lag" element={<InputLag />} />
            <Route path="overclock" element={<Overclock />} />
            <Route path="extremo" element={<Extremo />} />
            <Route path="modo-jogo" element={<GameMode />} />
            <Route path="limpeza" element={<Cleanup />} />
            <Route path="video" element={<VideoTweaks />} />
            <Route path="instalacao-limpa" element={<CleanInstall />} />
            <Route path="placar" element={<FpsScore />} />
            <Route path="relatorio" element={<Report />} />
            <Route path="relatorio/:runId" element={<Report />} />
            <Route path="historico" element={<History />} />
            <Route path="tutoriais" element={<Tutorials />} />
            <Route path="tutoriais/:id" element={<Tutorial />} />
            <Route path="cuidados" element={<Care />} />
            <Route path="configuracoes" element={<Settings />} />
            <Route path="privilegios" element={<Privileges />} />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </OnboardingProvider>
      </AuthProvider>
    </HashRouter>
  );
}
