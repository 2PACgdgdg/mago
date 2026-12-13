import { SERIES_LENGTH } from './useMonitor';

const W = 120;
const H = 34;

/**
 * Gráfico de linha das últimas leituras. `max` fixa o topo (100 para porcentagens); sem ele, o topo é o maior valor visto.
 * Só desenha o que foi lido: sem leituras, mostra o traço vazio.
 */
export function Sparkline({ values, max, label }: { values: readonly number[]; max?: number; label: string }) {
  if (values.length < 2) {
    return <svg className="spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: aguardando leituras`} />;
  }
  const top = max ?? Math.max(1, ...values);
  const points = values.map((v, i) => {
    const x = ((SERIES_LENGTH - values.length + i) / (SERIES_LENGTH - 1)) * W;
    const y = H - 2 - (Math.min(Math.max(v, 0), top) / top) * (H - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const first = points[0]!.split(',')[0]!;
  const last = points[points.length - 1]!.split(',')[0]!;
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: gráfico das últimas ${values.length} leituras`} preserveAspectRatio="none">
      <polygon className="spark-fill" points={`${first},${H} ${points.join(' ')} ${last},${H}`} />
      <polyline className="spark-line" points={points.join(' ')} />
    </svg>
  );
}
