const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' });

export function formatDateTime(epochMs: number | null | undefined): string {
  return epochMs == null ? '—' : dateTime.format(new Date(epochMs));
}

const num1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const num0 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

/** "1,4 GB", "820 MB", "12 KB", "0 B". null/indefinido vira "—". */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  const abs = Math.abs(bytes);
  if (abs >= 1024 ** 3) return `${num1.format(bytes / 1024 ** 3)} GB`;
  if (abs >= 1024 ** 2) return `${num0.format(bytes / 1024 ** 2)} MB`;
  if (abs >= 1024) return `${num0.format(bytes / 1024)} KB`;
  return `${num0.format(bytes)} B`;
}

/** "1 programa" / "3 programas". */
export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
}

/** "1 min 05 s" / "42 s" a partir de milissegundos (para contagem de bloqueio). */
export function formatWait(ms: number): string {
  const total = Math.max(1, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes} min ${String(seconds).padStart(2, '0')} s` : `${seconds} s`;
}
