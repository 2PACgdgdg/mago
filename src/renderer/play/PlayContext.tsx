import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ExecutionItem, ExecutionPreview } from '@shared/optimization';
import type { AppError } from '@shared/result';
import { PlayButton } from '../components/PlayButton';
import { Alert, Pill } from '../components/ui';
import { useExec } from '../exec/ExecContext';
import { formatStateValue, RunView } from '../exec/RunView';
import { call } from '../lib/api';
import { useScan } from '../scan/ScanContext';

export interface PlayRequest {
  /** As alterações automáticas a executar (ids das recomendações), ou 'all' para todas as do plano atual. */
  ids: readonly string[] | 'all';
  /** Texto da janela quando é mais de uma alteração (ex.: "Otimizar agora"). */
  title?: string;
}

interface PlayContextValue {
  /** Abre a janela do ▶: lê o estado do Windows agora, mostra o que vai mudar e só executa depois do clique em "Executar agora". */
  open: (request: PlayRequest) => void;
  close: () => void;
  isOpen: boolean;
}

const PlayContext = createContext<PlayContextValue | null>(null);

export function usePlay(): PlayContextValue {
  const ctx = useContext(PlayContext);
  if (!ctx) throw new Error('usePlay precisa estar dentro de <PlayProvider>.');
  return ctx;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

function ItemRow({ item, skipped }: { item: ExecutionItem; skipped: boolean }) {
  const { recommendation: r, action, check } = item;
  return (
    <li className="play-item" data-testid="play-item" data-rule={r.ruleId} data-action={action.id} data-applicable={String(!skipped)}>
      <div className="play-item-head">
        <strong>{r.title}</strong>
        <span className="rec-meta">
          {action.irreversible ? <Pill tone="warn">Não pode ser desfeita</Pill> : <Pill tone="ok">Pode ser desfeita</Pill>}
          {action.requiresAdmin ? <Pill tone="muted">Pede administrador</Pill> : null}
        </span>
      </div>
      {check ? (
        <>
          <p className="play-reason" data-applicable={String(check.applicable)}>
            <strong>{check.applicable ? 'Vai mudar.' : 'Não será aplicada.'}</strong> {check.reason}
          </p>
          {check.applicable && check.preview.length > 0 ? (
            <ul className="plain-list play-preview">
              {check.preview.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
          {check.state.length > 0 ? (
            <dl className="kv play-state">
              {check.state.map((s) => (
                <div className="kv-row" key={s.label}>
                  <dt>{s.label}</dt>
                  <dd>{formatStateValue(s)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </>
      ) : (
        <p className="play-reason" data-applicable="false">
          <strong>Não foi possível ler o Windows.</strong> {item.checkError}
        </p>
      )}
    </li>
  );
}

function PlayDialog({ request, onClose }: { request: PlayRequest; onClose: () => void }) {
  const exec = useExec();
  const { scan, running: scanning, start: startScan } = useScan();
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<ExecutionPreview | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [loading, setLoading] = useState(true);
  const [restorePoint, setRestorePoint] = useState(true);
  const [dryRun, setDryRun] = useState(false);
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(new Set());
  const [started, setStarted] = useState(false);

  // Abre como janela modal e, no mesmo passo, descarta o resultado antigo (ele continua no Relatório e no Histórico).
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    if (exec.run && exec.run.status !== 'running') exec.dismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Lê o estado real do Windows agora (somente leitura): é o que decide se cada ação ainda faz sentido.
  useEffect(() => {
    let alive = true;
    setLoading(true);
    void call('exec:preview').then((result) => {
      if (!alive) return;
      if (result.ok) {
        setPreview(result.data);
        setError(null);
      } else {
        setPreview(null);
        setError(result.error);
      }
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [request]);

  const items = useMemo(() => {
    const all = preview?.items ?? [];
    return request.ids === 'all' ? all : all.filter((i) => request.ids.includes(i.recommendation.id));
  }, [preview, request]);
  const runnable = items.filter((i) => i.check?.applicable === true);
  const skipped = items.filter((i) => i.check?.applicable !== true);
  const irreversible = runnable.filter((i) => i.action.irreversible);
  const reversible = runnable.filter((i) => !i.action.irreversible);
  // Ações cujo risco depende de como a pessoa usa o PC (ex.: serviços do Xbox) pedem uma confirmação própria, que a chave "caution:" guarda.
  const cautious = runnable.filter((i) => i.action.caution !== null);
  const cautionKey = (id: string) => `caution:${id}`;
  const restoreUseful = reversible.length > 0;
  const restoreForced = runnable.some((i) => i.action.restorePointRequired);
  const restoreEffective = (restorePoint || restoreForced) && restoreUseful;
  const adminPrompts = runnable.filter((i) => i.action.requiresAdmin).length + (restoreEffective && !dryRun ? 1 : 0);
  const allConfirmed = dryRun || (irreversible.every((i) => confirmed.has(i.recommendation.id)) && cautious.every((i) => confirmed.has(cautionKey(i.recommendation.id))));
  const busy = preview?.busy === true;

  const run = exec.run;
  const showingRun = started && run !== null;
  const finished = run !== null && run.status !== 'running';
  const anyApplied = run?.changes.some((c) => c.status === 'applied') ?? false;

  const toggleConfirmed = (id: string) =>
    setConfirmed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function execute() {
    setStarted(true);
    await exec.start({
      items: runnable.map((i) => ({
        recommendationId: i.recommendation.id,
        confirmIrreversible: i.action.irreversible && confirmed.has(i.recommendation.id),
        confirmCaution: i.action.caution !== null && confirmed.has(cautionKey(i.recommendation.id))
      })),
      restorePoint: restorePoint || restoreForced,
      dryRun
    });
  }

  function close() {
    if (exec.running) return; // uma execução em andamento não é interrompida por fechar a janela
    if (started) exec.dismiss();
    onClose();
  }

  const title = request.title ?? (items.length === 1 ? 'Executar esta alteração' : 'Executar as alterações automáticas');

  return (
    <dialog
      ref={dialog}
      className="confirm-dialog play-dialog"
      aria-labelledby="play-title"
      data-testid="play-dialog"
      onClose={close}
      onCancel={(event) => {
        if (exec.running) event.preventDefault();
      }}
    >
      <h2 id="play-title">{title}</h2>

      {showingRun && run ? (
        <div className="play-run" data-testid="play-run">
          {run.status === 'running' ? (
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
          <RunView run={run} />
          {finished ? (
            <div className="row confirm-actions">
              <Link className="btn btn-primary" to={`/app/relatorio/${run.id}`} onClick={close}>
                Abrir o relatório
              </Link>
              {anyApplied ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={scanning}
                  onClick={() => {
                    close();
                    navigate('/app/diagnostico');
                    void startScan();
                  }}
                >
                  Analisar de novo para confirmar
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost" onClick={close} data-testid="play-close">
                Fechar
              </button>
            </div>
          ) : null}
        </div>
      ) : started && exec.error ? (
        <>
          <Alert variant="danger">
            <span data-testid="play-start-error">{exec.error}</span>
          </Alert>
          <div className="row confirm-actions">
            <button type="button" className="btn btn-secondary" onClick={close}>
              Fechar
            </button>
          </div>
        </>
      ) : started ? (
        <p role="status" data-testid="play-starting">
          Iniciando…
        </p>
      ) : loading ? (
        <p role="status" data-testid="play-loading">
          Lendo o estado atual do Windows…
        </p>
      ) : error ? (
        <>
          <Alert variant={error.code === 'NO_SCAN' || error.code === 'STALE_SCAN' ? 'info' : 'danger'}>
            <span data-testid="play-error">{error.message}</span>
          </Alert>
          <div className="row confirm-actions">
            <button type="button" className="btn btn-secondary" onClick={close}>
              Fechar
            </button>
            {error.code === 'NO_SCAN' || error.code === 'STALE_SCAN' ? (
              <PlayButton
                label={scan ? 'Analisar de novo' : 'Analisar este computador'}
                disabled={scanning}
                onClick={() => {
                  close();
                  navigate('/app/diagnostico');
                  void startScan();
                }}
              />
            ) : null}
          </div>
        </>
      ) : (
        <>
          {items.length === 0 ? (
            <Alert variant="warn" role="status">
              <span data-testid="play-none">Essa alteração não faz mais parte do plano atual. Atualize a página ou analise de novo.</span>
            </Alert>
          ) : (
            <>
              <p className="muted">
                Lido do Windows agora, antes de você decidir. Só o que aparece como &ldquo;Vai mudar&rdquo; é executado; cada alteração é conferida por uma nova leitura e,
                se a conferência não bater, é desfeita sozinha.
              </p>
              <ul className="play-items" data-testid="play-items">
                {runnable.map((i) => (
                  <ItemRow key={i.recommendation.id} item={i} skipped={false} />
                ))}
                {skipped.map((i) => (
                  <ItemRow key={i.recommendation.id} item={i} skipped />
                ))}
              </ul>

              {runnable.length === 0 ? (
                <Alert variant="ok" role="status">
                  <span data-testid="play-nothing">O Windows já está como a recomendação pede (ou mudou desde a análise): não há nada a executar agora.</span>
                </Alert>
              ) : (
                <>
                  <div className="play-options">
                    <label className="toggle">
                      <input
                        type="checkbox"
                        checked={restoreEffective}
                        disabled={!restoreUseful || dryRun || restoreForced}
                        onChange={(e) => setRestorePoint(e.target.checked)}
                        data-testid="play-restore"
                      />
                      <span>
                        Criar um ponto de restauração do Windows antes
                        <span className="hint">
                          {restoreUseful
                            ? ` O Windows cria no máximo um por dia e a Proteção do Sistema precisa estar ligada. Se não for possível criar, o Mago para antes de alterar qualquer coisa e explica por quê.${restoreForced ? ' Para estas alterações o ponto de restauração é obrigatório.' : ''}`
                            : ' Só há limpeza de arquivos: a Restauração do Sistema não recupera arquivos apagados, então não é necessária.'}
                        </span>
                      </span>
                    </label>
                    <label className="toggle">
                      <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} data-testid="play-dry" />
                      <span>
                        Só simular
                        <span className="hint"> O Mago lê o Windows e mostra os comandos exatos que executaria, sem alterar nada.</span>
                      </span>
                    </label>
                  </div>

                  {!dryRun && adminPrompts > 0 && preview?.isElevated !== true ? (
                    <p className="muted" data-testid="play-admin">
                      O Windows vai pedir a sua permissão de administrador (no máximo {plural(adminPrompts, 'vez', 'vezes')}). A janela é do próprio Windows; recusar é seguro e nada é
                      alterado nessa etapa.
                    </p>
                  ) : null}

                  {!dryRun
                    ? irreversible.map((i) => (
                        <label className="confirm-irreversible" key={i.recommendation.id}>
                          <input
                            type="checkbox"
                            checked={confirmed.has(i.recommendation.id)}
                            onChange={() => toggleConfirmed(i.recommendation.id)}
                            data-testid="play-confirm-irreversible"
                            data-rule={i.recommendation.ruleId}
                          />
                          <span>
                            Confirmo: <strong>{i.recommendation.title}</strong> apaga definitivamente ({i.check?.reason ?? 'conforme a leitura acima'}) e <strong>não pode ser desfeita</strong>.
                          </span>
                        </label>
                      ))
                    : null}

                  {!dryRun
                    ? cautious.map((i) => (
                        <label className="confirm-irreversible confirm-caution" key={`caution-${i.recommendation.id}`}>
                          <input
                            type="checkbox"
                            checked={confirmed.has(cautionKey(i.recommendation.id))}
                            onChange={() => toggleConfirmed(cautionKey(i.recommendation.id))}
                            data-testid="play-confirm-caution"
                            data-rule={i.recommendation.ruleId}
                          />
                          <span>{i.action.caution}</span>
                        </label>
                      ))
                    : null}
                </>
              )}

              {busy ? <Alert variant="warn">Há uma análise ou outra operação em andamento. Espere terminar.</Alert> : null}
            </>
          )}

          <div className="row confirm-actions">
            <button type="button" className="btn btn-secondary" onClick={close} data-testid="play-cancel">
              {runnable.length === 0 ? 'Fechar' : 'Cancelar'}
            </button>
            {runnable.length > 0 ? (
              <PlayButton
                size="lg"
                label={dryRun ? `Simular (${runnable.length})` : irreversible.length > 0 ? `Executar agora (${runnable.length}) e apagar` : `Executar agora (${runnable.length})`}
                disabled={!allConfirmed || busy || exec.running}
                onClick={() => void execute()}
                data-testid="play-go"
              />
            ) : null}
          </div>
        </>
      )}
    </dialog>
  );
}

/**
 * Guarda a janela do ▶ para todas as páginas do app logado. Qualquer botão ▶ chama `usePlay().open(...)`; a janela lê o Windows,
 * mostra o que vai mudar e executa pelo mesmo caminho da página Execução (catálogo fixo de ações, conferência por nova leitura).
 */
export function PlayProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<PlayRequest | null>(null);
  const open = useCallback((next: PlayRequest) => setRequest(next), []);
  const close = useCallback(() => setRequest(null), []);
  const value = useMemo(() => ({ open, close, isOpen: request !== null }), [open, close, request]);
  return (
    <PlayContext.Provider value={value}>
      {children}
      {request ? <PlayDialog key={JSON.stringify(request)} request={request} onClose={close} /> : null}
    </PlayContext.Provider>
  );
}
