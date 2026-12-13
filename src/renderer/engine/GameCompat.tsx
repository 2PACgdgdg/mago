import type { GameCheckStatus, GameCompatibility } from '@shared/recommendations';
import { Pill } from '../components/ui';
import { ConfidencePill } from '../scan/FactTable';
import { ExternalLink } from './ExternalLink';

const STATUS: Record<GameCheckStatus, { label: string; tone: 'ok' | 'warn' | 'muted' }> = {
  pass: { label: 'Atende', tone: 'ok' },
  'below-recommended': { label: 'Abaixo do recomendado', tone: 'warn' },
  'below-minimum': { label: 'Abaixo do mínimo', tone: 'warn' },
  unknown: { label: 'Não foi possível comparar', tone: 'muted' },
  info: { label: 'Informativo', tone: 'muted' }
};

const brDate = (iso: string) => iso.split('-').reverse().join('/');

/** Seu PC × o que a fonte oficial do jogo publica. Só compara o que a fonte publica e o que a análise leu. */
export function GameCompatCard({ game }: { game: GameCompatibility }) {
  return (
    <section className="card game-compat" data-testid="game-compat" data-game={game.gameId}>
      <h3>Seu PC × o que a fonte oficial publica: {game.name}</h3>
      <p className="muted">
        O Mago só compara o que a fonte oficial publica com o que a análise leu do seu computador. Ele não compara modelos de
        processador e de placa de vídeo: nenhuma fonte oficial publica uma tabela de desempenho que torne isso confiável, então
        a lista oficial aparece abaixo para você conferir.
      </p>

      {game.checks.length > 0 ? (
        <div className="table-wrap">
          <table className="table game-table">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Seu PC</th>
                <th scope="col">Fonte oficial</th>
                <th scope="col">Resultado</th>
              </tr>
            </thead>
            <tbody>
              {game.checks.map((c) => (
                <tr key={c.id} data-check={c.id} data-status={c.status}>
                  <th scope="row">{c.label}</th>
                  <td>
                    {c.yours} <ConfidencePill fact={{ value: c.yours, confidence: c.confidence, source: 'Análise do Mago' }} />
                  </td>
                  <td>
                    {c.official}
                    <br />
                    <span className="game-src">
                      <ExternalLink url={c.source.url}>{c.source.publisher}</ExternalLink> · conferida em {brDate(c.source.verifiedAt)}
                    </span>
                  </td>
                  <td>
                    <Pill tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Pill>
                    {c.note ? <p className="game-note">{c.note}</p> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">Não há requisitos oficiais para comparar neste perfil.</p>
      )}

      {game.listedHardware.length > 0 ? (
        <div className="rec-block">
          <h4>Processadores e placas de vídeo que a fonte lista (compare você mesmo)</h4>
          <ul className="plain-list">
            {game.listedHardware.map((h) => (
              <li key={h.label}>
                <strong>{h.label}:</strong> {h.text}{' '}
                <span className="game-src">
                  (<ExternalLink url={h.source.url}>{h.source.publisher}</ExternalLink>)
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {game.facts.length > 0 ? (
        <div className="rec-block">
          <h4>O que as fontes oficiais dizem sobre este jogo</h4>
          <ul className="plain-list">
            {game.facts.map((f) => (
              <li key={f.text}>
                {f.text}{' '}
                <span className="game-src">
                  (<ExternalLink url={f.source.url}>{f.source.publisher}</ExternalLink>, conferida em {brDate(f.source.verifiedAt)})
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {game.limits.length > 0 ? (
        <div className="rec-block">
          <h4>O que o Mago não consegue afirmar</h4>
          <ul className="plain-list">
            {game.limits.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
