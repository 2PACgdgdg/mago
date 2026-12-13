import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { compareFps, type FpsResult, type FpsState } from '@shared/fps';
import { Alert, PageHeader, Pill, TextField, useCountdown } from '../../components/ui';
import { EASE_OUT, Segmented } from '../../components/motion';
import { PlayButton } from '../../components/PlayButton';
import { call } from '../../lib/api';
import { formatDateTime, plural } from '../../lib/format';

const fps1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const fps0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fps1.format(Math.abs(n))}%`;

const DURATIONS = [
  { id: '30', label: '30 s' },
  { id: '60', label: '1 min' },
  { id: '120', label: '2 min' }
] as const;
type Duration = (typeof DURATIONS)[number]['id'];
const DELAY = 10;

/**
 * Placar de FPS: mede o FPS de verdade (PresentMon) enquanto a pessoa joga e compara duas medições. A tela só manda o nome e
 * a duração; o programa, a pasta e os argumentos são do processo principal.
 */
export function FpsScore() {
  const [state, setState] = useState<FpsState | null>(null);
  const [label, setLabel] = useState('');
  const [labelError, setLabelError] = useState<string | undefined>();
  const [duration, setDuration] = useState<Duration>('60');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [last, setLast] = useState<FpsResult | null>(null);
  const pickedInit = useRef(false);

  useEffect(() => {
    let alive = true;
    void call('fps:state').then((r) => {
      if (!alive) return;
      if (r.ok) setState(r.data);
      else setError(r.error.message);
    });
    const off = window.mago?.on('fps:progress', (next) => setState(next));
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  const results = useMemo(() => state?.results ?? [], [state]);
  // Comparação: começa com as duas medições mais recentes (a mais antiga das duas é o "antes").
  useEffect(() => {
    if (pickedInit.current || results.length < 2) return;
    pickedInit.current = true;
    setPicked([results[1]!.id, results[0]!.id]);
  }, [results]);

  const busy = state !== null && state.phase !== 'idle';
  const remaining = useCountdown(busy ? state.until : null);
  const seconds = Math.ceil(remaining / 1000);

  async function measure() {
    const name = label.trim();
    if (!name) {
      setLabelError('Dê um nome à medição (ex.: Antes de formatar).');
      return;
    }
    setLabelError(undefined);
    setError(null);
    setNote(null);
    setLast(null);
    const r = await call('fps:measure', { label: name, seconds: Number(duration), delay: DELAY });
    const fresh = await call('fps:state');
    if (fresh.ok) setState(fresh.data);
    if (!r.ok) {
      setError(r.error.message);
      return;
    }
    setLast(r.data);
    setLabel('');
    // a medição nova entra na comparação, ao lado da mais recente antes dela
    setPicked((prev) => [prev.at(-1) ?? results[0]?.id, r.data.id].filter((id): id is string => Boolean(id)));
  }

  async function remove(id: string) {
    if (confirmDelete !== id) {
      setConfirmDelete(id);
      return;
    }
    setConfirmDelete(null);
    const r = await call('fps:delete', { id });
    if (!r.ok) return setError(r.error.message);
    setState(r.data);
    setPicked((prev) => prev.filter((p) => p !== id));
    if (last?.id === id) setLast(null);
  }

  async function exportFile() {
    setError(null);
    const r = await call('fps:export');
    if (!r.ok) return setError(r.error.message);
    setNote(r.data.saved ? `Placar salvo em ${r.data.path}. Guarde junto com o backup.` : null);
  }

  async function importFile() {
    setError(null);
    const r = await call('fps:import');
    if (!r.ok) return setError(r.error.message);
    setState(r.data.state);
    setNote(r.data.added > 0 ? `${plural(r.data.added, 'medição entrou', 'medições entraram')} no placar.` : 'Nenhuma medição nova nesse arquivo.');
  }

  const toggle = (id: string) =>
    setPicked((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id].slice(-2)));

  const pair = useMemo(() => {
    const chosen = results.filter((r) => picked.includes(r.id)).sort((a, b) => a.at - b.at);
    return chosen.length === 2 ? { before: chosen[0]!, after: chosen[1]! } : null;
  }, [results, picked]);
  const cmp = pair ? compareFps(pair.before, pair.after) : null;

  const status =
    state?.phase === 'downloading'
      ? 'Baixando o PresentMon do GitHub da Intel e conferindo o SHA-256…'
      : state?.phase === 'waiting'
        ? `Volte para o jogo. A medição começa em ${seconds} s.`
        : state?.phase === 'measuring'
          ? `Medindo… faltam ${seconds} s. Continue jogando.`
          : state?.phase === 'processing'
            ? 'Calculando o resultado…'
            : null;

  return (
    <div className="page tool-page" data-testid="fps-page">
      <PageHeader
        title="Placar de FPS"
        subtitle="Mede o FPS enquanto você joga e compara uma medição com outra. Quem mede é o PresentMon, da Intel, que só lê os quadros: nada muda no Windows nem no jogo."
      />

      {error ? <Alert variant="danger">{error}</Alert> : null}

      <section className="fps-measure" aria-labelledby="fps-new">
        <h2 id="fps-new">Nova medição</h2>
        <div className="fps-form">
          <TextField
            label="Nome"
            placeholder="Antes de formatar"
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
            error={labelError}
            disabled={busy}
            data-testid="fps-label"
          />
          <div className="fps-duration">
            <span className="fps-duration-label" id="fps-duration-label">
              Duração
            </span>
            <Segmented id="fps-duration" label="Duração da medição" value={duration} options={DURATIONS} onChange={setDuration} />
          </div>
        </div>
        <ol className="fps-how">
          <li>Abra o jogo e deixe numa cena que dá para repetir (o mesmo mapa ou o mesmo trecho).</li>
          <li>Volte aqui e aperte Medir. O Windows pede permissão de administrador: o PresentMon precisa dela para ler os quadros.</li>
          <li>Você tem {DELAY} segundos para voltar ao jogo. Jogue até o fim da contagem; o resultado aparece aqui.</li>
        </ol>
        <div className="row">
          <PlayButton
            size="lg"
            label={busy ? 'Medindo…' : 'Medir'}
            onClick={() => void measure()}
            disabled={busy || state === null}
            data-testid="fps-measure"
          />
          {state && !state.presentMonReady && !busy ? <span className="muted">Na primeira vez, o Mago baixa o PresentMon (cerca de 1 MB).</span> : null}
        </div>
        {status ? (
          <p className="fps-status" role="status" data-testid="fps-status" data-phase={state?.phase}>
            {status}
          </p>
        ) : null}
      </section>

      <AnimatePresence>
        {last ? (
          <motion.p
            key={last.id}
            className="tool-big fps-last"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
            aria-live="polite"
            data-testid="fps-last"
          >
            <strong className="num">{fps0.format(last.avgFps)} FPS</strong> de média em {last.app}, com 1% baixo de <span className="num">{fps0.format(last.low1Fps)}</span>.
          </motion.p>
        ) : null}
      </AnimatePresence>

      {pair && cmp ? (
        <section className="fps-compare" aria-labelledby="fps-cmp" data-testid="fps-compare">
          <h2 id="fps-cmp">
            {pair.before.label} <span className="muted">e</span> {pair.after.label}
          </h2>
          <dl className="fps-cmp-grid">
            <Metric name="FPS médio" before={pair.before.avgFps} after={pair.after.avgFps} pct={cmp.avgPct} />
            <Metric name="1% baixo" before={pair.before.low1Fps} after={pair.after.low1Fps} pct={cmp.low1Pct} />
            <Metric name="0,1% baixo" before={pair.before.low01Fps} after={pair.after.low01Fps} pct={pair.before.low01Fps > 0 ? Math.round(((pair.after.low01Fps - pair.before.low01Fps) / pair.before.low01Fps) * 1000) / 10 : 0} />
          </dl>
          {!cmp.sameApp ? (
            <Alert variant="warn">
              As duas medições são de programas diferentes ({pair.before.app} e {pair.after.app}). Só vale comparar o mesmo jogo.
            </Alert>
          ) : !cmp.meaningful ? (
            <p className="muted">A diferença está dentro da variação normal entre duas medições (até uns 3%). Na prática, ficou igual.</p>
          ) : (
            <p className="muted">Vale se as duas foram na mesma cena, com as mesmas configurações gráficas e a mesma resolução.</p>
          )}
        </section>
      ) : results.length === 1 ? (
        <p className="muted">Faça outra medição para comparar com esta.</p>
      ) : null}

      {results.length > 0 ? (
        <section className="tool-group" aria-labelledby="fps-list">
          <header className="tool-group-head">
            <h2 id="fps-list">Medições</h2>
            <p className="muted">Marque duas para comparar. O 1% baixo mostra os piores quadros: é ele que dá a sensação de travada.</p>
          </header>
          <ul className="tool-rows">
            {results.map((r) => (
              <li key={r.id} className="tool-row" data-testid="fps-row" data-id={r.id}>
                <label className="tool-row-main">
                  <input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`Comparar ${r.label}`} />
                  <span>
                    <span className="tool-row-title">{r.label}</span>
                    <span className="tool-row-sub">
                      {formatDateTime(r.at)}, {r.app}, {fps0.format(r.seconds)} s
                    </span>
                  </span>
                </label>
                <span className="tool-row-meta num fps-avg">{fps0.format(r.avgFps)} FPS</span>
                <span className="tool-row-meta num">1% baixo {fps0.format(r.low1Fps)}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void remove(r.id)} onBlur={() => setConfirmDelete(null)} data-testid="fps-delete">
                  {confirmDelete === r.id ? 'Apagar mesmo?' : 'Apagar'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : state ? (
        <p className="muted" data-testid="fps-empty">
          Ainda não há medições. Se você vai formatar o PC, meça agora: é o seu ponto de partida.
        </p>
      ) : null}

      <section className="tool-group" aria-labelledby="fps-file">
        <header className="tool-group-head">
          <h2 id="fps-file">Levar o placar</h2>
          <p className="muted">Vai formatar? Salve o placar num arquivo junto com o backup e abra de novo no Mago depois do Windows novo.</p>
        </header>
        <div className="row">
          <button type="button" className="btn btn-secondary" onClick={() => void exportFile()} disabled={results.length === 0} data-testid="fps-export">
            Salvar placar
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void importFile()} disabled={busy} data-testid="fps-import">
            Abrir placar salvo
          </button>
        </div>
        {note ? (
          <p className="muted" role="status">
            {note}
          </p>
        ) : null}
      </section>
    </div>
  );
}

function Metric({ name, before, after, pct }: { name: string; before: number; after: number; pct: number }) {
  const tone = Math.abs(pct) <= 3 ? 'same' : pct > 0 ? 'up' : 'down';
  return (
    <div className="fps-metric" data-tone={tone}>
      <dt>{name}</dt>
      <dd>
        <span className="num fps-before">{fps0.format(before)}</span>
        <span className="fps-arrow" aria-hidden="true">
          →
        </span>
        <span className="sr-only">depois</span>
        <span className="num fps-after">{fps0.format(after)}</span>
        <Pill tone={tone === 'up' ? 'ok' : tone === 'down' ? 'warn' : 'muted'}>{signed(pct)}</Pill>
      </dd>
    </div>
  );
}
