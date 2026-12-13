import type { Fact } from '@shared/scan';

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' });
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/** Texto de um valor para exibição: números com unidade, sim/não, datas em pt-BR. */
export function formatValue(value: unknown, unit?: string): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'number') {
    if (unit === 'MB' && value >= 1024) return `${number.format(value / 1024)} GB (${number.format(value)} MB)`;
    if (unit === 'KB' && value >= 1024) return `${number.format(value / 1024)} MB`;
    return `${number.format(value)}${unit ? ` ${unit}` : ''}`;
  }
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
      const ms = Date.parse(value);
      return Number.isNaN(ms) ? value : dateTime.format(new Date(ms));
    }
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (day) return `${day[3]}/${day[2]}/${day[1]}`;
    return value;
  }
  return String(value);
}

export function formatFact(fact: Fact<unknown>, unit?: string): string {
  return formatValue(fact.value, unit);
}

/** "há 3 min" / "há 2 h" / data completa, para o carimbo de uma análise. */
export function formatAgo(epochMs: number, now = Date.now()): string {
  const minutes = Math.floor((now - epochMs) / 60_000);
  if (minutes < 1) return 'agora há pouco';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return dateTime.format(new Date(epochMs));
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${number.format(ms / 1000)} s`;
}

export function formatAge(days: number | null): string {
  if (days === null) return '—';
  if (days < 60) return `${days} dias`;
  if (days < 730) return `${Math.round(days / 30)} meses`;
  return `${number.format(days / 365)} anos`;
}
