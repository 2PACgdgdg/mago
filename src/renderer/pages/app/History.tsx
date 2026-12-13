import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CHANGE_STATUS_LABEL, RUN_STATUS_LABEL, type ChangeStatus, type RunSummary } from '@shared/optimization';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { call } from '../../lib/api';
import { formatDateTime } from '../../lib/format';

const TONE = { running: 'accent', completed: 'ok', partial: 'warn', failed: 'warn', cancelled: 'muted', interrupted: 'warn' } as const;

function countsText(counts: RunSummary['counts']): string {
  return Object.entries(counts)
    .map(([status, n]) => `${n} ${CHANGE_STATUS_LABEL[status as ChangeStatus].toLowerCase()}`)
    .join(' · ');
}

/** Lista de execuções. Abrir leva ao relatório, de onde se desfaz uma alteração; apagar remove só o registro. */
export function History() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await call('history:list');
    if (result.ok) {
      setRuns(result.data);
      setError(null);
    } else setError(result.error.message);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (runId: string) => {
    setConfirming(null);
    const result = await call('history:delete', { runId });
    if (!result.ok) setError(result.error.message);
    await load();
  };

  return (
    <div className="page">
      <PageHeader
        title="Histórico e restauração"
        subtitle="As execuções anteriores. Abra uma para ver o antes e o depois e desfazer o que for possível."
        actions={
          <Link className="btn btn-secondary btn-sm" to="/app/execucao">
            Nova execução
          </Link>
        }
      />
      {error ? <Alert variant="danger">{error}</Alert> : null}
      {runs === null && !error ? (
        <section className="card" role="status">
          Carregando…
        </section>
      ) : null}
      {runs?.length === 0 ? (
        <section className="card" data-testid="history-empty">
          <h3>O histórico está vazio</h3>
          <p>Cada execução (inclusive as simulações) fica registrada aqui, só no seu computador.</p>
        </section>
      ) : null}
      {runs && runs.length > 0 ? (
        <section className="card">
          <div className="table-wrap">
            <table className="table history-table">
              <thead>
                <tr>
                  <th scope="col">Quando</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Alterações</th>
                  <th scope="col">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id} data-run={run.id}>
                    <td>{formatDateTime(run.startedAt)}</td>
                    <td>
                      <Pill tone={TONE[run.status]}>{RUN_STATUS_LABEL[run.status]}</Pill> {run.dryRun ? <Pill tone="accent">Simulação</Pill> : null}
                    </td>
                    <td className="wrap">
                      <div>{run.titles.join(' · ') || '—'}</div>
                      <div className="muted">{countsText(run.counts)}</div>
                    </td>
                    <td>
                      <div className="row">
                        <Link className="btn btn-secondary btn-sm" to={`/app/relatorio/${run.id}`}>
                          Abrir
                        </Link>
                        {confirming === run.id ? (
                          <>
                            <button type="button" className="btn btn-danger btn-sm" onClick={() => void remove(run.id)}>
                              Apagar o registro
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(null)}>
                              Manter
                            </button>
                          </>
                        ) : (
                          <button type="button" className="btn btn-ghost btn-sm" disabled={run.status === 'running'} onClick={() => setConfirming(run.id)}>
                            Apagar
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted spaced">
            Apagar um registro remove só o histórico: nenhuma alteração feita no Windows é desfeita, e você perde a opção de desfazê-la
            por aqui. As 100 execuções mais recentes ficam guardadas.
          </p>
        </section>
      ) : null}
    </div>
  );
}
