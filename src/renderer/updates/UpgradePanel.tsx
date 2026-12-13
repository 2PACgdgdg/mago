import { useEffect, useId, useRef, useState } from 'react';
import type { UpgradePackage, UpgradeRun, UpgradeStatus } from '@shared/updates';
import { PlayButton } from '../components/PlayButton';
import { Alert, Pill } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useUpgrade } from './UpgradeContext';

const STATUS: Record<UpgradeStatus, { text: string; tone: 'ok' | 'warn' | 'muted' | 'accent' }> = {
  pending: { text: 'Na fila', tone: 'muted' },
  running: { text: 'Atualizando', tone: 'accent' },
  updated: { text: 'Atualizado', tone: 'ok' },
  failed: { text: 'Falhou', tone: 'warn' },
  skipped: { text: 'Ignorado', tone: 'muted' }
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function duration(run: UpgradeRun): string | null {
  if (run.finishedAt === null) return null;
  const seconds = Math.max(1, Math.round((run.finishedAt - run.startedAt) / 1000));
  return seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

function PackageRow({ pkg, final }: { pkg: UpgradePackage; final: boolean }) {
  // Enquanto o winget ainda roda, o resultado de um programa é provisório: só vale depois da conferência final.
  const provisional = !final && pkg.status !== 'pending' && pkg.status !== 'running';
  const label = provisional ? { text: 'Processado, a conferir', tone: 'accent' as const } : STATUS[pkg.status];
  return (
    <li className="upg-pkg" data-testid="upgrade-pkg" data-id={pkg.id} data-status={provisional ? 'checking' : pkg.status}>
      <div className="upg-pkg-main">
        <strong>{pkg.name}</strong>
        <span className="muted">
          {pkg.id} · {pkg.from} → {pkg.to}
        </span>
      </div>
      <Pill tone={label.tone}>{label.text}</Pill>
      {pkg.message && !provisional ? <p className="upg-pkg-note muted">{pkg.message}</p> : null}
    </li>
  );
}

function RunLog({ run }: { run: UpgradeRun }) {
  if (run.log.length === 0) return null;
  return (
    <details className="upg-log" data-testid="upgrade-log">
      <summary>Saída do winget ({plural(run.log.length, 'linha', 'linhas')}, sem as barras de progresso)</summary>
      <pre tabIndex={0}>{run.log.join('\n')}</pre>
    </details>
  );
}

function Progress({ run }: { run: UpgradeRun }) {
  const total = run.packages.length;
  const processed = run.packages.filter((p) => p.status !== 'pending' && p.status !== 'running').length;
  const percent = total === 0 ? 0 : Math.round((processed / total) * 100);
  return (
    <div className="upg-run" data-testid="upgrade-run" data-status="running">
      <Alert variant="warn">
        <strong>Não feche o Mago nem desligue o computador até terminar.</strong> O winget está atualizando {run.target === null ? 'os programas' : 'o programa'} agora, e interromper uma
        instalação pode deixar um programa pela metade. Se você tentar fechar o Mago, ele pergunta antes.
      </Alert>
      <div className="upg-head">
        <Pill tone="accent">{run.target === null ? 'Atualizando programas' : 'Atualizando o programa'}</Pill>
        <span data-testid="upgrade-count">
          {processed} de {total} {total === 1 ? 'processado' : 'processados'}
        </span>
      </div>
      <div className="progress" role="progressbar" aria-label="Andamento da atualização" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <span style={{ width: `${percent}%` }} />
      </div>
      <p className="upg-activity" role="status" aria-live="polite" data-testid="upgrade-activity">
        {run.activity ?? 'Aguardando o winget…'}
      </p>
      <ul className="upg-list" data-testid="upgrade-list">
        {run.packages.map((p) => (
          <PackageRow key={p.id} pkg={p} final={false} />
        ))}
      </ul>
      <RunLog run={run} />
      <p className="muted">Comando em execução: <code>{run.command}</code></p>
    </div>
  );
}

function Result({ run }: { run: UpgradeRun }) {
  const summary = run.summary ?? { updated: 0, failed: 0, skipped: 0 };
  const clean = run.status === 'finished' && run.verified && summary.failed === 0 && summary.skipped === 0;
  const restart = run.packages.filter((p) => p.needsRestart);
  const took = duration(run);
  return (
    <div className="upg-run" data-testid="upgrade-run" data-status={run.status}>
      <div className="upg-head">
        <h3>Resultado da última atualização</h3>
        {run.finishedAt !== null ? <span className="muted">{formatDateTime(run.finishedAt)}{took ? ` · levou ${took}` : ''}</span> : null}
      </div>

      {run.status === 'error' ? (
        <Alert variant="danger" role="alert">
          <span data-testid="upgrade-error">{run.error ?? 'A atualização não terminou.'}</span>
        </Alert>
      ) : (
        <>
          <Alert variant={clean ? 'ok' : 'warn'}>
            <span data-testid="upgrade-summary">
              {clean
                ? `Tudo certo: ${plural(summary.updated, 'programa atualizado', 'programas atualizados')}.`
                : `${plural(summary.updated, 'atualizado', 'atualizados')} · ${plural(summary.failed, 'falhou', 'falharam')} · ${plural(summary.skipped, 'ignorado', 'ignorados')}.`}
            </span>
          </Alert>
          {run.error ? <Alert variant="warn"><span data-testid="upgrade-error">{run.error}</span></Alert> : null}
        </>
      )}

      {run.verified ? (
        <p className="muted" data-testid="upgrade-verified">
          Cada resultado foi conferido por uma nova listagem do winget depois da execução: o que saiu da lista de atualizações foi atualizado.
        </p>
      ) : (
        <Alert variant="warn">
          <span data-testid="upgrade-unverified">
            O Mago não conseguiu conferir o resultado com uma nova listagem do winget. O que aparece abaixo vale só pelo que o winget escreveu, e um programa que o winget nem chegou a
            processar aparece como ignorado. Verifique de novo os programas para ter certeza.
          </span>
        </Alert>
      )}

      {restart.length > 0 ? (
        <Alert variant="info">
          <span data-testid="upgrade-restart">Reinicie o computador para concluir: {restart.map((p) => p.name).join(', ')}.</span>
        </Alert>
      ) : null}

      {run.packages.length > 0 ? (
        <ul className="upg-list" data-testid="upgrade-list">
          {run.packages.map((p) => (
            <PackageRow key={p.id} pkg={p} final />
          ))}
        </ul>
      ) : null}
      <RunLog run={run} />
      <p className="muted">
        Comando executado: <code data-testid="upgrade-ran-command">{run.command}</code>
        {run.exitCode !== null ? ` · código de saída ${run.exitCode}` : ''}
        {run.acceptedAgreements ? ' · contratos de licença aceitos por você na confirmação' : ' · sem aceitar contratos de licença'}.
      </p>
    </div>
  );
}

/** O botão "Atualizar tudo", a janela de confirmação e o andamento/resultado. A verificação comum continua separada, acima. */
export function UpgradePanel({ canStart, blockedReason }: { canStart: boolean; blockedReason: string | null }) {
  const { run, running, preview, previewing, starting, error, openPreview, closePreview, start, dismissError } = useUpgrade();
  const dialog = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [accept, setAccept] = useState(false);
  const acceptId = useId();
  const open = preview !== null && preview.unavailableReason === null;

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setAccept(false);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);

  // O ▶ de uma linha fica longe do painel (a tabela é logo abaixo): o andamento e os avisos ("já não aparece na lista", erro) são trazidos para a tela.
  const attention = running || error !== null || (preview !== null && preview.unavailableReason !== null);
  useEffect(() => {
    if (!attention) return;
    const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.current?.scrollIntoView?.({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
  }, [attention]);

  const command = preview ? `${preview.command}${accept ? ' --accept-package-agreements' : ''}` : '';
  const single = preview?.target != null;
  const disabled = !canStart || running || previewing || starting;
  const label = running ? 'Atualizando…' : previewing ? 'Lendo a lista…' : 'Atualizar tudo';

  return (
    <div className="upg" data-testid="upgrade-panel" ref={root}>
      <div className="upd-actions">
        <PlayButton label={label} disabled={disabled} onClick={() => void openPreview()} data-testid="upgrade-all" />
        <span className="muted">
          {blockedReason ??
            'Mostra a lista do que o winget atualizaria e só roda "winget upgrade --all" depois que você confirmar. O Mago não instala nada por conta própria.'}
        </span>
      </div>

      {error ? (
        <Alert variant="danger" role="alert">
          <span data-testid="upgrade-start-error">{error}</span>{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={dismissError}>
            Dispensar
          </button>
        </Alert>
      ) : null}

      {preview && preview.unavailableReason !== null ? (
        <Alert variant="info" role="status">
          <div data-testid="upgrade-unavailable">
            <strong>{preview.unavailableReason}</strong>
            {preview.notes.length > 0 ? (
              <ul className="upd-notes">
                {preview.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            ) : null}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={closePreview}>
            Fechar aviso
          </button>
        </Alert>
      ) : null}

      {run ? (run.status === 'running' ? <Progress run={run} /> : <Result run={run} />) : null}

      <dialog ref={dialog} className="confirm-dialog" aria-labelledby="upgrade-title" data-testid="upgrade-confirm" onClose={() => closePreview()}>
        {preview && preview.unavailableReason === null ? (
          <>
            <h2 id="upgrade-title">{single ? `Atualizar ${preview.packages[0]?.name ?? 'este programa'} com o winget?` : `Atualizar ${plural(preview.packages.length, 'programa', 'programas')} com o winget?`}</h2>
            <p>
              {single ? 'Este programa foi lido agora, do catálogo winget.' : 'Esta lista foi lida agora, do catálogo winget.'} Confira antes de continuar: o Mago só roda o comando abaixo depois do seu
              clique em &ldquo;Atualizar agora&rdquo;.
            </p>
            <ul className="upg-confirm-list" data-testid="upgrade-confirm-list">
              {preview.packages.map((p) => (
                <li key={p.id} data-id={p.id}>
                  <strong>{p.name}</strong>
                  <span className="muted">
                    {p.id} · {p.installed} → {p.available}
                  </span>
                </li>
              ))}
            </ul>

            <p className="upg-command-label">{single ? 'Comando que será executado:' : 'Comando que será executado (um só, em lote):'}</p>
            <pre className="upg-command" data-testid="upgrade-command">{command}</pre>

            <label className="upg-accept" htmlFor={acceptId}>
              <input id={acceptId} type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} data-testid="upgrade-accept" />
              <span>
                <strong>{single ? 'Aceito o contrato de licença deste programa' : 'Aceito os contratos de licença dos programas desta lista'}</strong> (acrescenta{' '}
                <code>--accept-package-agreements</code> ao comando). Se preferir ler {single ? 'o contrato' : 'os contratos'} antes, deixe desmarcado: sem a opção, o winget não instala um
                programa cujo fabricante exige aceitar o contrato, e isso aparece no resultado para você atualizar esse programa por fora. O Mago nunca marca isto por você.
              </span>
            </label>

            <ul className="plain-list upg-warnings" data-testid="upgrade-warnings">
              <li>
                {single
                  ? 'Pode levar alguns minutos. O winget baixa o instalador da internet (quem se conecta é o winget, não o Mago).'
                  : 'Pode levar vários minutos. O winget baixa os instaladores da internet (quem se conecta é o winget, não o Mago).'}
              </li>
              <li>{single ? 'Feche este programa antes de começar' : 'Feche os programas desta lista antes de começar'}: um programa aberto pode fazer a atualização falhar.</li>
              <li>Não feche o Mago nem desligue o computador até terminar. Se você tentar fechar, o Mago pergunta antes.</li>
              <li>O Mago não pede administrador, mas o Windows pode pedir para alguns instaladores. A janela é do próprio Windows; recusar só faz aquele programa falhar.</li>
              {preview.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
              {preview.skippedLines > 0 ? <li>{plural(preview.skippedLines, 'linha da listagem do winget não pôde ser interpretada e ficou de fora', 'linhas da listagem do winget não puderam ser interpretadas e ficaram de fora')}.</li> : null}
            </ul>

            <div className="row confirm-actions">
              <button type="button" className="btn btn-secondary" onClick={closePreview} disabled={starting} data-testid="upgrade-back">
                Voltar
              </button>
              <PlayButton size="lg" label={starting ? 'Iniciando…' : `Atualizar agora (${preview.packages.length})`} disabled={starting} onClick={() => void start(accept)} data-testid="upgrade-go" />
            </div>
          </>
        ) : null}
      </dialog>
    </div>
  );
}
