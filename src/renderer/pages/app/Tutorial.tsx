import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { SourceRef } from '@shared/recommendations';
import type { AppError } from '@shared/result';
import { TUTORIAL_AREA_LABEL, type ResolvedNote, type ResolvedStep, type ResolvedTutorial, type ResolvedVariant } from '@shared/tutorials';
import { SETTINGS_PAGES } from '@shared/settings-pages';
import { PlayButton } from '../../components/PlayButton';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { ExternalLink } from '../../engine/ExternalLink';
import { call } from '../../lib/api';
import { ConfidencePill } from '../../scan/FactTable';
import { useScan } from '../../scan/ScanContext';

const brDate = (iso: string) => iso.split('-').reverse().join('/');

function SourceLine({ source }: { source: SourceRef }) {
  return (
    <span className="tut-source">
      <span className="muted">Fonte ({source.publisher}):</span> <ExternalLink url={source.url}>{source.title}</ExternalLink>{' '}
      <span className="muted">· conferida em {brDate(source.verifiedAt)}</span>
    </span>
  );
}

function StepList({ steps }: { steps: ResolvedStep[] }) {
  return (
    <ol className="tut-steps">
      {steps.map((s, i) => (
        <li key={`${i}-${s.text.slice(0, 24)}`} data-source={s.source.id}>
          <p>{s.text}</p>
          {s.ui.length > 0 ? (
            <p className="tut-ui-row" aria-label="Nomes na tela, como na página oficial">
              {s.ui.map((name) => (
                <span className="tut-ui" key={name}>
                  {name}
                </span>
              ))}
            </p>
          ) : null}
          <SourceLine source={s.source} />
        </li>
      ))}
    </ol>
  );
}

function NoteList({ notes }: { notes: ResolvedNote[] }) {
  return (
    <ul className="tut-notes">
      {notes.map((n, i) => (
        <li key={`${i}-${n.text.slice(0, 24)}`} data-kind={n.kind} data-origin={n.source ? 'official' : 'mago'}>
          <span className="tut-note-mark" aria-label={n.kind === 'warning' ? 'Aviso' : 'Informação'}>
            {n.kind === 'warning' ? '!' : 'i'}
          </span>
          <span>
            <span>{n.text}</span>
            {n.source ? <SourceLine source={n.source} /> : <em className="tut-mago">Observação do Mago (não vem de uma página oficial)</em>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Variant({ v, showMatch }: { v: ResolvedVariant; showMatch: boolean }) {
  return (
    <section className="tut-variant card" data-variant={v.id} data-primary={String(v.primary)} aria-label={v.label}>
      <header>
        <h2>{v.label}</h2>
        {showMatch && v.matchedBy ? <Pill tone="accent">Escolhido para: {v.matchedBy}</Pill> : null}
      </header>
      <h3>Passo a passo</h3>
      <StepList steps={v.steps} />
      {v.verify.length > 0 ? (
        <>
          <h3>Como conferir se funcionou</h3>
          <StepList steps={v.verify} />
        </>
      ) : null}
      {v.undo.length > 0 ? (
        <>
          <h3>Como desfazer</h3>
          <StepList steps={v.undo} />
        </>
      ) : null}
      {v.notes.length > 0 ? (
        <>
          <h3>Avisos e observações</h3>
          <NoteList notes={v.notes} />
        </>
      ) : null}
    </section>
  );
}

function allSources(t: ResolvedTutorial): SourceRef[] {
  const seen = new Map<string, SourceRef>();
  for (const v of t.variants) {
    for (const s of [...v.steps, ...v.verify, ...v.undo]) seen.set(s.source.id, s.source);
    for (const n of v.notes) if (n.source) seen.set(n.source.id, n.source);
  }
  return [...seen.values()];
}

/**
 * Um tutorial: a variante certa para este computador em destaque, as demais recolhidas, e cada passo com a sua fonte.
 * A tela é remontada a cada tutorial (`key`), senão o conteúdo do tutorial anterior ficaria visível até o novo carregar.
 */
export function Tutorial() {
  const { id } = useParams();
  return id ? <TutorialView key={id} id={id} /> : null;
}

function TutorialView({ id }: { id: string }) {
  const { scan, loaded, running, start } = useScan();
  const navigate = useNavigate();
  const [tutorial, setTutorial] = useState<ResolvedTutorial | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  const load = useCallback(async () => {
    const result = await call('tutorials:get', { id });
    if (result.ok) {
      setTutorial(result.data);
      setError(null);
    } else {
      setTutorial(null);
      setError(result.error);
    }
  }, [id]);

  useEffect(() => {
    if (loaded) void load();
  }, [loaded, scan?.id, load]);

  if (error) {
    return (
      <div className="page">
        <PageHeader title="Tutorial" actions={<Link className="btn btn-secondary btn-sm" to="/app/tutoriais">Todos os tutoriais</Link>} />
        <Alert variant="danger">{error.message}</Alert>
      </div>
    );
  }
  if (!tutorial) {
    return (
      <div className="page">
        <section className="card" role="status">
          Carregando…
        </section>
      </div>
    );
  }

  const primary = tutorial.variants.filter((v) => v.primary);
  const others = tutorial.variants.filter((v) => !v.primary);
  const { computer } = tutorial;
  const biosWithoutVendor = tutorial.area === 'bios' && computer.hasScan && computer.boardVendor !== null && !computer.boardVendorHasSteps;

  return (
    <div className="page" data-tutorial={tutorial.id}>
      <PageHeader
        title={tutorial.title}
        subtitle={`${TUTORIAL_AREA_LABEL[tutorial.area]} · ${tutorial.summary}`}
        actions={
          <Link className="btn btn-secondary btn-sm" to="/app/tutoriais">
            Todos os tutoriais
          </Link>
        }
      />

      {tutorial.settingsPage ? (
        <div className="tut-open-settings" data-testid="tut-open-settings">
          <PlayButton
            label={`Abrir no Windows: ${SETTINGS_PAGES[tutorial.settingsPage].label}`}
            onClick={() => void call('app:open-settings', { page: tutorial.settingsPage! })}
            data-testid="tut-open-settings-play"
          />
          <span className="muted">Abre {SETTINGS_PAGES[tutorial.settingsPage].where}. Os passos abaixo continuam valendo; o ajuste é seu.</span>
        </div>
      ) : null}

      {!computer.hasScan ? (
        <Alert variant="info">
          Sem uma análise, o Mago não sabe qual é a sua placa, o seu processador e a sua placa de vídeo, e mostra todas as variantes.{' '}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={running}
            onClick={() => {
              navigate('/app/diagnostico');
              void start();
            }}
          >
            Analisar este computador
          </button>
        </Alert>
      ) : null}

      {biosWithoutVendor ? (
        <Alert variant="warn">
          <div data-testid="tut-no-vendor">
            <strong>
              Para a sua placa ({computer.board}) o Mago não tem passo a passo próprio do fabricante.
            </strong>{' '}
            As páginas oficiais de {computer.boardVendor} bloqueiam a leitura automática, e o Mago não inventa caminhos de menu. Use o passo a passo geral desta página e o manual do seu modelo.
          </div>
        </Alert>
      ) : null}

      {tutorial.relatedRecommendations.length > 0 ? (
        <section className="card">
          <h3>Recomendações que apontam para este tutorial</h3>
          <ul className="plain-list">
            {tutorial.relatedRecommendations.map((r) => (
              <li key={r.id}>
                <Link to="/app/recomendacoes">{r.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {tutorial.context.length > 0 ? (
        <section className="card" data-testid="tut-context">
          <h3>O que o Mago leu do seu computador</h3>
          <ul className="rec-evidence">
            {tutorial.context.map((c, i) => (
              <li key={`${c.label}-${i}`}>
                <span>{c.label}</span>
                <strong>{c.value}</strong>
                <ConfidencePill fact={{ value: c.value, confidence: c.confidence, source: c.source }} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {primary.map((v) => (
        <Variant key={v.id} v={v} showMatch={computer.hasScan} />
      ))}

      {others.length > 0 ? (
        <details className="tut-more">
          <summary>
            Outras opções e passo a passo geral ({others.length})
          </summary>
          <div className="stack">
            {others.map((v) => (
              <Variant key={v.id} v={v} showMatch={false} />
            ))}
          </div>
        </details>
      ) : null}

      <section className="card">
        <h3>Todas as fontes oficiais deste tutorial</h3>
        <ul className="rec-sources">
          {allSources(tutorial).map((s) => (
            <li key={s.id}>
              <SourceLine source={s} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
