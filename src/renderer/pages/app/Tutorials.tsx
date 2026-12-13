import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { AppError } from '@shared/result';
import { TUTORIAL_AREA_LABEL, TUTORIAL_AREA_ORDER, type TutorialList, type TutorialSummary } from '@shared/tutorials';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { call } from '../../lib/api';
import { useScan } from '../../scan/ScanContext';

function TutorialCard({ t }: { t: TutorialSummary }) {
  return (
    <article className="tut-card card" data-tutorial={t.id} data-relevant={String(t.relevant)}>
      <h3>
        <Link to={`/app/tutoriais/${t.id}`}>{t.title}</Link>
      </h3>
      <p>{t.summary}</p>
      {t.relatedRecommendations.length > 0 ? (
        <p className="tut-related">
          <Pill tone="accent">Para este computador</Pill> <span className="muted">Motivado por: {t.relatedRecommendations.map((r) => r.title).join(' · ')}</span>
        </p>
      ) : null}
      <div className="row">
        <Link className="btn btn-secondary btn-sm" to={`/app/tutoriais/${t.id}`}>
          Abrir o passo a passo
        </Link>
      </div>
    </article>
  );
}

/** Lista dos tutoriais. Os que as recomendações deste computador apontam vêm primeiro. */
export function Tutorials() {
  const { scan, loaded, running, start } = useScan();
  const navigate = useNavigate();
  const [list, setList] = useState<TutorialList | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  const load = useCallback(async () => {
    const result = await call('tutorials:list');
    if (result.ok) {
      setList(result.data);
      setError(null);
    } else setError(result.error);
  }, []);

  useEffect(() => {
    if (loaded) void load();
  }, [loaded, scan?.id, load]);

  const relevant = list?.tutorials.filter((t) => t.relevant) ?? [];

  return (
    <div className="page">
      <PageHeader
        title="Tutoriais de BIOS e Windows"
        subtitle="Passo a passo para o que o Mago não aplica sozinho. Cada passo cita a página oficial em que se apoia."
      />

      <Alert variant="info">
        Estes tutoriais seguem quatro regras:
        <ul className="plain-list spaced">
          <li>Cada passo vem de uma página oficial (Microsoft, NVIDIA, AMD, Intel ou o fabricante da placa-mãe) e mostra a fonte, com a data em que ela foi conferida.</li>
          <li>O que não vem de uma página oficial aparece como observação do Mago, rotulada como tal.</li>
          <li>Os caminhos de menu da BIOS só aparecem para fabricantes de placa cuja página oficial o Mago conseguiu ler por inteiro (hoje, a ASUS). Para os demais, ele não inventa os menus: mostra o passo a passo geral e manda você ao manual do seu modelo.</li>
          <li>Os nomes de menu, botão e opção estão como nas páginas oficiais, em inglês.</li>
        </ul>
      </Alert>

      {error ? (
        <Alert variant="danger">{error.message}</Alert>
      ) : !list ? (
        <section className="card" role="status">
          Carregando…
        </section>
      ) : (
        <>
          <p className="muted" data-testid="tut-computer">
            {list.hasScan
              ? `Para o seu computador${list.boardLabel ? `: placa-mãe ${list.boardLabel}` : ''}. Os tutoriais escolhem sozinhos o passo a passo que vale para ele.`
              : 'Sem uma análise, o Mago não sabe qual é a sua placa, o seu processador e a sua placa de vídeo, e mostra todas as variantes.'}
          </p>
          {!list.hasScan ? (
            <div className="row">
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
            </div>
          ) : null}

          {relevant.length > 0 ? (
            <section className="stack" aria-labelledby="tut-relevant" data-testid="tut-relevant">
              <h2 className="cat-title" id="tut-relevant">
                Para este computador <span className="muted">({relevant.length})</span>
              </h2>
              <p className="cat-intro">Tutoriais das recomendações manuais que aparecem no seu plano atual.</p>
              {relevant.map((t) => (
                <TutorialCard key={t.id} t={t} />
              ))}
            </section>
          ) : null}

          {TUTORIAL_AREA_ORDER.map((area) => {
            const items = list.tutorials.filter((t) => t.area === area && !t.relevant);
            if (items.length === 0) return null;
            return (
              <section className="stack" key={area} aria-labelledby={`tut-${area}`}>
                <h2 className="cat-title" id={`tut-${area}`}>
                  {TUTORIAL_AREA_LABEL[area]} <span className="muted">({items.length})</span>
                </h2>
                {items.map((t) => (
                  <TutorialCard key={t.id} t={t} />
                ))}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
