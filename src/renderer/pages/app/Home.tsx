import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FEATURES, HOME_GROUPS, type Feature } from '@shared/features';
import { GAME_BY_ID, PURPOSES, purposeOf } from '@shared/games';
import { CHANGE_STATUS_LABEL, RUN_STATUS_LABEL, type RunSummary } from '@shared/optimization';
import { LEVELS } from '@shared/recommendations';
import { SETTINGS_PAGES, type SettingsPageId } from '@shared/settings-pages';
import { useUser } from '../../auth/AuthContext';
import { Icon, type IconName } from '../../components/Icon';
import { PlayButton } from '../../components/PlayButton';
import { Alert, Pill } from '../../components/ui';
import { usePlan, usePrefs } from '../../engine/hooks';
import { useExec } from '../../exec/ExecContext';
import { call } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { usePlay } from '../../play/PlayContext';
import { formatAgo, formatFact } from '../../scan/format';
import { useScan } from '../../scan/ScanContext';
import { useUpgrade } from '../../updates/UpgradeContext';

/** Os ajustes que o Mago não faz por conta própria mas leva direto até a página certa do Windows. */
const GUIDED: ReadonlyArray<SettingsPageId> = ['game-mode', 'startup-apps', 'storage', 'graphics'];

function FeatureCard({ feature }: { feature: Feature }) {
  const home = feature.home;
  if (!home) return null;
  return (
    <article className="home-feature" data-testid="home-feature" data-feature={feature.id}>
      <h3>{feature.title}</h3>
      <p>{home.tagline}</p>
      <Link className="btn btn-secondary btn-sm" to={home.route}>
        {home.cta}
      </Link>
    </article>
  );
}

function Tile({ icon, title, text, children, testId }: { icon: IconName; title: string; text: string; children: React.ReactNode; testId: string }) {
  return (
    <article className="home-tile" data-testid={testId}>
      <span className="home-tile-icon" aria-hidden="true">
        <Icon name={icon} className="home-icon" />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      <div className="home-tile-actions">{children}</div>
    </article>
  );
}

function LastRun({ runs }: { runs: RunSummary[] | null }) {
  if (runs === null) return null;
  const last = runs.find((r) => !r.dryRun) ?? runs[0];
  if (!last) {
    return (
      <section className="home-last" data-testid="home-last-run">
        <h3>Última otimização</h3>
        <p className="muted">Você ainda não executou nada. O ▶ de &ldquo;Otimizar&rdquo; mostra o que vai mudar antes de alterar qualquer coisa.</p>
      </section>
    );
  }
  const counts = Object.entries(last.counts)
    .map(([status, n]) => `${n} ${CHANGE_STATUS_LABEL[status as keyof typeof CHANGE_STATUS_LABEL].toLowerCase()}`)
    .join(' · ');
  return (
    <section className="home-last" data-testid="home-last-run">
      <h3>Última otimização</h3>
      <p>
        <Pill tone={last.status === 'completed' ? 'ok' : last.status === 'running' ? 'accent' : 'warn'}>{RUN_STATUS_LABEL[last.status]}</Pill>{' '}
        {last.dryRun ? <Pill tone="accent">Simulação</Pill> : null}{' '}
        <span className="muted">{formatDateTime(last.startedAt)}</span>
      </p>
      <p>{last.titles.join(' · ')}</p>
      {counts ? <p className="muted">{counts}</p> : null}
      <div className="row">
        <Link className="btn btn-secondary btn-sm" to={`/app/relatorio/${last.id}`}>
          Abrir o relatório
        </Link>
        <Link className="btn btn-ghost btn-sm" to="/app/historico">
          Todo o histórico
        </Link>
      </div>
    </section>
  );
}

export function Home() {
  const user = useUser();
  const navigate = useNavigate();
  const play = usePlay();
  const exec = useExec();
  const upgrade = useUpgrade();
  const { scan, loaded, running: scanning, progress, start: startScan } = useScan();
  const { plan, error: planError, loading: planLoading } = usePlan();
  const { prefs } = usePrefs();
  const [runs, setRuns] = useState<RunSummary[] | null>(null);

  // O histórico recarrega quando uma execução termina (a janela do ▶ também usa o mesmo contexto).
  useEffect(() => {
    let alive = true;
    void call('history:list').then((r) => {
      if (alive && r.ok) setRuns(r.data);
    });
    return () => {
      alive = false;
    };
  }, [exec.finishedCount]);

  const automatic = useMemo(() => plan?.recommendations.filter((r) => r.category === 'automatic' && r.action !== null) ?? [], [plan]);
  const purpose = purposeOf(plan?.goal ?? prefs.goal);
  const purposeTitle = PURPOSES.find((p) => p.id === purpose)?.title ?? '';
  const game = purpose === 'gaming' && (plan?.profile.game?.id ?? prefs.game) ? GAME_BY_ID[(plan?.profile.game?.id ?? prefs.game)!] : null;
  const levelTitle = LEVELS.find((l) => l.id === (plan?.level ?? prefs.level))?.title ?? '';

  const analyze = () => {
    navigate('/app/diagnostico');
    void startScan();
  };
  const optimize = () => play.open({ ids: 'all', title: 'Otimizar agora' });
  const openSettings = (page: SettingsPageId) => void call('app:open-settings', { page });
  const upgradeAll = () => navigate('/app/atualizacoes', { state: { autoUpgrade: true } });

  const ago = scan ? formatAgo(scan.finishedAt) : '';
  const lead =
    !loaded || planLoading
      ? 'Carregando…'
      : scanning
        ? 'Lendo o computador. A análise só lê; nada é alterado.'
        : scan === null
          ? 'Este PC ainda não foi analisado. A análise só lê; nada é alterado.'
          : planError
            ? planError.code === 'STALE_SCAN'
              ? 'A última análise é de uma versão anterior do Mago e precisa ser refeita.'
              : planError.message
            : automatic.length > 0
              ? `Análise feita ${ago}. ${automatic.length === 1 ? 'Uma alteração automática pode rodar agora' : `${automatic.length} alterações automáticas podem rodar agora`}.`
              : `Análise feita ${ago}. Nenhuma alteração automática é recomendada para este perfil e nível.`;

  const canOptimize = scan !== null && plan !== null && automatic.length > 0 && !exec.running && !scanning;
  const optimizeReason = !loaded || planLoading
    ? 'Carregando…'
    : scan === null
      ? 'Analise o computador primeiro: as alterações dependem do que o Mago lê dele.'
      : planError
        ? planError.code === 'STALE_SCAN'
          ? 'A análise é de uma versão anterior. Analise de novo.'
          : planError.message
        : automatic.length === 0
          ? 'Nenhuma alteração automática recomendada para este perfil e nível.'
          : exec.running
            ? 'Há uma otimização em andamento.'
            : null;

  return (
    <div className="page home-page" data-testid="home-page">
      <section className="home-hero" data-testid="home-hero">
        <div className="home-hero-copy">
          <h1>Olá, {user.displayName}.</h1>
          <p className="home-lead">{lead}</p>

          <div className="home-cta" data-testid="home-cta">
            {!loaded || planLoading ? (
              <PlayButton size="lg" label="Carregando…" disabled />
            ) : scanning ? (
              <div className="home-scanning" role="status">
                <div className="progress" role="progressbar" aria-label="Andamento da análise" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
                  <span style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
                <p className="muted">Analisando… {Math.round(progress * 100)}%</p>
              </div>
            ) : scan === null ? (
              <PlayButton size="lg" label="Analisar meu PC" onClick={analyze} data-testid="home-play-scan" />
            ) : planError ? (
              <PlayButton size="lg" label="Analisar de novo" onClick={analyze} data-testid="home-play-scan" />
            ) : automatic.length > 0 ? (
              <PlayButton size="lg" label={`Otimizar agora (${automatic.length})`} onClick={optimize} disabled={!canOptimize} data-testid="home-play-optimize" />
            ) : (
              <>
                <Pill tone="ok">Nada a aplicar automaticamente</Pill>
                <Link className="btn btn-secondary" to="/app/recomendacoes">
                  Ver as recomendações
                </Link>
              </>
            )}
          </div>

          {automatic.length > 0 && !scanning ? (
            <ul className="home-autolist" data-testid="home-autolist">
              {automatic.slice(0, 5).map((r) => (
                <li key={r.id}>
                  <PlayButton iconOnly size="sm" label={`Executar: ${r.title}`} disabled={exec.running} onClick={() => play.open({ ids: [r.id] })} data-testid="home-play-one" data-rule={r.ruleId} />
                  <span>{r.title}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <ul className="home-chips" aria-label="Seu perfil">
            <li>
              <span>Análise</span>
              <strong>{scan ? ago : 'ainda não feita'}</strong>
            </li>
            <li>
              <span>Perfil</span>
              <strong>{game ? `Jogos: ${game.name}` : purposeTitle}</strong>
            </li>
            <li>
              <span>Nível</span>
              <strong>{levelTitle}</strong>
            </li>
            <li>
              <Link to="/app/objetivo">Mudar perfil e nível</Link>
            </li>
          </ul>
        </div>

        {scan ? (
          <div className="home-pc-wrap">
            <dl className="home-pc" aria-label="Seu computador" data-testid="home-pc">
              <div>
                <dt>Processador</dt>
                <dd>{formatFact(scan.cpu.name)}</dd>
              </div>
              {scan.gpus.map((g) => (
                <div key={g.id}>
                  <dt>{g.kind.value === 'integrada' ? 'Vídeo integrado' : 'Placa de vídeo'}</dt>
                  <dd>{formatFact(g.name)}</dd>
                </div>
              ))}
              <div>
                <dt>Memória</dt>
                <dd>
                  {formatFact(scan.memory.totalGB, 'GB')} {formatFact(scan.memory.type)}
                </dd>
              </div>
              <div>
                <dt>Windows</dt>
                <dd>
                  {formatFact(scan.os.name)} {formatFact(scan.os.displayVersion)}
                </dd>
              </div>
            </dl>
            <Link className="home-pc-more" to="/app/painel">
              Ver o painel completo
            </Link>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="home-quick" className="stack">
        <div>
          <h2 id="home-quick" className="cat-title">
            Ações rápidas
          </h2>
        </div>
        <div className="home-tiles">
          <Tile icon="diagnostico" title="Analisar o PC" text="Lê o hardware, o Windows e os drivers. Não altera nada." testId="home-tile-scan">
            <PlayButton size="sm" label={scan ? 'Analisar de novo' : 'Analisar'} onClick={analyze} disabled={scanning || !loaded} data-testid="home-tile-scan-play" />
          </Tile>
          <Tile
            icon="execucao"
            title="Otimizar"
            text={optimizeReason ?? `${automatic.length === 1 ? '1 alteração automática' : `${automatic.length} alterações automáticas`}, cada uma conferida depois e, quando possível, reversível.`}
            testId="home-tile-optimize"
          >
            <PlayButton size="sm" label="Otimizar" onClick={optimize} disabled={!canOptimize} data-testid="home-tile-optimize-play" />
            <Link className="btn btn-ghost btn-sm" to="/app/execucao">
              Ver uma a uma
            </Link>
          </Tile>
          <Tile icon="atualizacoes" title="Atualizar programas" text="Lista o que o winget atualizaria e só roda depois da sua confirmação, tudo de uma vez ou um programa por vez." testId="home-tile-upgrade">
            <PlayButton size="sm" label={upgrade.running ? 'Atualizando…' : 'Atualizar tudo'} onClick={upgradeAll} disabled={upgrade.running} data-testid="home-tile-upgrade-play" />
          </Tile>
          <Tile icon="config" title="Ajustes guiados do Windows" text="O que o Mago não altera sozinho, ele abre na página certa das Configurações para você ligar ou desligar." testId="home-tile-guided">
            {GUIDED.map((page) => (
              <PlayButton key={page} size="sm" className="btn-play-wrap" label={SETTINGS_PAGES[page].label} title={`Abre ${SETTINGS_PAGES[page].where}`} onClick={() => openSettings(page)} data-testid={`home-open-${page}`} />
            ))}
          </Tile>
        </div>
      </section>

      <div className="home-columns">
        <LastRun runs={runs} />
        <section className="home-promise" data-testid="home-promises">
          <h3>Como o Mago trabalha</h3>
          <ol className="home-steps">
            <li>A análise só lê o computador, e cada dado vem com um selo que diz quanto dá para confiar nele.</li>
            <li>Cada recomendação diz o que muda, por quê, o risco, se reinicia, como desfazer e qual página oficial a sustenta.</li>
            <li>Nada muda sem o seu ▶. Antes de executar, o Mago lê o Windows de novo e só faz o que ainda tem sentido.</li>
            <li>Depois de cada alteração, uma nova leitura confere o resultado. Se não bater, o Mago desfaz sozinho.</li>
          </ol>
          <Alert variant="info">O Mago não promete ganho de FPS: ele só afirma o que mediu e conferiu.</Alert>
        </section>
      </div>

      {HOME_GROUPS.map((group) => {
        const features = FEATURES.filter((f) => f.status === 'available' && f.home?.group === group.id);
        if (features.length === 0) return null;
        return (
          <section key={group.id} aria-labelledby={`home-group-${group.id}`} className="stack" data-testid="home-group" data-group={group.id}>
            <div>
              <h2 id={`home-group-${group.id}`} className="cat-title">
                {group.title}
              </h2>
              <p className="cat-intro">{group.subtitle}</p>
            </div>
            <div className="home-features">
              {features.map((f) => (
                <FeatureCard key={f.id} feature={f} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
