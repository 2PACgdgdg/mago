import {
  CHANGE_STATUS_LABEL,
  RESTORE_POINT_LABEL,
  RUN_STATUS_LABEL,
  type ChangeRecord,
  type ChangeStatus,
  type RunRecord,
  type RunStatus,
  type StateItem
} from '@shared/optimization';
import { Alert, Pill } from '../components/ui';
import { formatDateTime } from '../lib/format';

type Tone = 'ok' | 'warn' | 'muted' | 'accent';

const CHANGE_TONE: Record<ChangeStatus, Tone> = {
  pending: 'muted',
  running: 'accent',
  applied: 'ok',
  skipped: 'muted',
  simulated: 'accent',
  declined: 'warn',
  failed: 'warn',
  cancelled: 'muted',
  reverted: 'ok',
  'revert-failed': 'warn'
};

const RUN_TONE: Record<RunStatus, Tone> = {
  running: 'accent',
  completed: 'ok',
  partial: 'warn',
  failed: 'warn',
  cancelled: 'muted',
  interrupted: 'warn'
};

export function formatStateValue(item: StateItem): string {
  if (item.value === null) return '—';
  if (typeof item.value === 'boolean') return item.value ? 'Sim' : 'Não';
  return item.unit ? `${item.value} ${item.unit}` : String(item.value);
}

/** Antes e depois lado a lado, a partir dos mesmos rótulos lidos nas duas vezes. */
function BeforeAfter({ change }: { change: ChangeRecord }) {
  const before = change.before ?? [];
  if (before.length === 0) return null;
  const after = change.after ?? [];
  const showAfter = change.status === 'applied' || change.status === 'reverted' || change.status === 'revert-failed' || change.after !== null;
  return (
    <div className="table-wrap">
      <table className="table ba-table">
        <caption className="sr-only">Estado do Windows antes e depois, lido em duas leituras independentes</caption>
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Antes</th>
            <th scope="col">Depois</th>
          </tr>
        </thead>
        <tbody>
          {before.map((item, i) => {
            const next = after.find((a) => a.label === item.label) ?? after[i];
            const changed = showAfter && next && formatStateValue(next) !== formatStateValue(item);
            return (
              <tr key={item.label}>
                <th scope="row">{item.label}</th>
                <td>{formatStateValue(item)}</td>
                <td data-changed={changed ? 'true' : 'false'}>{showAfter && next ? formatStateValue(next) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ChangeCard({ change, onRevert, reverting }: { change: ChangeRecord; onRevert?: (changeId: string) => void; reverting: boolean }) {
  return (
    <article className="run-change card" data-status={change.status} data-action={change.actionId}>
      <header>
        <h3>{change.title}</h3>
        <span className="rec-meta">
          <Pill tone={CHANGE_TONE[change.status]}>{CHANGE_STATUS_LABEL[change.status]}</Pill>
          {change.irreversible ? <Pill tone="warn">Não pode ser desfeita</Pill> : null}
          {change.requiresAdmin ? <Pill tone="muted">Administrador</Pill> : null}
        </span>
      </header>
      <p className="run-summary" role={change.status === 'running' ? 'status' : undefined}>
        {change.summary}
      </p>
      <BeforeAfter change={change} />
      {change.canRevert && onRevert ? (
        <div className="row">
          <button type="button" className="btn btn-secondary btn-sm" disabled={reverting} onClick={() => onRevert(change.id)}>
            {reverting ? 'Aguardando o Windows…' : 'Desfazer esta alteração'}
          </button>
          <span className="muted">Restaura o valor que estava antes. Se o Windows pedir permissão de administrador, aprove na janela dele.</span>
        </div>
      ) : null}
      {change.log.length > 0 ? (
        <details className="run-log">
          <summary>Registro desta etapa ({change.log.length})</summary>
          <ol>
            {change.log.map((line, i) => (
              <li key={i} data-level={line.level}>
                <time>{new Date(line.at).toLocaleTimeString('pt-BR')}</time> <span>{line.message}</span>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </article>
  );
}

/**
 * Uma execução: situação do ponto de restauração, cada alteração com o antes e o depois e o registro.
 * Usada na página Execução (andamento e resultado), no Relatório e no Histórico.
 */
export function RunView({
  run,
  onRevert,
  revertingId
}: {
  run: RunRecord;
  onRevert?: (changeId: string) => void;
  revertingId?: string | null;
}) {
  const counts = run.changes.reduce<Partial<Record<ChangeStatus, number>>>((acc, c) => ({ ...acc, [c.status]: (acc[c.status] ?? 0) + 1 }), {});
  return (
    <section className="run-view stack" aria-label="Execução" data-run-status={run.status}>
      <div className="card run-head">
        <div className="row">
          <Pill tone={RUN_TONE[run.status]}>{RUN_STATUS_LABEL[run.status]}</Pill>
          {run.dryRun ? <Pill tone="accent">Simulação: nada foi alterado</Pill> : null}
          <span className="muted">
            Iniciada em {formatDateTime(run.startedAt)}
            {run.finishedAt ? ` · terminou em ${formatDateTime(run.finishedAt)}` : ''}
          </span>
        </div>
        <dl className="kv">
          <dt>Ponto de restauração</dt>
          <dd>
            <strong>{RESTORE_POINT_LABEL[run.restorePoint.status]}.</strong> {run.restorePoint.message}
          </dd>
          <dt>Resultado</dt>
          <dd>
            {run.changes.length} {run.changes.length === 1 ? 'alteração' : 'alterações'}
            {Object.entries(counts)
              .map(([status, n]) => ` · ${n} ${CHANGE_STATUS_LABEL[status as ChangeStatus].toLowerCase()}`)
              .join('')}
          </dd>
        </dl>
        {run.note ? <Alert variant="warn">{run.note}</Alert> : null}
      </div>

      {run.changes.map((change) => (
        <ChangeCard key={change.id} change={change} reverting={revertingId === change.id} {...(onRevert ? { onRevert } : {})} />
      ))}

      <p className="muted run-honesty">
        O Mago só afirma o que foi conferido por uma nova leitura do Windows depois de cada alteração; a resposta do
        script sozinha não conta. Ele não mede desempenho (FPS, latência, temperatura) nesta versão: para saber se algo ajudou de
        verdade, repita a mesma carga de antes e compare. Uma nova análise confirma que a recomendação deixou de aparecer.
      </p>
    </section>
  );
}
