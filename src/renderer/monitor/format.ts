import type { MetricUnit } from '@shared/monitor';

const NBSP = ' ';
const nf0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** Valor com unidade, no formato brasileiro. Memória acima de 1024 MB aparece em GB. */
export function formatValue(value: number, unit: MetricUnit): string {
  switch (unit) {
    case '%':
      return `${nf1.format(value)}${NBSP}%`;
    case 'MHz':
      return `${nf0.format(value)}${NBSP}MHz`;
    case 'MB':
      return value >= 1024 ? `${nf1.format(value / 1024)}${NBSP}GB` : `${nf0.format(value)}${NBSP}MB`;
    case '°C':
      return `${nf0.format(value)}${NBSP}°C`;
    case 'W':
      return `${nf1.format(value)}${NBSP}W`;
    case 'MB/s':
      return `${(Math.abs(value) < 10 ? nf2 : nf1).format(value)}${NBSP}MB/s`;
  }
}

/** Diferença com sinal ("+3,2 p.p." para porcentagens, que são pontos percentuais). */
export function formatDelta(delta: number, unit: MetricUnit): string {
  if (delta === 0) return `0${NBSP}${unit === '%' ? 'p.p.' : unit === 'MB' ? 'MB' : unit}`;
  const sign = delta > 0 ? '+' : '−';
  const abs = Math.abs(delta);
  if (unit === '%') return `${sign}${nf1.format(abs)}${NBSP}p.p.`;
  return `${sign}${formatValue(abs, unit)}`;
}

export function formatSeconds(ms: number): string {
  return `${nf0.format(ms / 1000)}${NBSP}s`;
}
