import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { MotionConfig, motion } from 'motion/react';
import { FEATURES } from '@shared/features';
import { purposeOf } from '@shared/games';
import { call } from '../../lib/api';
import { useAuth, useUser } from '../../auth/AuthContext';
import { Icon, type IconName } from '../../components/Icon';
import { Logo } from '../../components/ui';
import { ExecProvider } from '../../exec/ExecContext';
import { PlayProvider } from '../../play/PlayContext';
import { UpgradeProvider, useUpgrade } from '../../updates/UpgradeContext';
import { ScanProvider } from '../../scan/ScanContext';

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** Funcionalidade do registro que define se o item já funciona ou está planejado. */
  featureId?: string;
  end?: boolean;
  /** Só aparece no perfil Jogos (a aba Input lag). */
  gamingOnly?: boolean;
}

/** A Home fica acima dos grupos, sem título de grupo: é onde a logo leva. */
const HOME_ITEM: NavItem = { to: '/app', label: 'Home', icon: 'home', end: true };

/**
 * Menu: cada função na sua página, agrupada pelo que a pessoa quer fazer. Rótulos curtos (o título da página diz o resto).
 * Analisar = só lê · Otimizar = muda o Windows · Ferramentas = tarefas avulsas · Resultados = o que já mudou · Aprender = guias.
 */
const NAV: ReadonlyArray<{ group: string; items: readonly NavItem[] }> = [
  {
    group: 'Analisar',
    items: [
      { to: '/app/painel', label: 'Painel', icon: 'painel' },
      { to: '/app/componentes', label: 'Componentes', icon: 'componentes', featureId: 'dashboard' },
      { to: '/app/diagnostico', label: 'Diagnóstico', icon: 'diagnostico', featureId: 'scan' },
      { to: '/app/monitoramento', label: 'Monitoramento', icon: 'monitoramento', featureId: 'monitoring' }
    ]
  },
  {
    group: 'Otimizar',
    items: [
      { to: '/app/objetivo', label: 'Perfil e nível', icon: 'perfil', featureId: 'goal-level' },
      { to: '/app/recomendacoes', label: 'Recomendações', icon: 'recomendacoes', featureId: 'engine' },
      { to: '/app/execucao', label: 'Execução', icon: 'execucao', featureId: 'apply' },
      { to: '/app/modo-jogo', label: 'Modo Jogo', icon: 'modo-jogo', featureId: 'game-boost' },
      { to: '/app/input-lag', label: 'Input lag', icon: 'input', featureId: 'input-lag', gamingOnly: true },
      { to: '/app/video', label: 'Ajustes de vídeo', icon: 'tela', featureId: 'video-tweaks' },
      { to: '/app/extremo', label: 'Modo Extremo', icon: 'extremo', featureId: 'extreme-mode' }
    ]
  },
  {
    group: 'Ferramentas',
    items: [
      { to: '/app/limpeza', label: 'Limpeza', icon: 'limpeza', featureId: 'cleanup' },
      { to: '/app/atualizacoes', label: 'Atualizações', icon: 'atualizacoes', featureId: 'system-updates' },
      { to: '/app/instalacao-limpa', label: 'Instalação limpa', icon: 'pendrive', featureId: 'clean-install' }
    ]
  },
  {
    group: 'Resultados',
    items: [
      { to: '/app/relatorio', label: 'Relatório', icon: 'relatorio', featureId: 'report' },
      { to: '/app/placar', label: 'Placar de FPS', icon: 'placar', featureId: 'fps-score' },
      { to: '/app/historico', label: 'Histórico', icon: 'historico', featureId: 'report' }
    ]
  },
  {
    group: 'Aprender',
    items: [
      { to: '/app/tutoriais', label: 'Tutoriais', icon: 'tutoriais', featureId: 'tutorials' },
      { to: '/app/overclock', label: 'Overclock', icon: 'overclock', featureId: 'advanced' },
      { to: '/app/cuidados', label: 'Cuidados', icon: 'cuidados', featureId: 'care' },
      { to: '/app/patch-notes', label: 'Patch notes', icon: 'patchnotes', featureId: 'patch-notes' }
    ]
  }
];

/** Mola curta para o fundo do item ativo deslizar entre os itens do menu (interrompível: um clique novo no meio redireciona). */
const NAV_SPRING = { type: 'spring', stiffness: 520, damping: 42, mass: 0.7 } as const;

/** Conteúdo de um item do menu: o fundo e o ponto aceso só existem no item ativo, e deslizam de um item para o outro. */
function NavItemContent({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <>
      {active ? <motion.span className="nav-active-bg" layoutId="nav-active" transition={NAV_SPRING} aria-hidden="true" /> : null}
      {active ? <motion.span className="nav-eye" layoutId="nav-eye" transition={NAV_SPRING} aria-hidden="true" /> : null}
      <Icon name={item.icon} />
      <span className="nav-label">{item.label}</span>
      {isPlanned(item.featureId) ? <span className="nav-soon">em breve</span> : null}
      <NavBusy to={item.to} />
    </>
  );
}

/** Item do menu que só aparece para quem é administrador neste PC. */
const PRIVILEGES_ITEM: NavItem = { to: '/app/privilegios', label: 'Privilégios', icon: 'chave' };

/** A conta é administradora? Relê a cada troca de página e quando o acesso muda (evento "mago:admin"). */
function useAdmin(pathname: string): boolean {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void call('admin:status').then((result) => {
        if (alive && result.ok) setAdmin(result.data.active);
      });
    load();
    window.addEventListener('mago:admin', load);
    return () => {
      alive = false;
      window.removeEventListener('mago:admin', load);
    };
  }, [pathname]);
  return admin;
}

/** O perfil escolhido é o de Jogos? Relê a cada troca de página e quando a pessoa grava o perfil (evento "mago:prefs"). */
function useGamingProfile(pathname: string): boolean {
  const [gaming, setGaming] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      void call('prefs:get').then((result) => {
        if (alive && result.ok) setGaming(purposeOf(result.data.goal) === 'gaming');
      });
    load();
    window.addEventListener('mago:prefs', load);
    return () => {
      alive = false;
      window.removeEventListener('mago:prefs', load);
    };
  }, [pathname]);
  return gaming;
}

function isPlanned(featureId?: string): boolean {
  return featureId !== undefined && FEATURES.find((f) => f.id === featureId)?.status === 'planned';
}

/** Aviso discreto no menu enquanto o winget atualiza programas, em qualquer página. */
function NavBusy({ to }: { to: string }) {
  const { running } = useUpgrade();
  if (!running || to !== '/app/atualizacoes') return null;
  return (
    <span className="nav-busy" role="status" data-testid="nav-upgrading">
      atualizando
    </span>
  );
}

/**
 * A pessoa logada e o botão "Sair". Durante uma atualização de programas o app recusa sair e explica; esse aviso é do momento e some
 * sozinho quando a atualização termina (senão ficaria no menu, falso, até a próxima tentativa de sair).
 */
function SidebarUser() {
  const user = useUser();
  const { logout } = useAuth();
  const { running } = useUpgrade();
  const [logoutError, setLogoutError] = useState<string | null>(null);
  useEffect(() => {
    if (!running) setLogoutError(null);
  }, [running]);
  return (
    <>
      <div className="sidebar-user">
        <div className="avatar" aria-hidden="true">
          {user.displayName.slice(0, 1).toUpperCase()}
        </div>
        <div className="who">
          <strong>{user.displayName}</strong>
          <span title={user.email}>{user.email}</span>
        </div>
        <NavLink to="/app/configuracoes" className="icon-btn" title="Configurações e privacidade" aria-label="Configurações e privacidade" data-testid="nav-settings">
          <Icon name="engrenagem" className="icon-btn-svg" />
        </NavLink>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void logout().then(setLogoutError)} data-testid="logout">
          Sair
        </button>
      </div>
      {logoutError ? (
        <p className="sidebar-alert" role="alert" data-testid="logout-error">
          {logoutError}
        </p>
      ) : null}
    </>
  );
}

export function AppLayout() {
  const { pathname } = useLocation();
  const gaming = useGamingProfile(pathname);
  const admin = useAdmin(pathname);
  const main = useRef<HTMLElement>(null);

  // O contêiner de rolagem é o mesmo para todas as páginas: ao trocar de página, volta ao topo.
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <MotionConfig reducedMotion="user">
    <ScanProvider>
      <ExecProvider>
      <UpgradeProvider>
      <PlayProvider>
      <div className="app-shell">
        <button type="button" className="skip-link" onClick={() => main.current?.focus()}>
          Pular para o conteúdo
        </button>
        <aside className="sidebar">
          <div className="sidebar-brand">
            <Link to="/app" className="sidebar-brand-link" title="Ir para a Home" aria-label="Mago: ir para a Home" data-testid="logo-home">
              <Logo size={15} />
            </Link>
          </div>
          <nav aria-label="Principal">
            <div className="nav-group nav-group-top">
              <NavLink to={HOME_ITEM.to} end={HOME_ITEM.end} className="nav-link" data-testid="nav-home">
                {({ isActive }) => <NavItemContent item={HOME_ITEM} active={isActive} />}
              </NavLink>
              {admin ? (
                <NavLink to={PRIVILEGES_ITEM.to} className="nav-link" data-testid="nav-privileges">
                  {({ isActive }) => <NavItemContent item={PRIVILEGES_ITEM} active={isActive} />}
                </NavLink>
              ) : null}
            </div>
            {NAV.map((section) => (
              <div className="nav-group" key={section.group}>
                <div className="nav-title">{section.group}</div>
                {section.items.filter((item) => !item.gamingOnly || gaming).map((item) => (
                  <NavLink key={item.to} to={item.to} end={item.end} className="nav-link">
                    {({ isActive }) => <NavItemContent item={item} active={isActive} />}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <SidebarUser />
        </aside>
        <main className="app-main" id="conteudo" tabIndex={-1} ref={main}>
          {/* Troca de página: a nova entra com um leve deslocamento (só a entrada; a saída é imediata, para a navegação continuar rápida). */}
          <motion.div
            key={pathname}
            className="route-frame"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            <Outlet />
          </motion.div>
        </main>
      </div>
      </PlayProvider>
      </UpgradeProvider>
      </ExecProvider>
    </ScanProvider>
    </MotionConfig>
  );
}
