import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { OC_PRINCIPLES, OC_VERDICT_LABEL, type OcSection, type OcVerdict, type OverclockGuide } from '@shared/overclock';
import type { AppError } from '@shared/result';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { ExternalLink } from '../../engine/ExternalLink';
import { call } from '../../lib/api';
import { ConfidencePill } from '../../scan/FactTable';
import { useScan } from '../../scan/ScanContext';

const TONE: Record<OcVerdict, 'accent' | 'warn' | 'muted'> = {
  possible: 'accent',
  'not-applicable': 'muted',
  'not-recommended': 'warn',
  unknown: 'muted',
  'no-guidance': 'muted'
};

const CHECK_MARK = { pass: { mark: '✓', label: 'Confirmado' }, fail: { mark: '✕', label: 'Não atende' }, unknown: { mark: '?', label: 'Não confirmado' } } as const;

function Section({ section }: { section: OcSection }) {
  return (
    <article className="oc-section card" data-section={section.id} data-verdict={section.verdict}>
      <header>
        <div>
          <h2>{section.title}</h2>
          <p className="muted">{section.component}</p>
        </div>
        <Pill tone={TONE[section.verdict]}>{OC_VERDICT_LABEL[section.verdict]}</Pill>
      </header>

      <p className="oc-summary">{section.summary}</p>

      {section.facts.length > 0 ? (
        <div className="rec-block">
          <h4>Dados da análise</h4>
          <ul className="rec-evidence">
            {section.facts.map((f, i) => (
              <li key={`${f.label}-${i}`}>
                <span>{f.label}</span>
                <strong>{f.value}</strong>
                <ConfidencePill fact={{ value: f.value, confidence: f.confidence, source: f.source }} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {section.checks.length > 0 ? (
        <div className="rec-block">
          <h4>Verificação de compatibilidade</h4>
          <ul className="rec-compat">
            {section.checks.map((c) => (
              <li key={c.description} data-result={c.result}>
                <span className="compat-mark" aria-label={CHECK_MARK[c.result].label} title={CHECK_MARK[c.result].label}>
                  {CHECK_MARK[c.result].mark}
                </span>
                <span>
                  <strong>{c.description}</strong>
                  <em>{c.basis}</em>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {section.warnings.length > 0 ? (
        <div className="oc-warnings" role="note">
          <h4>Avisos dos fabricantes</h4>
          <ul className="plain-list">
            {section.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {section.tools.length > 0 ? (
        <div className="rec-block">
          <h4>Ferramentas oficiais citadas pelo fabricante</h4>
          <ul className="plain-list">
            {section.tools.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <p className="muted">O Mago só cita estas ferramentas: ele não as executa e não faz nenhuma alteração por elas.</p>
        </div>
      ) : null}

      {section.sources.length > 0 ? (
        <div className="rec-block">
          <h4>Fontes oficiais</h4>
          <ul className="rec-sources">
            {section.sources.map((s) => (
              <li key={s.id}>
                <span className="muted">{s.publisher}:</span> <ExternalLink url={s.url}>{s.title}</ExternalLink>
                <span className="muted"> (conferida em {s.verifiedAt.split('-').reverse().join('/')})</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}

/**
 * Overclock e undervolt: página SEPARADA e somente de leitura. Não há botão de execução, não há seleção e o canal de IPC
 * (`oc:guide`) só lê. O Mago avalia compatibilidade e resume avisos oficiais; nunca sugere valores nem aplica nada.
 */
export function Overclock() {
  const { scan, loaded, running, start } = useScan();
  const navigate = useNavigate();
  const [guide, setGuide] = useState<OverclockGuide | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await call('oc:guide');
    if (result.ok) {
      setGuide(result.data);
      setError(null);
    } else {
      setGuide(null);
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (loaded) void load();
  }, [loaded, scan?.id, load]);

  return (
    <div className="page">
      <PageHeader
        title="Overclock e undervolt"
        subtitle="Separado das otimizações, de propósito. O Mago só avalia a compatibilidade e resume os avisos oficiais dos fabricantes."
        actions={<Pill tone="muted">Somente leitura</Pill>}
      />

      {!loaded || loading ? (
        <section className="card" role="status">
          Montando a avaliação…
        </section>
      ) : error?.code === 'LEVEL_REQUIRED' ? (
        <section className="card noscan" data-testid="oc-gate">
          <h3>Disponível apenas no nível Avançado</h3>
          <p>{error.message}</p>
          <div className="spaced">
            <Link className="btn btn-secondary btn-sm" to="/app/objetivo">
              Perfil e nível
            </Link>
          </div>
        </section>
      ) : error ? (
        <section className="card noscan">
          <h3>{error.code === 'NO_SCAN' ? 'Ainda não há uma análise deste computador' : error.code === 'STALE_SCAN' ? 'A análise é de uma versão anterior' : 'Não foi possível montar a avaliação'}</h3>
          <p>{error.message}</p>
          {error.code === 'NO_SCAN' || error.code === 'STALE_SCAN' ? (
            <div className="spaced">
              <button
                type="button"
                className="btn btn-primary"
                disabled={running}
                onClick={() => {
                  navigate('/app/diagnostico');
                  void start();
                }}
              >
                {scan ? 'Analisar de novo' : 'Analisar este computador'}
              </button>
            </div>
          ) : null}
        </section>
      ) : guide ? (
        <>
          <Alert variant="warn">
            <div data-testid="oc-principles">
              <strong>Leia antes.</strong>
              <ul className="plain-list spaced">
                {OC_PRINCIPLES.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          </Alert>

          {guide.sections.map((section) => (
            <Section key={section.id} section={section} />
          ))}

          {guide.limitations.length > 0 ? (
            <section className="card">
              <h3>O que o Mago não consegue verificar</h3>
              <ul className="plain-list">
                {guide.limitations.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
