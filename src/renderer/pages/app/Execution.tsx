import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ExecutionItem, ExecutionPreview, ScriptSource } from '@shared/optimization';
import type { AppError } from '@shared/result';
import { PlayButton } from '../../components/PlayButton';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { ExternalLink } from '../../engine/ExternalLink';
import { useExec } from '../../exec/ExecContext';
import { formatStateValue, RunView } from '../../exec/RunView';
import { call } from '../../lib/api';
import { usePlay } from '../../play/PlayContext';
import { useScan } from '../../scan/ScanContext';
import { Field, RESTART_LABEL, REVERSIBLE_LABEL } from './Recommendations';

const ACTIVE_PLAN_LABEL = '<GUID do plano de energia ativo>';

function ScriptViewer({ actionId }: { actionId: string }) {
  const [state, setState] = useState<{ loading: boolean; data: ScriptSource | null; error: string | null }>({ loading: false, data: null, error: null });
  const load = async () => {
    setState({ loading: true, data: null, error: null });
    const result = await call('exec:script', { actionId });
    setState(result.ok ? { loading: false, data: result.data, error: null } : { loading: false, data: null, error: result.error.message });
  };
  return (
    <div className="script-viewer">
      {!state.data ? (
        <button type="button" className="btn btn-ghost btn-sm" disabled={state.loading} onClick={() => void load()}>
          {state.loading ? 'Abrindo…' : 'Ver o conteúdo do script (somente leitura)'}
        </button>
      ) : (
        <>
          <p className="muted">
            Este é exatamente o arquivo que será executado. Ele só é executado se o seu SHA-256 for igual ao registrado na
            instalação.
          </p>
          <pre className="script-src" tabIndex={0} aria-label={`Conteúdo de ${state.data.file}`}>
            {state.data.source}
          </pre>
        </>
      )}
      {state.error ? <p className="field-error">{state.error}</p> : null}
    </div>
  );
}

function ExecItemCard({ item, approved, onToggle, disabled }: { item: ExecutionItem; approved: boolean; onToggle: () => void; disabled: boolean }) {
  const { recommendation: r, action, check } = item;
  const play = usePlay();
  const usable = check?.applicable === true;
  return (
    <article className="exec-item card" data-rule={r.ruleId} data-action={action.id} data-applicable={String(usable)} data-approved={String(approved)}>
      <header>
        <label className="exec-approve">
          <input type="checkbox" checked={approved} disabled={!usable || disabled} onChange={onToggle} />
          <span>
            <strong>{r.title}</strong>
            <span className="muted"> Motivada por: {r.component}</span>
            <span className="rec-tags">
              <span data-tone={action.irreversible ? 'warn' : 'ok'}>{action.irreversible ? 'Não pode ser desfeita' : 'Pode ser desfeita'}</span>
              <span>{action.requiresAdmin ? 'Pede administrador' : 'Sem administrador'}</span>
            </span>
          </span>
        </label>
        {usable ? (
          <PlayButton size="sm" label="Executar só esta" disabled={disabled} onClick={() => play.open({ ids: [r.id] })} data-testid="exec-play-one" data-rule={r.ruleId} />
        ) : null}
      </header>

      {check ? (
        <div className="exec-state">
          <p data-applicable={String(check.applicable)}>
            <strong>{check.applicable ? 'Aplicável agora.' : 'Não será aplicada.'}</strong> {check.reason}
          </p>
          <dl className="kv">
            {check.state.map((s) => (
              <div className="kv-row" key={s.label}>
                <dt>{s.label}</dt>
                <dd>{formatStateValue(s)}</dd>
              </div>
            ))}
          </dl>
          <p className="muted">Lido do Windows agora, antes de você decidir. Não vem da análise antiga.</p>
        </div>
      ) : (
        <Alert variant="warn">Não foi possível ler o estado do Windows para esta alteração: {item.checkError}. Ela não pode ser aprovada agora.</Alert>
      )}

      <details className="exec-details">
        <summary>Ver tudo: as sete informações, os comandos, o script e as fontes</summary>
        <div className="rec-body">
          <dl className="rec-seven">
            <Field label="O que será alterado">{r.what}</Field>
            <Field label="Por que está sendo recomendada">{r.why}</Field>
            <Field label="Benefício esperado">{r.benefit}</Field>
            <Field label="Riscos e efeitos colaterais">{r.risks}</Field>
            <Field label="Reinício">{RESTART_LABEL[r.restart]}</Field>
            <Field label="Pode ser desfeita?">
              <strong>{REVERSIBLE_LABEL[r.reversible]}.</strong> {r.revert}
            </Field>
            <Field label="Privilégios">
              {action.requiresAdmin
                ? 'Exige administrador. O Windows mostra o pedido de permissão (UAC) quando a alteração for aplicada; você pode recusar.'
                : 'Não exige administrador.'}
            </Field>
          </dl>

          <div className="rec-block">
            <h4>O que será executado, exatamente</h4>
            <ul className="plain-list">
              {action.commands.map((c) => (
                <li key={c} className="mono">
                  {c.replaceAll('{scheme}', ACTIVE_PLAN_LABEL)}
                </li>
              ))}
            </ul>
            <p className="muted">
              Script <span className="mono">{action.script.file}</span> · SHA-256 <span className="mono">{action.script.sha256.slice(0, 16)}…</span>
            </p>
            <ScriptViewer actionId={action.id} />
          </div>

          <div className="rec-block">
            <h4>Como o resultado é conferido</h4>
            <ul className="plain-list">
              {action.measured.map((m) => (
                <li key={m}>
                  <strong>Medido:</strong> {m}
                </li>
              ))}
              {action.notMeasured.map((m) => (
                <li key={m}>
                  <strong>Não medido pelo Mago:</strong> {m}
                </li>
              ))}
            </ul>
          </div>

          <div className="rec-block">
            <h4>Fontes oficiais</h4>
            <ul className="rec-sources">
              {r.sources.map((s) => (
                <li key={s.id}>
                  <span className="muted">{s.publisher}:</span> <ExternalLink url={s.url}>{s.title}</ExternalLink>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </article>
  );
}

export function Execution() {
  const navigate = useNavigate();
  const { scan, loaded, running: scanning, start: startScan } = useScan();
  const exec = useExec();
  const play = usePlay();
  const [preview, setPreview] = useState<ExecutionPreview | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [loading, setLoading] = useState(true);
  const [approved, setApproved] = useState<ReadonlySet<string>>(new Set());
  const [restorePoint, setRestorePoint] = useState(true);
  const [dryRun, setDryRun] = useState(false);
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  const dialog = useRef<HTMLDialogElement>(null);

  const showingRun = exec.run !== null;

  // Ao abrir a página, um resultado antigo não fica no lugar da lista: ele continua no Relatório e no Histórico.
  const cleared = useRef(false);
  useEffect(() => {
    if (cleared.current) return;
    cleared.current = true;
    if (exec.run && exec.run.status !== 'running') exec.dismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await call('exec:preview');
    if (result.ok) {
      setPreview(result.data);
      setError(null);
      // Só continua aprovado o que ainda é aplicável.
      setApproved((prev) => new Set(result.data.items.filter((i) => i.check?.applicable && prev.has(i.recommendation.id)).map((i) => i.recommendation.id)));
    } else {
      setPreview(null);
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!loaded || exec.running) return;
    void load();
  }, [loaded, scan?.id, exec.finishedCount, exec.running, load]);

  const items = preview?.items ?? [];
  const selected = useMemo(() => items.filter((i) => approved.has(i.recommendation.id)), [items, approved]);
  const irreversible = selected.filter((i) => i.action.irreversible);
  const reversible = selected.filter((i) => !i.action.irreversible);
  // Ações cujo risco depende de como a pessoa usa o PC (ex.: serviços do Xbox) pedem uma confirmação própria, que a chave "caution:" guarda.
  const cautious = selected.filter((i) => i.action.caution !== null);
  const cautionKey = (id: string) => `caution:${id}`;
  const restoreUseful = reversible.length > 0;
  const restoreForced = selected.some((i) => i.action.restorePointRequired);
  const restoreEffective = (restorePoint || restoreForced) && restoreUseful;
  // Pedidos de permissão do Windows: um por etapa que exige administrador (o ponto de restauração também conta).
  const adminPrompts = selected.filter((i) => i.action.requiresAdmin).length + (restoreEffective ? 1 : 0);
  const elevatedAlready = preview?.isElevated === true;
  const applicableCount = items.filter((i) => i.check?.applicable).length;

  const toggle = (id: string) =>
    setApproved((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const openConfirm = () => {
    setConfirmed(new Set());
    dialog.current?.showModal();
  };

  const run = async () => {
    dialog.current?.close();
    await exec.start({
      items: selected.map((i) => ({
        recommendationId: i.recommendation.id,
        confirmIrreversible: i.action.irreversible && confirmed.has(i.recommendation.id),
        confirmCaution: i.action.caution !== null && confirmed.has(cautionKey(i.recommendation.id))
      })),
      // A escolha da pessoa, não a derivada: se só há limpeza, o executor registra "não necessário" e explica o motivo.
      restorePoint: restorePoint || restoreForced,
      dryRun
    });
  };

  const allIrreversibleConfirmed = dryRun || (irreversible.every((i) => confirmed.has(i.recommendation.id)) && cautious.every((i) => confirmed.has(cautionKey(i.recommendation.id))));
  const toggleConfirmed = (id: string) =>
    setConfirmed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const run1 = exec.run;
  const finished = run1 !== null && run1.status !== 'running';
  const anyApplied = run1?.changes.some((c) => c.status === 'applied') ?? false;

  return (
    <div className="page">
      <PageHeader
        title="Execução"
        subtitle="Aprove as alterações uma a uma e execute só o que você marcou."
        actions={
          <Link className="btn btn-secondary btn-sm" to="/app/historico">
            Histórico
          </Link>
        }
      />

      {showingRun && run1 ? (
        <>
          {run1.status === 'running' ? (
            <Alert variant="info" role="status">
              <strong>Executando.</strong>{' '}
              {exec.cancelRequested
                ? 'Cancelamento pedido: a etapa em andamento termina e é conferida; as seguintes não começam.'
                : 'Se o Windows pedir permissão de administrador, a janela dele aparece por cima do Mago. Você pode recusar.'}
              <div className="row spaced">
                <button type="button" className="btn btn-secondary btn-sm" disabled={exec.cancelRequested} onClick={() => void exec.cancel()}>
                  {exec.cancelRequested ? 'Cancelamento pedido' : 'Cancelar as etapas que ainda não começaram'}
                </button>
              </div>
            </Alert>
          ) : null}
          <RunView run={run1} />
          {finished ? (
            <div className="row">
              <Link className="btn btn-primary" to={`/app/relatorio/${run1.id}`}>
                Abrir o relatório
              </Link>
              {anyApplied ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={scanning}
                  onClick={() => {
                    exec.dismiss();
                    navigate('/app/diagnostico');
                    void startScan();
                  }}
                >
                  Analisar de novo para confirmar
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost" onClick={exec.dismiss}>
                Voltar às alterações
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <>
          {exec.error ? <Alert variant="danger">{exec.error}</Alert> : null}

          <Alert variant="info">
            Nada é executado sem o seu ▶ ou a sua aprovação aqui. Para cada alteração aprovada, o Mago lê o Windows de novo, pula o que já não faz sentido, aplica,
            confere com uma nova leitura e desfaz sozinho se a conferência não bater. O ▶ do cartão executa só aquela alteração; o ▶ de baixo, todas as aplicáveis.
          </Alert>

          {!loaded || loading ? (
            <section className="card" role="status">
              Lendo o estado atual do Windows…
            </section>
          ) : error ? (
            <section className="card noscan">
              <h3>
                {error.code === 'NO_SCAN'
                  ? 'Ainda não há uma análise deste computador'
                  : error.code === 'STALE_SCAN'
                    ? 'A análise é de uma versão anterior'
                    : 'Não foi possível preparar a execução'}
              </h3>
              <p>{error.message}</p>
              {error.code === 'NO_SCAN' || error.code === 'STALE_SCAN' ? (
                <div className="spaced">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={scanning}
                    onClick={() => {
                      navigate('/app/diagnostico');
                      void startScan();
                    }}
                  >
                    {scan ? 'Analisar de novo' : 'Analisar este computador'}
                  </button>
                </div>
              ) : null}
            </section>
          ) : items.length === 0 ? (
            <section className="card" data-testid="exec-empty">
              <h3>Nenhuma alteração automática a executar</h3>
              <p>
                Com o perfil e o nível escolhidos, as recomendações para o seu computador não incluem nenhuma alteração que o Mago
                aplique sozinho. As recomendações manuais ficam na página Recomendações.
              </p>
              <div className="row spaced">
                <Link className="btn btn-secondary btn-sm" to="/app/recomendacoes">
                  Ver as recomendações
                </Link>
                <Link className="btn btn-ghost btn-sm" to="/app/objetivo">
                  Perfil e nível
                </Link>
              </div>
            </section>
          ) : (
            <>
              <section className="stack" aria-label="Alterações automáticas">
                <h2 className="cat-title">
                  Alterações automáticas <span className="muted">({items.length})</span>
                </h2>
                {applicableCount === 0 ? (
                  <Alert variant="warn" role="status">
                    O Windows já está como as recomendações pedem, ou mudou desde a análise: nenhuma alteração é aplicável agora.
                    Faça uma nova análise se quiser atualizar o plano.
                  </Alert>
                ) : null}
                {items.map((item) => (
                  <ExecItemCard
                    key={item.recommendation.id}
                    item={item}
                    approved={approved.has(item.recommendation.id)}
                    onToggle={() => toggle(item.recommendation.id)}
                    disabled={preview?.busy === true}
                  />
                ))}
              </section>

              <section className="card exec-options">
                <h3>Antes de executar</h3>
                <label className="toggle">
                  <input type="checkbox" checked={restoreEffective} disabled={!restoreUseful || restoreForced} onChange={(e) => setRestorePoint(e.target.checked)} />
                  <span>
                    Criar um ponto de restauração do Windows antes
                    <span className="hint">
                      {restoreUseful
                        ? ` O Windows cria no máximo um por dia e a Proteção do Sistema precisa estar ligada. Se não for possível criar, o Mago para antes de alterar qualquer coisa e explica por quê.${restoreForced ? ' Para estas alterações o ponto de restauração é obrigatório.' : ''}`
                        : ' Só há limpeza de arquivos aprovada: a Restauração do Sistema não recupera arquivos apagados, então não é necessária.'}
                    </span>
                  </span>
                </label>
                <label className="toggle">
                  <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
                  <span>
                    Apenas simular
                    <span className="hint"> O Mago lê o Windows e mostra os comandos exatos que executaria, sem alterar nada.</span>
                  </span>
                </label>
                <p className="muted">
                  As alterações que o Mago pode desfazer têm o valor anterior guardado. O ponto de restauração é um complemento, não
                  a única proteção.
                </p>
                {preview?.busy ? <Alert variant="warn">Há uma análise ou outra operação em andamento. Espere terminar.</Alert> : null}
                <div className="row">
                  <button type="button" className="btn btn-primary" disabled={selected.length === 0 || preview?.busy === true || exec.running} onClick={openConfirm}>
                    {selected.length === 0 ? 'Aprove ao menos uma alteração' : `${dryRun ? 'Revisar e simular' : 'Revisar e executar'} (${selected.length})`}
                  </button>
                  {selected.length === 0 ? null : <span className="muted">{selected.length === 1 ? '1 alteração aprovada' : `${selected.length} alterações aprovadas`}</span>}
                </div>
                {applicableCount > 0 ? (
                  <div className="row spaced">
                    <PlayButton
                      label={applicableCount === 1 ? 'Executar a aplicável' : `Executar todas as aplicáveis (${applicableCount})`}
                      disabled={preview?.busy === true || exec.running}
                      onClick={() => play.open({ ids: 'all', title: 'Executar as alterações aplicáveis' })}
                      data-testid="exec-play-all"
                    />
                    <span className="muted">Abre a mesma confirmação: o Mago lê o Windows de novo e mostra o que vai mudar antes de executar.</span>
                  </div>
                ) : null}
              </section>
            </>
          )}
        </>
      )}

      <dialog ref={dialog} className="confirm-dialog" aria-labelledby="confirm-title" data-testid="confirm-dialog">
        <h2 id="confirm-title">{dryRun ? 'Simular' : 'Confirmar'} {selected.length === 1 ? '1 alteração' : `${selected.length} alterações`}</h2>
        <ul className="confirm-list">
          {selected.map((i) => (
            <li key={i.recommendation.id}>
              <strong>{i.recommendation.title}</strong>{' '}
              {i.action.irreversible ? <Pill tone="warn">Não pode ser desfeita</Pill> : <Pill tone="ok">Pode ser desfeita</Pill>}
            </li>
          ))}
        </ul>
        <ul className="plain-list">
          {dryRun ? (
            <li>
              <strong>Simulação:</strong> nada será alterado. Você verá os comandos exatos que seriam executados.
            </li>
          ) : (
            <>
              <li>Cada alteração é lida, aplicada e conferida depois. Se a conferência não bater, ela é desfeita automaticamente.</li>
              <li>
                {restoreEffective
                  ? 'Será criado um ponto de restauração antes (o Windows limita a um por dia).'
                  : 'Nenhum ponto de restauração será criado.'}
              </li>
              {adminPrompts > 0 && !elevatedAlready ? (
                <li>
                  O Windows vai pedir a sua permissão de administrador (no máximo {adminPrompts} {adminPrompts === 1 ? 'vez' : 'vezes'}). A
                  janela é do próprio Windows; recusar é seguro e nada é alterado nessa etapa.
                </li>
              ) : null}
            </>
          )}
        </ul>
        {!dryRun
          ? irreversible.map((i) => (
              <label className="confirm-irreversible" key={i.recommendation.id}>
                <input type="checkbox" checked={confirmed.has(i.recommendation.id)} onChange={() => toggleConfirmed(i.recommendation.id)} />
                <span>
                  Confirmo: <strong>{i.recommendation.title}</strong> apaga arquivos definitivamente ({i.check?.reason ?? 'conforme a leitura acima'}) e{' '}
                  <strong>não pode ser desfeita</strong>.
                </span>
              </label>
            ))
          : null}
        {!dryRun
          ? cautious.map((i) => (
              <label className="confirm-irreversible confirm-caution" key={`caution-${i.recommendation.id}`}>
                <input type="checkbox" checked={confirmed.has(cautionKey(i.recommendation.id))} onChange={() => toggleConfirmed(cautionKey(i.recommendation.id))} data-testid="exec-confirm-caution" data-rule={i.recommendation.ruleId} />
                <span>{i.action.caution}</span>
              </label>
            ))
          : null}
        <div className="row confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={() => dialog.current?.close()}>
            Voltar
          </button>
          <button
            type="button"
            className={irreversible.length > 0 && !dryRun ? 'btn btn-danger' : 'btn btn-primary'}
            disabled={!allIrreversibleConfirmed || exec.running}
            onClick={() => void run()}
          >
            {dryRun ? 'Simular agora' : irreversible.length > 0 ? 'Aplicar e apagar definitivamente' : 'Executar agora'}
          </button>
        </div>
      </dialog>
    </div>
  );
}
