import { useCallback, useEffect, useState } from 'react';
import { MEASUREMENT_DURATION_MS, type Measurement, type MeasurementComparison, type MonitorState } from '@shared/monitor';
import { Alert } from '../components/ui';
import { call } from '../lib/api';
import { formatDateTime } from '../lib/format';
import { formatDelta, formatSeconds, formatValue } from './format';

/** Os números que resumem uma medição na lista. */
function summaryOf(m: Measurement): Array<{ label: string; text: string }> {
  const pick = (key: string): number | undefined => m.metrics.find((x) => x.key === key)?.avg;
  const out: Array<{ label: string; text: string }> = [];
  const cpu = pick('cpu.usagePct');
  if (cpu !== undefined) out.push({ label: 'CPU', text: formatValue(cpu, '%') });
  const mem = pick('memory.usedPct');
  if (mem !== undefined) out.push({ label: 'Memória', text: formatValue(mem, '%') });
  // Com duas GPUs (integrada e dedicada), a que importa no resumo é a mais usada.
  const gpus = m.metrics.filter((x) => /^gpu:.+\.busyPct$/.test(x.key));
  const busiest = gpus.reduce<(typeof gpus)[number] | undefined>((a, b) => (a === undefined || b.avg > a.avg ? b : a), undefined);
  if (busiest) out.push({ label: gpus.length > 1 ? 'GPU (a mais usada)' : 'GPU', text: formatValue(busiest.avg, '%') });
  return out;
}

function ComparisonView({ result }: { result: MeasurementComparison }) {
  return (
    <section className="card compare" data-testid="comparison">
      <h3>
        Comparação: “{result.before.label}” → “{result.after.label}”
      </h3>
      <p className="muted">
        Antes: {formatDateTime(result.before.createdAt)} · Depois: {formatDateTime(result.after.createdAt)}. Os valores são as médias de cada janela.
      </p>

      <div className="table-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th>Leitura</th>
              <th>Antes</th>
              <th>Depois</th>
              <th>Variação</th>
            </tr>
          </thead>
          <tbody>
            {result.changes.map((c) => (
              <tr key={c.key} data-metric-row={c.key}>
                <td>{c.label}</td>
                <td>{formatValue(c.before, c.unit)}</td>
                <td>{formatValue(c.after, c.unit)}</td>
                <td className={c.delta === 0 ? '' : c.delta > 0 ? 'delta-up' : 'delta-down'}>{formatDelta(c.delta, c.unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {result.onlyInOne.length > 0 ? (
        <p className="muted" data-testid="compare-only-one">
          Lidas só em uma das duas medições (por isso não entram na tabela): {result.onlyInOne.map((o) => `${o.label} (${o.in === 'before' ? 'só antes' : 'só depois'})`).join('; ')}.
        </p>
      ) : null}

      <div className="rec-block" data-testid="compare-applied">
        <h4>O que o Mago aplicou entre as duas medições</h4>
        {result.appliedBetween.length === 0 ? (
          <p>Nenhuma otimização real do Mago (simulações não contam). Qualquer diferença veio de outra coisa.</p>
        ) : (
          <ul>
            {result.appliedBetween.map((r) => (
              <li key={r.runId}>
                {formatDateTime(r.startedAt)}: {r.titles.join('; ')}
              </li>
            ))}
          </ul>
        )}
      </div>

      <ul className="compare-caveats" data-testid="compare-caveats">
        {result.caveats.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </section>
  );
}

/** Medições de 30 s para comparar antes e depois, e a comparação entre duas delas. */
export function Measurements({ state, active }: { state: MonitorState | null; active: boolean }) {
  const [items, setItems] = useState<Measurement[]>([]);
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [comparison, setComparison] = useState<MeasurementComparison | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const lastId = state?.lastMeasurement?.id ?? null;
  const reload = useCallback(async () => {
    const result = await call('measurements:list');
    if (result.ok) setItems(result.data);
  }, []);
  useEffect(() => {
    void reload();
  }, [reload, lastId]);

  const measuring = state?.measuring ?? null;
  const expected = Math.max(1, Math.round(MEASUREMENT_DURATION_MS / (state?.intervalMs ?? 2000)));

  async function start() {
    setBusy(true);
    setError(null);
    setComparison(null);
    const result = await call('monitor:measure', label.trim() === '' ? undefined : { label: label.trim() });
    setBusy(false);
    if (!result.ok) setError(result.error.message);
    else setLabel('');
  }

  async function cancel() {
    await call('monitor:measure-cancel');
  }

  function toggle(id: string) {
    setComparison(null);
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(-2)));
  }

  async function compare() {
    const picked = items.filter((m) => selected.includes(m.id)).sort((a, b) => a.createdAt - b.createdAt);
    const [before, after] = picked;
    if (!before || !after) return;
    setBusy(true);
    setError(null);
    const result = await call('measurements:compare', { beforeId: before.id, afterId: after.id });
    setBusy(false);
    if (result.ok) setComparison(result.data);
    else setError(result.error.message);
  }

  async function remove(id: string) {
    if (confirming !== id) {
      setConfirming(id);
      return;
    }
    setConfirming(null);
    const result = await call('measurements:delete', { id });
    if (!result.ok) setError(result.error.message);
    setSelected((prev) => prev.filter((x) => x !== id));
    setComparison(null);
    await reload();
  }

  return (
    <section className="card measurements" data-testid="measurements">
      <h2>Medições para comparar antes e depois</h2>
      <p>
        Uma medição lê o computador por {MEASUREMENT_DURATION_MS / 1000} segundos e guarda a média, o mínimo e o máximo de cada leitura. Faça uma antes de
        aplicar uma otimização e outra depois, com os mesmos programas abertos, e compare. O Mago mostra a diferença dos números; ele não promete que ela virá de uma
        otimização (veja os avisos na comparação).
      </p>

      {measuring ? (
        <div className="measuring" data-testid="measuring" role="status">
          <div className="progress" aria-hidden="true">
            <span style={{ width: `${Math.min(100, Math.round((100 * measuring.samples) / expected))}%` }} />
          </div>
          <p>
            Medindo “{measuring.label}”: {measuring.samples} de cerca de {expected} leituras. <strong>Mantenha esta página aberta</strong> (sair dela cancela a medição) e evite abrir ou
            fechar programas.
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void cancel()}>
            Cancelar medição
          </button>
        </div>
      ) : (
        <form
          className="measure-form"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <label>
            <span>Nome da medição (opcional)</span>
            <input type="text" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="Ex.: antes de ativar o TRIM…" />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy || !active} data-testid="measure-start">
            Medir por {MEASUREMENT_DURATION_MS / 1000} s
          </button>
        </form>
      )}

      {!active && !measuring ? <p className="muted">O monitoramento está pausado ou ainda não começou: retome-o para medir.</p> : null}
      {state?.measurementError ? <Alert variant="warn">{state.measurementError}</Alert> : null}
      {state?.lastMeasurement && !measuring ? (
        <Alert variant="ok" role="status">
          Medição salva às {formatDateTime(state.lastMeasurement.at)}.
        </Alert>
      ) : null}
      {error ? <Alert variant="danger">{error}</Alert> : null}

      <h3>Medições guardadas</h3>
      {items.length === 0 ? (
        <p className="muted" data-testid="measurements-empty">
          Nenhuma ainda. Elas ficam só neste computador, ligadas à sua conta (as 30 mais recentes), e você pode apagá-las.
        </p>
      ) : (
        <>
          <p className="muted">Marque duas para comparar (a mais antiga vira o “antes”).</p>
          <ul className="measure-list" data-testid="measurement-list">
            {items.map((m) => (
              <li key={m.id} data-measurement={m.id}>
                <label className="measure-pick">
                  <input type="checkbox" checked={selected.includes(m.id)} onChange={() => toggle(m.id)} aria-label={`Selecionar ${m.label}`} />
                  <span>
                    <strong>{m.label}</strong>
                    <em>
                      {formatDateTime(m.createdAt)} · {formatSeconds(m.durationMs)} · {m.sampleCount} leituras
                    </em>
                  </span>
                </label>
                <span className="measure-summary">
                  {summaryOf(m).map((s) => (
                    <span key={s.label}>
                      {s.label} <strong>{s.text}</strong>
                    </span>
                  ))}
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void remove(m.id)}>
                  {confirming === m.id ? 'Confirmar: apagar' : 'Apagar'}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-secondary" disabled={selected.length !== 2 || busy} onClick={() => void compare()} data-testid="compare-button">
            Comparar as duas selecionadas
          </button>
        </>
      )}

      {comparison ? <ComparisonView result={comparison} /> : null}
    </section>
  );
}
