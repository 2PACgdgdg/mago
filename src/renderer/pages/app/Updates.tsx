import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { CheckId, CheckResult, DriverRow, GpuDriverGuide, UpdatePolicies, UpdatesOverview } from '@shared/updates';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { ExternalLink } from '../../engine/ExternalLink';
import { call } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { ToolsConsent } from '../../network/NetworkConsent';
import { useNetwork } from '../../network/useNetwork';
import { PlayButton } from '../../components/PlayButton';
import { UpgradePanel } from '../../updates/UpgradePanel';
import { useUpgrade } from '../../updates/UpgradeContext';

const DAY = 86_400_000;
const dateOnly = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' });

const SERVICE_STATUS: Record<string, string> = { Running: 'em execução', Stopped: 'parado', Paused: 'pausado', StartPending: 'iniciando', StopPending: 'parando' };
const START_TYPE: Record<string, string> = { Automatic: 'automático', Manual: 'manual', Disabled: 'desativado', Boot: 'na inicialização', System: 'do sistema' };
const AU_OPTIONS: Record<number, string> = {
  1: 'manter o computador atualizado está desativado',
  2: 'avisar antes de baixar e instalar',
  3: 'baixar sozinho e avisar para instalar',
  4: 'baixar sozinho e agendar a instalação',
  5: 'o administrador local escolhe'
};

function ageText(ms: number | null, now: number): string {
  if (ms === null) return '';
  const days = Math.max(0, Math.floor((now - ms) / DAY));
  return days === 0 ? 'hoje' : days === 1 ? 'há 1 dia' : days < 60 ? `há ${days} dias` : `há ${Math.round(days / 30)} meses`;
}

/** As políticas que o Windows tem neste PC, em português, só as que estão configuradas. */
function policyLines(p: UpdatePolicies): string[] {
  const out: string[] = [];
  if (p.excludeDrivers === 1) out.push('"Do not include drivers with Windows Updates" ATIVADA: o Windows não inclui drivers junto das atualizações de qualidade (eles não são instalados sozinhos por esse caminho; a busca abaixo ainda pode listá-los).');
  if (p.noAutoUpdate === 1) out.push('"NoAutoUpdate" = 1: as atualizações automáticas estão desativadas por política.');
  if (p.auOptions !== null) out.push(`"AUOptions" = ${p.auOptions}: ${AU_OPTIONS[p.auOptions] ?? 'opção de atualização automática definida por política'}.`);
  if (p.useWuServer === 1 || p.wsusConfigured) out.push('Este PC está configurado para receber atualizações de um servidor da organização (WSUS).');
  return out;
}

function CopyCommand({ command, id }: { command: string; id: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <span className="upd-command">
      <code data-testid="winget-command" data-for={id}>
        {command}
      </code>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copy()}>
        {copied ? 'Copiado' : 'Copiar o comando'}
      </button>
    </span>
  );
}

function CheckStatusLine({ result, running }: { result: CheckResult; running: boolean }) {
  if (running || result.status === 'running') return <p className="muted" role="status">Verificando… (a busca do Windows Update pode levar alguns minutos)</p>;
  if (result.at === null) return null;
  return (
    <p className="muted" data-testid="check-when">
      Verificado em {formatDateTime(result.at)}
      {result.durationMs !== null ? ` · levou ${Math.max(1, Math.round(result.durationMs / 1000))} s` : ''}. Os resultados ficam só na memória.
    </p>
  );
}

function CheckBox({ result, running, enabled, onRun, onCancel, label, testId, now }: { result: CheckResult; running: boolean; enabled: boolean; onRun: () => void; onCancel: () => void; label: string; testId: string; now: number }) {
  const wait = result.refreshableAt !== null && result.refreshableAt > now ? Math.ceil((result.refreshableAt - now) / 1000) : 0;
  return (
    <div className="upd-actions">
      {running ? (
        <button type="button" className="btn btn-secondary" onClick={onCancel} data-testid={`${testId}-cancel`}>
          Cancelar a verificação
        </button>
      ) : (
        <button type="button" className="btn btn-primary" disabled={!enabled || wait > 0} onClick={onRun} data-testid={testId}>
          {wait > 0 ? `Verificar de novo em ${wait} s` : label}
        </button>
      )}
      {!enabled ? <span className="muted">Ligue a permissão das ferramentas da Microsoft acima para verificar.</span> : null}
    </div>
  );
}

function WindowsSection({ overview, running, now, onRun, onCancel }: { overview: UpdatesOverview; running: boolean; now: number; onRun: () => void; onCancel: () => void }) {
  const local = overview.local;
  const check = overview.checks['windows-update'];
  const latest = local?.installedUpdates[0] ?? null;
  const lines = local ? policyLines(local.policies) : [];
  const drivers = check.windowsUpdate.filter((u) => u.kind === 'driver');
  const software = check.windowsUpdate.filter((u) => u.kind === 'software');
  return (
    <section className="card upd-card" data-testid="updates-windows" data-status={check.status}>
      <header>
        <h2>Windows</h2>
        {local?.displayVersion ? <Pill tone="muted">Windows {local.displayVersion}</Pill> : null}
      </header>

      {overview.localError && !local ? <Alert variant="warn">Não foi possível ler o estado do Windows Update: {overview.localError}</Alert> : null}
      {local ? (
        <dl className="kv" data-testid="windows-facts">
          <dt>Versão instalada</dt>
          <dd>
            {local.displayVersion ?? '—'} (compilação {local.build ?? '—'}
            {local.ubr !== null ? `.${local.ubr}` : ''})
          </dd>
          <dt>Última atualização registrada</dt>
          <dd data-testid="windows-last-update">
            {latest ? (
              <>
                {latest.hotfixId} · {latest.description || 'atualização'} · {latest.installedAt !== null ? `${dateOnly.format(new Date(latest.installedAt))} (${ageText(latest.installedAt, now)})` : 'data não informada'}
                <span className="muted"> · do histórico local do Windows (QFE), que pode não listar todos os tipos de atualização</span>
              </>
            ) : (
              'O Windows não listou nenhuma.'
            )}
          </dd>
          <dt>Serviços do Windows Update</dt>
          <dd data-testid="windows-services">
            {local.services.length === 0
              ? '—'
              : local.services.map((s) => `${s.name}: ${SERVICE_STATUS[s.status] ?? s.status}, início ${START_TYPE[s.startType] ?? s.startType}`).join(' · ')}
            <span className="muted"> · início “manual” significa que o Windows só o liga quando algo pede (como a busca abaixo)</span>
          </dd>
          <dt>Políticas do Windows Update</dt>
          <dd data-testid="windows-policies">
            {lines.length === 0 ? (
              'Nenhuma das políticas documentadas está configurada neste PC.'
            ) : (
              <ul className="upd-policies">
                {lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
          </dd>
        </dl>
      ) : null}

      <div className="upd-actions">
        <PlayButton label="Abrir o Windows Update" onClick={() => void call('updates:open-windows-update')} data-testid="open-windows-update" />
        <span className="muted">Abre Configurações &gt; Windows Update, onde a atualização é instalada.</span>
      </div>

      <h3>Procurar atualizações e drivers pendentes</h3>
      <CheckBox result={check} running={running} enabled={overview.toolsEnabled} onRun={onRun} onCancel={onCancel} label="Procurar atualizações do Windows" testId="check-windows-update" now={now} />
      <CheckStatusLine result={check} running={running} />

      {check.status === 'unavailable' ? (
        <Alert variant="warn" role="alert">
          <span data-testid="check-error">{check.error}</span>
        </Alert>
      ) : null}
      {check.status === 'none' ? <Alert variant="ok"><span data-testid="check-none">O Windows não listou nenhuma atualização nem driver pendente.</span></Alert> : null}

      {software.length > 0 ? (
        <div data-testid="wu-software">
          <h4>Atualizações do Windows pendentes ({software.length})</h4>
          <ul className="upd-list">
            {software.map((u, i) => (
              <li key={`${u.title}-${i}`}>
                <strong>{u.title}</strong>
                <span className="muted">
                  {u.kb.length > 0 ? `KB${u.kb.join(', KB')} · ` : ''}
                  {u.categories.join(', ')}
                  {u.sizeMB !== null ? ` · até ${u.sizeMB} MB` : ''}
                  {u.rebootRequired ? ' · exige reiniciar' : ''}
                  {u.downloaded ? ' · já baixada' : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {drivers.length > 0 ? (
        <div data-testid="wu-drivers">
          <h4>Drivers que o Windows Update oferece ({drivers.length})</h4>
          <ul className="upd-list">
            {drivers.map((u, i) => (
              <li key={`${u.title}-${i}`}>
                <strong>{u.title}</strong>
                <span className="muted">
                  {[u.driver?.manufacturer, u.driver?.class, u.driver?.versionDate ? dateOnly.format(new Date(u.driver.versionDate)) : null].filter(Boolean).join(' · ')}
                  {u.sizeMB !== null ? ` · até ${u.sizeMB} MB` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {check.notes.length > 0 ? (
        <ul className="upd-notes" data-testid="check-notes">
          {check.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function GpuSection({ gpus, scanAt, now }: { gpus: GpuDriverGuide[]; scanAt: number | null; now: number }) {
  return (
    <section className="card upd-card" data-testid="updates-gpus">
      <header>
        <h2>Drivers de vídeo</h2>
        {scanAt !== null ? <Pill tone="muted">dados da análise de {formatDateTime(scanAt)}</Pill> : null}
      </header>
      {scanAt === null ? (
        <p className="muted">Ainda não há uma análise deste computador. Faça uma na página <Link to="/app/diagnostico">Diagnóstico</Link> para ver a versão e a data do driver instalado.</p>
      ) : gpus.length === 0 ? (
        <p className="muted">A análise não listou nenhuma placa de vídeo.</p>
      ) : (
        gpus.map((g) => (
          <article className="upd-gpu" key={g.id} data-testid="updates-gpu" data-gpu-id={g.id}>
            <h3>{g.name}</h3>
            <dl className="kv">
              <dt>Driver instalado</dt>
              <dd data-testid="gpu-installed">
                {g.installedVersion ?? 'versão não informada'}
                {g.driverDate ? ` · data ${g.driverDate}${g.ageDays !== null ? ` (${ageText(now - g.ageDays * DAY, now)})` : ''}` : ''}
              </dd>
              <dt>Versão mais nova</dt>
              <dd data-testid="gpu-latest">
                <strong>Indisponível.</strong> {g.latestUnavailableReason}
              </dd>
            </dl>
            <div className="upd-actions">
              {g.officialPage ? <ExternalLink url={g.officialPage.url}>Página oficial de downloads: {g.officialPage.publisher}</ExternalLink> : <span className="muted">Fabricante não identificado: procure o driver no site do fabricante da placa.</span>}
              <Link to="/app/tutoriais/gpu.update-driver">Passo a passo: atualizar o driver da placa de vídeo</Link>
            </div>
          </article>
        ))
      )}
    </section>
  );
}

function DriversSection({ rows, count, scanAt, policyExcludes }: { rows: DriverRow[]; count: number; scanAt: number | null; policyExcludes: boolean }) {
  return (
    <section className="card upd-card" data-testid="updates-drivers">
      <header>
        <h2>Outros drivers</h2>
        {count > 0 ? <Pill tone="muted">{count} drivers na análise</Pill> : null}
      </header>
      {scanAt === null ? (
        <p className="muted">Faça uma análise na página <Link to="/app/diagnostico">Diagnóstico</Link> para listar os drivers instalados.</p>
      ) : (
        <>
          <p>
            Os 10 drivers mais antigos que não são os padrões do Windows (esses costumam ter data de 2006, que não informa nada).
            Data antiga não prova que há problema nem que há versão nova: é só o que o Windows registra.
          </p>
          {rows.length === 0 ? (
            <p className="muted">Nenhum driver de terceiros com data conhecida.</p>
          ) : (
            <div className="table-wrap">
              <table className="compare-table" data-testid="oldest-drivers">
                <thead>
                  <tr>
                    <th>Dispositivo</th>
                    <th>Fabricante</th>
                    <th>Versão</th>
                    <th>Data</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d, i) => (
                    <tr key={`${d.device}-${i}`}>
                      <td>{d.device}</td>
                      <td>{d.manufacturer || '—'}</td>
                      <td>{d.version}</td>
                      <td>{d.dateISO ? dateOnly.format(new Date(d.dateISO)) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <p className="muted" data-testid="drivers-guidance">
        {policyExcludes
          ? 'Neste PC o Windows não instala drivers sozinho junto das atualizações (política ativada, veja a seção Windows), mas a busca da seção Windows ainda lista os que ele tem pendentes. Para chipset, áudio e rede, o site do fabricante da placa-mãe ou do dispositivo é a fonte direta.'
          : 'O Windows Update também oferece drivers: use a busca da seção Windows para ver os que ele tem pendentes. Para chipset, áudio e rede, o site do fabricante da placa-mãe ou do dispositivo é a fonte direta.'}
      </p>
    </section>
  );
}

function WingetSection({ overview, running, now, onRun, onCancel }: { overview: UpdatesOverview; running: boolean; now: number; onRun: () => void; onCancel: () => void }) {
  const check = overview.checks.winget;
  const { running: upgrading, previewing, starting, openPreview } = useUpgrade();
  const [readingId, setReadingId] = useState<string | null>(null); // a linha cujo ▶ está lendo a lista do winget agora
  const canUpgradeOne = overview.toolsEnabled && overview.wingetAvailable && !running && !upgrading && !previewing && !starting;
  const blockedReason = !overview.toolsEnabled
    ? 'Ligue a permissão das ferramentas da Microsoft acima para atualizar.'
    : !overview.wingetAvailable
      ? 'O winget não foi encontrado neste computador.'
      : running
        ? 'Espere a verificação terminar.'
        : null;
  return (
    <section className="card upd-card" data-testid="updates-winget" data-status={check.status}>
      <header>
        <h2>Programas (winget)</h2>
        <Pill tone={overview.wingetAvailable ? 'ok' : 'warn'}>{overview.wingetAvailable ? 'winget encontrado' : 'winget não encontrado'}</Pill>
      </header>
      <p>
        Lista os programas instalados que têm versão mais nova no catálogo winget da Microsoft. Para atualizar, use o ▶ de uma linha (só aquele programa) ou &ldquo;Atualizar tudo&rdquo;:
        nos dois o Mago mostra o que vai rodar, pede a sua confirmação e só então chama o winget. Você também pode rodar o comando de cada linha por conta própria.
      </p>
      <CheckBox result={check} running={running} enabled={overview.toolsEnabled && overview.wingetAvailable && !upgrading} onRun={onRun} onCancel={onCancel} label="Verificar programas com o winget" testId="check-winget" now={now} />
      <CheckStatusLine result={check} running={running} />

      <UpgradePanel canStart={overview.toolsEnabled && overview.wingetAvailable && !running} blockedReason={blockedReason} />

      {check.status === 'unavailable' ? (
        <Alert variant="warn" role="alert">
          <span data-testid="check-error">{check.error}</span>
        </Alert>
      ) : null}
      {check.status === 'none' ? <Alert variant="ok"><span data-testid="check-none">Nenhum programa do catálogo winget tem versão mais nova.</span></Alert> : null}

      {check.winget.length > 0 ? (
        <div className="table-wrap" data-testid="winget-table">
          <table className="compare-table">
            <thead>
              <tr>
                <th>Programa</th>
                <th>Instalada</th>
                <th>Disponível</th>
                <th>Atualizar</th>
              </tr>
            </thead>
            <tbody>
              {check.winget.map((w) => (
                <tr key={w.id} data-winget-id={w.id}>
                  <td>
                    {w.name}
                    <span className="muted"> · {w.id}</span>
                  </td>
                  <td>{w.installed}</td>
                  <td>{w.available}</td>
                  <td>
                    <div className="upd-row-actions">
                      <PlayButton
                        size="sm"
                        label={readingId === w.id ? 'Lendo a lista…' : 'Atualizar'}
                        title={`Atualizar só ${w.name} (o Mago mostra o que vai rodar e pede a sua confirmação)`}
                        aria-label={`Atualizar ${w.name}`}
                        disabled={!canUpgradeOne}
                        onClick={() => {
                          setReadingId(w.id);
                          void openPreview(w.id).finally(() => setReadingId(null));
                        }}
                        data-testid="upgrade-one"
                        data-id={w.id}
                      />
                      <CopyCommand command={w.command} id={w.id} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {check.skippedLines > 0 ? <p className="muted" data-testid="winget-skipped">{check.skippedLines} linha(s) da saída do winget não puderam ser interpretadas e foram ignoradas.</p> : null}

      {check.notes.length > 0 ? (
        <ul className="upd-notes" data-testid="winget-notes">
          {check.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function Updates() {
  const network = useNetwork();
  const upgrade = useUpgrade();
  const location = useLocation();
  const navigate = useNavigate();
  const [overview, setOverview] = useState<UpdatesOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<Partial<Record<CheckId, boolean>>>({});
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    const result = await call('updates:overview');
    if (result.ok) setOverview(result.data);
    else setError(result.error.message);
  }, []);

  useEffect(() => {
    void load();
  }, [load, network.state?.tools.enabled]);

  // Quando uma atualização termina, a lista de programas mudou: lê o estado de novo.
  const upgradeFinishedAt = upgrade.run?.status === 'running' ? null : (upgrade.run?.finishedAt ?? null);
  useEffect(() => {
    if (upgradeFinishedAt !== null) void load();
  }, [load, upgradeFinishedAt]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Vindo do ▶ "Atualizar tudo" da Home: abre a confirmação (a lista é lida agora; nada é instalado antes do clique de confirmar).
  const wantsUpgrade = (location.state as { autoUpgrade?: boolean } | null)?.autoUpgrade === true;
  const upgradeReady = overview !== null && overview.toolsEnabled && overview.wingetAvailable;
  const openPreview = upgrade.openPreview;
  useEffect(() => {
    if (!wantsUpgrade || overview === null) return;
    navigate(location.pathname, { replace: true, state: null }); // vale uma vez só
    if (upgradeReady && !upgrade.running) void openPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsUpgrade, overview === null]);

  async function run(id: CheckId) {
    setError(null);
    setRunning((r) => ({ ...r, [id]: true }));
    const result = await call('updates:check', { id });
    setRunning((r) => ({ ...r, [id]: false }));
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    setOverview((o) => (o ? { ...o, checks: { ...o.checks, [id]: result.data } } : o));
    void network.reloadLog();
  }

  async function cancel() {
    await call('updates:cancel');
  }

  return (
    <div className="page updates-page" data-testid="updates-page">
      <PageHeader title="Atualizações" subtitle="O que tem versão mais nova no Windows, nos drivers e nos programas, e como atualizar." />

      <Alert variant="info">
        No Windows Update e nos drivers, o Mago <strong>só detecta e guia</strong>: ele não baixa nem instala nada. Nos programas, ele só roda o winget quando você clica em
        &ldquo;Atualizar tudo&rdquo; e confirma a lista. Em nenhum caso ele aceita termos por você. Onde ele não consegue saber a versão mais nova, ele diz isso e por quê, em vez de supor.
      </Alert>

      <ToolsConsent view={network} />

      {error ? <Alert variant="danger" role="alert">{error}</Alert> : null}
      {overview === null ? <p className="muted">Lendo o estado do computador…</p> : null}

      {overview ? (
        <>
          <WindowsSection overview={overview} running={running['windows-update'] === true || overview.checks['windows-update'].status === 'running'} now={now} onRun={() => void run('windows-update')} onCancel={() => void cancel()} />
          <GpuSection gpus={overview.gpus} scanAt={overview.scanAt} now={now} />
          <DriversSection rows={overview.oldestDrivers} count={overview.driverCount} scanAt={overview.scanAt} policyExcludes={overview.local?.policies.excludeDrivers === 1} />
          <WingetSection overview={overview} running={running.winget === true || overview.checks.winget.status === 'running'} now={now} onRun={() => void run('winget')} onCancel={() => void cancel()} />

          <details className="card monitor-sources" data-testid="updates-sources">
            <summary>De onde vêm as informações (fontes oficiais)</summary>
            <ul className="source-list">
              {overview.sources.map((n) => (
                <li key={n.source.id}>
                  {n.topic}.{' '}
                  <ExternalLink url={n.source.url}>
                    {n.source.publisher}: {n.source.title}
                  </ExternalLink>{' '}
                  <span className="muted">(conferida em {n.source.verifiedAt})</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : null}
    </div>
  );
}

