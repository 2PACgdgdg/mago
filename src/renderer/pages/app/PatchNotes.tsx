import { useCallback, useEffect, useRef, useState } from 'react';
import { GAMES, GAME_BY_ID, purposeOf, type GameId } from '@shared/games';
import type { PatchEntry, PatchGame, PatchNotesView, PatchSection } from '@shared/patchnotes';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { GameBadge } from '../../components/GameBadge';
import { ExternalLink } from '../../engine/ExternalLink';
import { call } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { NetworkConsent, NetworkLog } from '../../network/NetworkConsent';
import { useNetwork } from '../../network/useNetwork';

/** A cada quanto a aba pede de novo enquanto está aberta (o processo principal só consulta a fonte se as notas guardadas estiverem velhas). */
const AUTO_REFRESH_MS = 10 * 60 * 1000;

const KIND_LABEL = { 'patch-notes': 'Notas de atualização', announcements: 'Anúncios do desenvolvedor' } as const;

function Entry({ entry, gameId, sourceId, canOpen }: { entry: PatchEntry; gameId: GameId; sourceId: string; canOpen: boolean }) {
  const [error, setError] = useState<string | null>(null);
  async function open() {
    setError(null);
    const result = await call('patchnotes:open', { gameId, sourceId, entryId: entry.id });
    if (!result.ok) setError(result.error.message);
  }
  return (
    <article className="patch-entry" data-testid="patch-entry" data-entry-id={entry.id}>
      <header>
        <h4>{entry.title}</h4>
        <time dateTime={new Date(entry.publishedAt).toISOString()}>{formatDateTime(entry.publishedAt)}</time>
      </header>
      {entry.lines.length > 0 ? (
        <ul className="patch-lines" data-testid="patch-lines">
          {entry.lines.map((l, i) => {
            // o Mago marca os itens de lista das notas com "• "; o marcador visual vem do estilo
            const bullet = l.startsWith('• ');
            return (
              <li key={i} className={bullet ? 'patch-bullet' : undefined}>
                {bullet ? l.slice(2) : l}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">A fonte não trouxe um trecho do texto: abra a publicação para ler.</p>
      )}
      {canOpen ? (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void open()} data-testid="patch-open">
          Abrir a publicação completa
        </button>
      ) : null}
      {error ? <Alert variant="warn">{error}</Alert> : null}
    </article>
  );
}

function Section({
  section,
  gameId,
  enabled,
  now,
  onRefresh,
  refreshing
}: {
  section: PatchSection;
  gameId: GameId;
  enabled: boolean;
  now: number;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const { source } = section;
  const waitSeconds = section.refreshableAt !== null && section.refreshableAt > now ? Math.ceil((section.refreshableAt - now) / 1000) : 0;
  return (
    <section className="card patch-section" data-testid="patch-section" data-source={source.id} data-status={section.status}>
      <header>
        <div>
          <h3>{source.label}</h3>
          <p className="muted">{source.official.publisher}</p>
        </div>
        <div className="patch-pills">
          <Pill tone={source.kind === 'patch-notes' ? 'accent' : 'muted'}>{KIND_LABEL[source.kind]}</Pill>
          <Pill tone={source.auto ? 'ok' : 'warn'}>{source.auto ? 'Lido pelo Mago' : 'Só abre o link'}</Pill>
        </div>
      </header>

      {source.note ? <p className="patch-note">{source.note}</p> : null}

      {section.status === 'link-only' ? (
        <Alert variant="info">
          <strong>O Mago não lê esta fonte sozinho.</strong> <span data-testid="patch-link-only-reason">{source.linkOnlyReason}</span>
        </Alert>
      ) : null}

      {section.status === 'consent-required' ? (
        <Alert variant="info">
          <span data-testid="patch-consent-note">
            A consulta à internet está desligada, então o Mago não busca notas novas.
            {section.entries.length > 0 ? ` Abaixo, o que ficou guardado da última leitura (${formatDateTime(section.fetchedAt)}).` : ' Ligue a chave acima para ler as publicações, ou abra a página oficial.'}
          </span>
        </Alert>
      ) : null}

      {section.status === 'unavailable' ? (
        <Alert variant="warn" role="alert">
          <strong>Não foi possível ler esta fonte agora.</strong> <span data-testid="patch-error">{section.error}</span>
          {section.entries.length > 0 ? ` Abaixo, o que ficou guardado da última leitura (${formatDateTime(section.fetchedAt)}).` : ''}
        </Alert>
      ) : null}

      {section.status === 'empty' ? <p className="muted">A fonte respondeu, mas não há nenhuma publicação.</p> : null}

      {section.entries.length > 0 ? (
        <div className="patch-entries">
          {section.entries.map((e) => (
            <Entry key={e.id} entry={e} gameId={gameId} sourceId={source.id} canOpen={source.auto} />
          ))}
        </div>
      ) : null}

      <footer className="patch-foot">
        <ExternalLink url={source.official.url}>Ver todas as notas no site oficial: {source.official.title}</ExternalLink>
        {source.auto && section.fetchedAt !== null ? (
          <span className="muted" data-testid="patch-fetched">
            {section.fromCache ? 'Guardado em' : 'Lido agora,'} {formatDateTime(section.fetchedAt)}
          </span>
        ) : null}
        {source.auto && enabled ? (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh} disabled={refreshing || waitSeconds > 0} data-testid="patch-refresh">
            {waitSeconds > 0 ? `Atualizar de novo em ${waitSeconds} s` : 'Atualizar agora'}
          </button>
        ) : null}
      </footer>
    </section>
  );
}

export function PatchNotes() {
  const network = useNetwork();
  const [catalog, setCatalog] = useState<PatchGame[]>([]);
  const [gameId, setGameId] = useState<GameId | null>(null);
  const [view, setView] = useState<PatchNotesView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [clearing, setClearing] = useState(false);
  const requestId = useRef(0);

  // O jogo inicial é o do perfil (se o perfil é Jogos e há jogo escolhido); trocar aqui NUNCA grava no perfil.
  useEffect(() => {
    let alive = true;
    void Promise.all([call('patchnotes:catalog'), call('prefs:get')]).then(([c, p]) => {
      if (!alive) return;
      if (c.ok) setCatalog(c.data);
      const fromProfile = p.ok && purposeOf(p.data.goal) === 'gaming' ? p.data.game : null;
      setGameId(fromProfile ?? 'cs2');
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(
    async (id: GameId, refresh: boolean) => {
      const mine = ++requestId.current;
      setLoading(true);
      setError(null);
      const result = await call('patchnotes:get', { gameId: id, refresh });
      if (mine !== requestId.current) return; // o jogo mudou enquanto esperava
      setLoading(false);
      if (result.ok) setView(result.data);
      else setError(result.error.message);
      void network.reloadLog();
    },
    []
  );

  const enabled = network.state?.enabled === true;
  useEffect(() => {
    if (gameId === null || network.state === null) return;
    void load(gameId, false);
  }, [gameId, enabled, network.state === null, load]);

  useEffect(() => {
    if (gameId === null || !enabled) return;
    const id = setInterval(() => void load(gameId, false), AUTO_REFRESH_MS);
    return () => clearInterval(id);
  }, [gameId, enabled, load]);

  async function clearCache() {
    setClearing(true);
    await call('patchnotes:clear');
    setClearing(false);
    if (gameId !== null) await load(gameId, false);
  }

  const game = catalog.find((g) => g.gameId === gameId) ?? null;
  const hasCache = view?.sections.some((s) => s.entries.length > 0) === true;

  return (
    <div className="page patch-page" data-testid="patch-page">
      <PageHeader title="Patch notes dos jogos" subtitle="As últimas publicações oficiais de cada jogo. Trocar de jogo aqui não muda o seu perfil." />

      <Alert variant="info">
        O Mago mostra só o título, a data e as primeiras linhas do que cada fonte oficial publica, com o link para a nota completa. Ele não é afiliado à Valve, à Riot,
        à Epic, à Activision, à Rockstar, à Cfx.re nem aos donos dos jogos. Quando uma fonte não pode ser lida por programa, a tela diz o motivo e só abre a página oficial.
      </Alert>

      <NetworkConsent view={network} />

      <section className="card" data-testid="patch-game-picker">
        <fieldset className="choice-set">
          <legend>
            <h3>Jogo</h3>
          </legend>
          <div className="patch-games">
            {GAMES.map((g) => (
              <label className="choice game-choice patch-game" data-selected={gameId === g.id} key={g.id}>
                <input type="radio" name="patchgame" value={g.id} checked={gameId === g.id} onChange={() => setGameId(g.id)} />
                <span className="game-choice-head">
                  <GameBadge game={g} size={36} />
                  <span className="choice-title">{g.name}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      {error ? <Alert variant="danger">{error}</Alert> : null}
      {loading && view === null ? <p className="muted">Carregando…</p> : null}

      {game && game.sources.length === 0 ? (
        <section className="card" data-testid="patch-no-source">
          <h3>{GAME_BY_ID[game.gameId].name}</h3>
          <p>{game.noSourceNote}</p>
        </section>
      ) : null}

      {view && gameId !== null && view.game.gameId === gameId
        ? view.sections.map((s) => (
            <Section key={s.source.id} section={s} gameId={gameId} enabled={enabled} now={now} refreshing={loading} onRefresh={() => void load(gameId, true)} />
          ))
        : null}

      <div className="card patch-tools">
        {hasCache ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void clearCache()} disabled={clearing} data-testid="patch-clear">
            Apagar notas guardadas
          </button>
        ) : null}
        <details data-testid="network-log-details">
          <summary>Consultas que o Mago fez nesta sessão</summary>
          <NetworkLog view={network} />
        </details>
      </div>
    </div>
  );
}
