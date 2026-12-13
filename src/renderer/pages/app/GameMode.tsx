import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BOOST_CATEGORIES, BOOST_STATUS_LABEL, type BoostResult, type BoostScan, type RunningBoostApp } from '@shared/game-boost';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { CountUp, EASE_OUT, RevealItem, RevealList } from '../../components/motion';
import { call } from '../../lib/api';
import { formatBytes, plural } from '../../lib/format';
import { PlayButton } from '../../components/PlayButton';

type Phase = 'idle' | 'loading' | 'ready' | 'closing' | 'done';

/**
 * Modo Jogo: fecha navegadores (com os processos secundários) e apps que pesam em segundo plano. Apps de conversa continuam
 * abertos. Nada fecha antes de a pessoa ver a lista e confirmar.
 */
export function GameMode() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [scan, setScan] = useState<BoostScan | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<BoostResult | null>(null);
  const [reopenNote, setReopenNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    setPhase('loading');
    const r = await call('boost:scan');
    if (!r.ok) {
      setError(r.error.message);
      setPhase(scan ? 'ready' : 'idle');
      return;
    }
    setScan(r.data);
    setSelected(new Set(r.data.running.filter((a) => a.defaultOn).map((a) => a.id)));
    setConfirmed(false);
    setPhase('ready');
  }

  async function close() {
    if (!scan) return;
    setError(null);
    setPhase('closing');
    const r = await call('boost:close', { appIds: [...selected], confirm: true });
    if (!r.ok) {
      setError(r.error.message);
      setPhase('ready');
      return;
    }
    setResult(r.data);
    setReopenNote(null);
    setPhase('done');
  }

  async function reopen() {
    if (!result) return;
    const r = await call('boost:reopen', { appIds: result.reopenable.map((a) => a.id) });
    if (!r.ok) return setError(r.error.message);
    setReopenNote(
      [r.data.reopened.length ? `Reaberto: ${r.data.reopened.join(', ')}.` : '', r.data.failed.length ? `Não reabriu: ${r.data.failed.join(', ')} (abra pelo menu Iniciar).` : '']
        .filter(Boolean)
        .join(' ')
    );
    setResult({ ...result, reopenable: result.reopenable.filter((a) => !r.data.reopened.includes(a.label)) });
  }

  const groups = useMemo(() => {
    const running = scan?.running ?? [];
    return BOOST_CATEGORIES.map((c) => ({ ...c, apps: running.filter((a) => a.category === c.id) })).filter((g) => g.apps.length > 0);
  }, [scan]);
  const chosen = scan?.running.filter((a) => selected.has(a.id)) ?? [];
  const chosenBytes = chosen.reduce((sum, a) => sum + a.memoryBytes, 0);
  const totalBytes = scan?.running.reduce((sum, a) => sum + a.memoryBytes, 0) ?? 0;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="page tool-page" data-testid="game-mode-page">
      <PageHeader
        title="Modo Jogo"
        subtitle="Fecha navegadores e apps que pesam em segundo plano, para o jogo ter o PC só para ele. Discord, TeamSpeak e outros apps de conversa continuam abertos."
      />

      {error ? <Alert variant="danger">{error}</Alert> : null}

      {phase === 'idle' || (phase === 'loading' && !scan) ? (
        <section className="tool-hero" aria-labelledby="gm-start">
          <h2 id="gm-start" className="sr-only">
            Começar
          </h2>
          <p className="tool-lede">Primeiro o Mago mostra o que está aberto. Nada fecha antes da sua confirmação.</p>
          <PlayButton size="lg" label={phase === 'loading' ? 'Lendo o que está aberto…' : 'Preparar o Modo Jogo'} onClick={() => void load()} disabled={phase === 'loading'} data-testid="gm-scan" />
        </section>
      ) : null}

      {scan && (phase === 'ready' || phase === 'closing' || (phase === 'loading' && scan)) ? (
        <>
          <section className="tool-summary" aria-live="polite">
            {scan.running.length === 0 ? (
              <p className="tool-big">Nada para fechar. O PC já está livre para o jogo.</p>
            ) : (
              <p className="tool-big">
                <span className="num">{plural(scan.running.length, 'app aberto usa', 'apps abertos usam')}</span> <strong className="num">{formatBytes(totalBytes)}</strong> de memória.
              </p>
            )}
            {scan.protectedRunning.length > 0 ? (
              <p className="muted" data-testid="gm-protected">
                Continuam abertos: {scan.protectedRunning.join(', ')}.
              </p>
            ) : null}
          </section>

          {groups.map((g) => (
            <section key={g.id} className="tool-group" aria-labelledby={`gm-${g.id}`}>
              <header className="tool-group-head">
                <h2 id={`gm-${g.id}`}>{g.label}</h2>
                <p className="muted">{g.why}</p>
              </header>
              <RevealList className="tool-rows">
                {g.apps.map((a: RunningBoostApp) => (
                  <RevealItem key={a.id} className="tool-row" data-testid="gm-app" data-id={a.id}>
                    <label className="tool-row-main">
                      <input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} disabled={phase === 'closing'} />
                      <span className="tool-row-title">{a.label}</span>
                    </label>
                    <span className="tool-row-meta num">{plural(a.processCount, 'processo', 'processos')}</span>
                    <span className="tool-row-meta num">{formatBytes(a.memoryBytes)}</span>
                    {!a.force ? <Pill tone="muted">fecha como um clique no X</Pill> : null}
                  </RevealItem>
                ))}
              </RevealList>
            </section>
          ))}

          {scan.running.length > 0 ? (
            <section className="tool-confirm">
              <Alert variant="warn">Salve o que estiver aberto antes. Os navegadores reabrem as abas na próxima vez, se a opção de continuar de onde parou estiver ligada neles.</Alert>
              <label className="check">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="gm-confirm" />
                <span>Salvei o que precisava.</span>
              </label>
              <div className="row">
                <PlayButton
                  label={phase === 'closing' ? 'Fechando…' : `Fechar ${plural(chosen.length, 'app', 'apps')} (${formatBytes(chosenBytes)})`}
                  disabled={!confirmed || selected.size === 0 || phase === 'closing'}
                  onClick={() => void close()}
                  data-testid="gm-close"
                />
                <button type="button" className="btn btn-ghost" onClick={() => void load()} disabled={phase === 'closing' || phase === 'loading'}>
                  Ler de novo
                </button>
              </div>
            </section>
          ) : (
            <div className="row">
              <button type="button" className="btn btn-ghost" onClick={() => void load()}>
                Ler de novo
              </button>
            </div>
          )}
        </>
      ) : null}

      <AnimatePresence>
        {phase === 'done' && result ? (
          <motion.section
            key="result"
            className="tool-result"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
            aria-live="polite"
            data-testid="gm-result"
          >
            <p className="tool-big">
              <CountUp value={result.freedBytes} format={formatBytes} className="num tool-freed" /> de memória liberados.
            </p>
            <p className="muted">É a memória que esses apps usavam antes de fechar. O Windows reaproveita aos poucos.</p>
            <ul className="tool-rows">
              {result.items.map((it) => (
                <li key={it.id} className="tool-row" data-testid="gm-result-item" data-status={it.status}>
                  <span className="tool-row-title">{it.label}</span>
                  <Pill tone={it.status === 'closed' ? 'ok' : it.status === 'not-running' ? 'muted' : 'warn'}>{BOOST_STATUS_LABEL[it.status]}</Pill>
                  {it.status !== 'closed' && it.status !== 'not-running' ? <span className="tool-row-note muted">{it.detail}</span> : null}
                </li>
              ))}
            </ul>
            {reopenNote ? <p className="muted">{reopenNote}</p> : null}
            <div className="row">
              {result.reopenable.length > 0 ? (
                <button type="button" className="btn btn-secondary" onClick={() => void reopen()} data-testid="gm-reopen">
                  Reabrir o que foi fechado
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost" onClick={() => void load()}>
                Ler de novo
              </button>
            </div>
          </motion.section>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
