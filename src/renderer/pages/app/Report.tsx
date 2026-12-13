import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { RunRecord } from '@shared/optimization';
import { Alert, PageHeader } from '../../components/ui';
import { RunView } from '../../exec/RunView';
import { call } from '../../lib/api';

/** Relatório de uma execução: a pedida pelo endereço, ou a mais recente. Daqui também se desfaz uma alteração. */
export function Report() {
  const { runId } = useParams();
  const [run, setRun] = useState<RunRecord | null>(null);
  const [state, setState] = useState<'loading' | 'empty' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [revertingId, setRevertingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    let id = runId;
    if (!id) {
      const list = await call('history:list');
      if (!list.ok) {
        setState('error');
        setMessage(list.error.message);
        return;
      }
      id = list.data[0]?.id;
      if (!id) {
        setRun(null);
        setState('empty');
        return;
      }
    }
    const result = await call('history:get', { runId: id });
    if (result.ok) {
      setRun(result.data);
      setState('ready');
    } else {
      setState('error');
      setMessage(result.error.message);
    }
  }, [runId]);

  useEffect(() => {
    void load();
  }, [load]);

  const revert = async (changeId: string) => {
    if (!run) return;
    setRevertingId(changeId);
    setNotice(null);
    const result = await call('history:revert', { runId: run.id, changeId });
    setRevertingId(null);
    if (!result.ok) setNotice(result.error.message);
    else setNotice(result.data.status === 'reverted' ? 'Alteração desfeita e conferida.' : result.data.log.at(-1)?.message ?? 'Não foi possível desfazer.');
    await load();
  };

  return (
    <div className="page">
      <PageHeader
        title="Relatório"
        subtitle="O que foi alterado e o que mudou de fato, conferido por leituras do Windows antes e depois."
        actions={
          <Link className="btn btn-secondary btn-sm" to="/app/historico">
            Todas as execuções
          </Link>
        }
      />
      {state === 'loading' ? (
        <section className="card" role="status">
          Carregando…
        </section>
      ) : null}
      {state === 'error' ? <Alert variant="danger">{message}</Alert> : null}
      {state === 'empty' ? (
        <section className="card" data-testid="report-empty">
          <h3>Ainda não há nenhuma execução</h3>
          <p>
            Quando você aprovar e executar alterações (ou simular), o relatório aparece aqui, com o estado do Windows antes e depois de
            cada uma. Nada é inventado: sem execução, não há relatório.
          </p>
          <div className="spaced">
            <Link className="btn btn-primary btn-sm" to="/app/execucao">
              Ir para a Execução
            </Link>
          </div>
        </section>
      ) : null}
      {notice ? <Alert variant="info" role="status">{notice}</Alert> : null}
      {state === 'ready' && run ? <RunView run={run} onRevert={(id) => void revert(id)} revertingId={revertingId} /> : null}
    </div>
  );
}
