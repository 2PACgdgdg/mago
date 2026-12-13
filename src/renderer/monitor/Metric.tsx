import type { ReactNode } from 'react';
import type { FlagReading, MetricUnit, Reading } from '@shared/monitor';
import { formatValue } from './format';

interface MetricProps {
  /** Identificador estável usado nos testes e em `data-metric`. */
  id: string;
  label: string;
  reading: Reading;
  unit: MetricUnit;
  /** Texto curto sob o valor (ex.: "estimada"). */
  note?: string;
  /** Não repete o motivo sob o valor (o cartão mostra um motivo comum a vários itens). */
  hideReason?: boolean;
  children?: ReactNode;
}

/** Uma leitura: o valor medido, ou "Indisponível" com o motivo. Nunca um número no lugar de uma leitura que não existe. */
export function Metric({ id, label, reading, unit, note, hideReason, children }: MetricProps) {
  return (
    <div className="metric" data-metric={id} data-state={reading.ok ? 'live' : 'unavailable'} {...(reading.ok ? { 'data-value': String(reading.value) } : {})}>
      <span className="metric-label">{label}</span>
      {reading.ok ? (
        <strong className="metric-value">{formatValue(reading.value, unit)}</strong>
      ) : (
        <strong className="metric-value metric-na">Indisponível</strong>
      )}
      {note && reading.ok ? <span className="metric-note">{note}</span> : null}
      {!reading.ok && !hideReason ? <span className="metric-reason">{reading.reason}</span> : null}
      {children}
    </div>
  );
}

export function FlagMetric({ id, label, reading, onText, offText, hideReason }: { id: string; label: string; reading: FlagReading; onText: string; offText: string; hideReason?: boolean }) {
  return (
    <div className="metric" data-metric={id} data-state={reading.ok ? 'live' : 'unavailable'} {...(reading.ok ? { 'data-value': String(reading.value) } : {})}>
      <span className="metric-label">{label}</span>
      {reading.ok ? (
        <strong className={`metric-value ${reading.value ? 'metric-warn' : ''}`}>{reading.value ? onText : offText}</strong>
      ) : (
        <strong className="metric-value metric-na">Indisponível</strong>
      )}
      {!reading.ok && !hideReason ? <span className="metric-reason">{reading.reason}</span> : null}
    </div>
  );
}
