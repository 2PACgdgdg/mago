import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { CareCategoryId, CareContent, CareItem } from '@shared/care';
import { Alert, PageHeader } from '../../components/ui';
import { ExternalLink } from '../../engine/ExternalLink';
import { call } from '../../lib/api';

function Item({ item }: { item: CareItem }) {
  return (
    <article className="card care-item" data-testid="care-item" data-item={item.id}>
      <h3>{item.title}</h3>
      <div className="care-block">
        <h4>Por que importa</h4>
        <p>{item.why}</p>
      </div>
      {item.action ? (
        <div className="care-block">
          <h4>{item.actionLabel}</h4>
          <p>{item.action}</p>
        </div>
      ) : null}
      {item.mago ? (
        <p className="care-mago" data-testid="care-mago">
          <strong>Observação do Mago.</strong> {item.mago}
        </p>
      ) : null}
      <div className="care-foot">
        {item.sources.length > 0 ? (
          <ul className="care-sources" aria-label="Fontes oficiais">
            {item.sources.map((s) => (
              <li key={s.id} data-testid="care-source">
                <ExternalLink url={s.url}>
                  {s.publisher}: {s.title}
                </ExternalLink>{' '}
                <span className="muted">(conferida em {s.verifiedAt})</span>
              </li>
            ))}
          </ul>
        ) : (
          <span className="muted">Sem página oficial: orientação geral do Mago.</span>
        )}
        {item.link ? <Link to={item.link.to}>{item.link.label}</Link> : null}
      </div>
    </article>
  );
}

export function Care() {
  const [content, setContent] = useState<CareContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<CareCategoryId>('practices');
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    let alive = true;
    void call('care:get').then((result) => {
      if (!alive) return;
      if (result.ok) setContent(result.data);
      else setError(result.error.message);
    });
    return () => {
      alive = false;
    };
  }, []);

  const categories = content?.categories ?? [];
  const current = categories.find((c) => c.id === active) ?? categories[0];

  // Setas, Home e End trocam de aba, como em qualquer lista de abas.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = categories.findIndex((c) => c.id === active);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % categories.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + categories.length) % categories.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = categories.length - 1;
    else return;
    event.preventDefault();
    const target = categories[next];
    if (target) {
      setActive(target.id);
      tabs.current[next]?.focus();
    }
  }

  return (
    <div className="page" data-testid="care-page">
      <PageHeader title="Cuidados com o PC" subtitle="O que fazer depois dos ajustes, o que usar com cautela e o que costuma não fazer diferença." />

      <Alert variant="info">
        Esta página só orienta: nada aqui altera o seu computador. Cada orientação diz de onde vem. Quando ela não vem de uma página oficial, aparece como observação do Mago.
      </Alert>

      {error ? <Alert variant="danger">{error}</Alert> : null}
      {!content && !error ? <p className="muted">Carregando…</p> : null}

      {current ? (
        <>
          <div className="care-tabs" role="tablist" aria-label="Categorias" onKeyDown={onKeyDown}>
            {categories.map((c, i) => (
              <button
                key={c.id}
                ref={(el) => {
                  tabs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`care-tab-${c.id}`}
                aria-selected={c.id === current.id}
                aria-controls="care-panel"
                tabIndex={c.id === current.id ? 0 : -1}
                className="care-tab"
                data-testid={`care-tab-${c.id}`}
                onClick={() => setActive(c.id)}
              >
                {c.title}
              </button>
            ))}
          </div>

          <section id="care-panel" role="tabpanel" aria-labelledby={`care-tab-${current.id}`} className="care-list" data-testid="care-panel" data-category={current.id}>
            <p className="care-intro">{current.intro}</p>
            {current.items.map((item) => (
              <Item key={item.id} item={item} />
            ))}
          </section>

          <p className="muted care-note" data-testid="care-footer">
            {content?.footer}
          </p>
        </>
      ) : null}
    </div>
  );
}
