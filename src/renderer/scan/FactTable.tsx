import { CONFIDENCE_LABEL, isFact, type Confidence, type Fact, type FieldSpec } from '@shared/scan';
import { Pill } from '../components/ui';
import { formatFact } from './format';

const TONE: Record<Confidence, 'ok' | 'warn' | 'muted'> = { verified: 'ok', estimated: 'warn', unavailable: 'muted' };

/** Selo de confiança de um dado. O texto completo da origem e da nota fica no tooltip. */
export function ConfidencePill({ fact }: { fact: Fact<unknown> }) {
  const detail = [`Fonte: ${fact.source}`, fact.note].filter(Boolean).join('. ');
  return (
    <span title={detail} data-confidence={fact.confidence}>
      <Pill tone={TONE[fact.confidence]}>{CONFIDENCE_LABEL[fact.confidence]}</Pill>
    </span>
  );
}

export interface FactRow {
  label: string;
  fact: Fact<unknown>;
  unit?: string | undefined;
}

/** Monta as linhas de uma tabela a partir de um objeto e da lista de campos (ordem e rótulos). */
export function rowsFrom(source: object, specs: readonly FieldSpec[]): FactRow[] {
  const record = source as Record<string, unknown>;
  const rows: FactRow[] = [];
  for (const spec of specs) {
    const fact = record[spec.key];
    if (isFact(fact)) rows.push({ label: spec.label, fact, unit: spec.unit });
  }
  return rows;
}

/**
 * Lista de dados com o selo de confiança de cada um. O motivo de um dado estimado ou indisponível
 * aparece sempre; a origem de todos os dados aparece quando `showSources` está ligado.
 */
export function FactTable({ rows, showSources = false }: { rows: readonly FactRow[]; showSources?: boolean }) {
  return (
    <dl className="facts">
      {rows.map((row) => (
        <div className="fact" key={row.label} data-confidence={row.fact.confidence}>
          <dt>{row.label}</dt>
          <dd>
            <div className="fact-main">
              <span className={row.fact.value === null ? 'fact-value is-empty' : 'fact-value'}>{formatFact(row.fact, row.unit)}</span>
              <ConfidencePill fact={row.fact} />
            </div>
            {row.fact.confidence !== 'verified' && row.fact.note ? <p className="fact-note">{row.fact.note}</p> : null}
            {showSources ? (
              <p className="fact-source">
                Fonte: {row.fact.source}
                {row.fact.confidence === 'verified' && row.fact.note ? `. ${row.fact.note}` : ''}
              </p>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Barra empilhada: quantos dados foram verificados, estimados e indisponíveis. */
export function CompletenessBar({ verified, estimated, unavailable }: { verified: number; estimated: number; unavailable: number }) {
  const total = Math.max(1, verified + estimated + unavailable);
  const pct = (n: number) => `${(n / total) * 100}%`;
  return (
    <div>
      <div
        className="cbar"
        role="img"
        aria-label={`${verified} dados verificados, ${estimated} estimados e ${unavailable} indisponíveis`}
      >
        <i className="cbar-v" style={{ width: pct(verified) }} />
        <i className="cbar-e" style={{ width: pct(estimated) }} />
        <i className="cbar-u" style={{ width: pct(unavailable) }} />
      </div>
      <ul className="cbar-legend">
        <li>
          <b className="dot dot-v" /> {verified} verificados
        </li>
        <li>
          <b className="dot dot-e" /> {estimated} estimados
        </li>
        <li>
          <b className="dot dot-u" /> {unavailable} indisponíveis
        </li>
      </ul>
    </div>
  );
}
