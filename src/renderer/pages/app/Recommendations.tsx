import { useNavigate, Link } from 'react-router-dom';
import {
  CATEGORY_LABEL,
  LEVELS,
  type CompatCheck,
  type Priority,
  type Recommendation,
  type RecommendationArea,
  type RecommendationCategory,
  type RecommendationPlan
} from '@shared/recommendations';
import { PlayButton } from '../../components/PlayButton';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { ExternalLink } from '../../engine/ExternalLink';
import { GameCompatCard } from '../../engine/GameCompat';
import { usePlan } from '../../engine/hooks';
import { useExec } from '../../exec/ExecContext';
import { call } from '../../lib/api';
import { usePlay } from '../../play/PlayContext';
import { formatAgo } from '../../scan/format';
import { ConfidencePill } from '../../scan/FactTable';
import { useScan } from '../../scan/ScanContext';
import { SETTINGS_PAGES } from '@shared/settings-pages';

const AREA_LABEL: Record<RecommendationArea, string> = {
  sistema: 'Sistema',
  seguranca: 'Segurança',
  armazenamento: 'Armazenamento',
  inicializacao: 'Inicialização',
  energia: 'Energia',
  cpu: 'Processador',
  gpu: 'Placa de vídeo',
  memoria: 'Memória',
  'placa-mae': 'Placa-mãe',
  input: 'Input lag'
};

const PRIORITY_LABEL: Record<Priority, string> = { high: 'Prioridade alta', medium: 'Prioridade média', low: 'Prioridade baixa' };

const CATEGORY_INTRO: Record<RecommendationCategory, string> = {
  automatic: 'Rodam com o ▶. Antes de executar, o Mago lê o Windows de novo e mostra o que vai mudar; depois, uma nova leitura confere o resultado.',
  manual: 'Você faz a alteração e o Mago explica o caminho. Onde a Microsoft documenta a página das Configurações, o ▶ abre exatamente ela.',
  'not-recommended': 'Incompatíveis, desnecessárias ou com risco desproporcional ao benefício. Cada uma diz por que o Mago não a sugere.'
};

/** "Básica" é feminino (otimização básica), então o rótulo leva o substantivo. */
const levelLabel = (id: string) => `otimização ${(LEVELS.find((l) => l.id === id)?.title ?? id).toLowerCase()}`;

export const RESTART_LABEL = { no: 'Não precisa reiniciar', yes: 'Precisa reiniciar o computador', depends: 'Pode precisar reiniciar' } as const;
export const REVERSIBLE_LABEL = { yes: 'Pode ser desfeita', partial: 'Só em parte pode ser desfeita', no: 'Não pode ser desfeita' } as const;
const COMPAT_ICON: Record<CompatCheck['result'], { mark: string; label: string }> = {
  pass: { mark: '✓', label: 'Confirmado' },
  fail: { mark: '✕', label: 'Não atende' },
  unknown: { mark: '?', label: 'Não confirmado' }
};

export function Recommendations() {
  const { scan, loaded, running, start } = useScan();
  const { plan, error, loading } = usePlan();
  const navigate = useNavigate();

  const level = plan ? levelLabel(plan.level) : null;

  return (
    <div className="page">
      <PageHeader
        title="Recomendações"
        subtitle={
          plan
            ? `Para a análise feita ${formatAgo(plan.scanAt)}. Perfil: ${plan.profile.label}. Nível de ${level}.`
            : 'Alterações sugeridas para o seu computador, com justificativa e verificação de compatibilidade.'
        }
        actions={
          <Link className="btn btn-secondary btn-sm" to="/app/objetivo">
            Mudar perfil ou nível
          </Link>
        }
      />

      {!loaded || loading ? (
        <section className="card" role="status">
          Montando as recomendações…
        </section>
      ) : error ? (
        <section className="card noscan">
          <h3>{error.code === 'NO_SCAN' ? 'Ainda não há uma análise deste computador' : error.code === 'STALE_SCAN' ? 'A análise é de uma versão anterior' : 'Não foi possível montar as recomendações'}</h3>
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
      ) : plan ? (
        <PlanView plan={plan} />
      ) : null}
    </div>
  );
}

function PlanView({ plan }: { plan: RecommendationPlan }) {
  const by = (c: RecommendationCategory) => plan.recommendations.filter((r) => r.category === c);
  const automatic = by('automatic');
  const manual = by('manual');
  const notRecommended = by('not-recommended');

  return (
    <>
      {plan.profile.needsGame ? (
        <Alert variant="warn">
          <span data-testid="needs-game">
            Você escolheu o perfil <strong>Jogos</strong>, mas ainda não escolheu o jogo. Sem isso, as recomendações não consideram o que vale para o seu
            jogo. <Link to="/app/objetivo">Escolher o jogo</Link>
          </span>
        </Alert>
      ) : null}

      <Alert variant="info">
        Nada é alterado até você apertar um ▶. Cada recomendação mostra o que muda, por quê, o risco e como desfazer. As automáticas têm um ▶ para executar; você também pode
        revisá-las na página <Link to="/app/execucao">Execução</Link>. O Mago não promete ganho de desempenho: o relatório só afirma o que uma nova leitura do Windows confirmou.
      </Alert>

      <section className="summary-row" aria-label="Resumo">
        <Count n={automatic.length} label="Automáticas" tone="accent" />
        <Count n={manual.length} label="Manuais" tone="warn" />
        <Count n={notRecommended.length} label="Não recomendadas" tone="muted" />
        <Count n={plan.checked.length} label="Verificadas, sem ação" tone="ok" />
        <Count n={plan.limitations.length} label="Não avaliadas" tone="muted" />
      </section>

      {plan.recommendations.length === 0 ? (
        <section className="card">
          <h3>Nenhuma alteração a recomendar</h3>
          <p>
            Com este perfil e este nível, o Mago não encontrou nada que valha a pena mudar no seu computador. Ele só recomenda o
            que consegue justificar com dados do seu equipamento.
          </p>
        </section>
      ) : null}

      {plan.game ? (
        <section className="card game-compat-mini" data-testid="game-compat-summary">
          <details>
            <summary>Seu PC × requisitos oficiais de {plan.game.name}</summary>
            <GameCompatCard game={plan.game} />
          </details>
        </section>
      ) : null}

      <CategorySection category="automatic" items={automatic} />
      <CategorySection category="manual" items={manual} />
      <CategorySection category="not-recommended" items={notRecommended} />

      {plan.notApplicable.length > 0 ? (
        <section className="card" data-testid="not-applicable">
          <h3>Deixado de fora para {plan.profile.label.replace(/^Jogos: /, '')}</h3>
          <p>
            O Mago avalia cada ajuste para o perfil que você escolheu e não recomenda os que não se aplicam. Estes ficaram de fora, com o motivo:
          </p>
          <ul className="limit-list">
            {plan.notApplicable.map((n) => (
              <li key={n.ruleId}>
                <strong>{n.title}</strong>
                <span>
                  {n.reason}
                  {n.source ? (
                    <>
                      {' '}
                      (<ExternalLink url={n.source.url}>{n.source.publisher}</ExternalLink>)
                    </>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {plan.hiddenByLevel.length > 0 ? (
        <section className="card">
          <h3>Disponíveis em níveis mais altos</h3>
          <p>
            Com o nível escolhido, {plan.hiddenByLevel.length === 1 ? 'há 1 recomendação que não aparece' : `há ${plan.hiddenByLevel.length} recomendações que não aparecem`}. Elas
            existem para este computador, mas pertencem a níveis mais profundos:
          </p>
          <ul className="plain-list">
            {plan.hiddenByLevel.map((h) => (
              <li key={h.id}>
                {h.title} <Pill tone="muted">{levelLabel(h.level)}</Pill>
              </li>
            ))}
          </ul>
          <div className="spaced">
            <Link className="btn btn-secondary btn-sm" to="/app/objetivo">
              Mudar de nível
            </Link>
          </div>
        </section>
      ) : null}

      {plan.limitations.length > 0 ? (
        <section className="card">
          <h3>O que não pôde ser avaliado</h3>
          <p>
            Para estes pontos o Mago não teve dados confiáveis. Ele não recomenda nem deixa de recomendar: prefere dizer que não
            sabe a adivinhar.
          </p>
          <ul className="limit-list">
            {plan.limitations.map((l) => (
              <li key={`${l.ruleId}-${l.reason}`}>
                <strong>{l.title}</strong>
                <span>{l.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {plan.checked.length > 0 ? (
        <section className="card">
          <details>
            <summary>Verificado e sem necessidade de ação ({plan.checked.length})</summary>
            <ul className="limit-list spaced">
              {plan.checked.map((c, i) => (
                <li key={`${c.ruleId}-${i}`}>
                  <strong>{c.title}</strong>
                  <span>{c.detail}</span>
                </li>
              ))}
            </ul>
          </details>
        </section>
      ) : null}
    </>
  );
}

function Count({ n, label, tone }: { n: number; label: string; tone: 'accent' | 'warn' | 'muted' | 'ok' }) {
  return (
    <div className="count" data-tone={tone}>
      <strong>{n}</strong>
      <span>{label}</span>
    </div>
  );
}

function CategorySection({ category, items }: { category: RecommendationCategory; items: Recommendation[] }) {
  const play = usePlay();
  const exec = useExec();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={`cat-${category}`} className="stack">
      <div className="cat-head">
        <div>
          <h2 className="cat-title" id={`cat-${category}`}>
            {CATEGORY_LABEL[category]} <span className="muted">({items.length})</span>
          </h2>
          <p className="cat-intro">{CATEGORY_INTRO[category]}</p>
        </div>
        {category === 'automatic' ? (
          <PlayButton
            label={items.length === 1 ? 'Executar a automática' : `Executar todas as automáticas (${items.length})`}
            disabled={exec.running}
            onClick={() => play.open({ ids: 'all', title: 'Executar as alterações automáticas' })}
            data-testid="rec-play-all"
          />
        ) : null}
      </div>
      {items.map((r) => (
        <RecommendationCard key={r.id} r={r} />
      ))}
    </section>
  );
}

function RecommendationCard({ r }: { r: Recommendation }) {
  const play = usePlay();
  const exec = useExec();
  const settingsPage = r.manual?.settingsPage;
  const runnable = r.category === 'automatic' && r.action !== null;
  return (
    <article className="rec card" data-category={r.category} data-rule={r.ruleId}>
      <details>
        <summary>
          <span className="rec-head">
            <span className="rec-main">
              <span className="rec-title">{r.title}</span>
              <span className="rec-component">Motivada por: {r.component}</span>
              <span className="rec-tags">
                <span data-tone={r.priority === 'high' ? 'warn' : undefined}>{PRIORITY_LABEL[r.priority]}</span>
                <span>{AREA_LABEL[r.area]}</span>
                <span>{levelLabel(r.level)}</span>
                {r.category === 'manual' && r.manual?.tutorialId ? <span>Tem tutorial</span> : null}
              </span>
            </span>
            {runnable ? (
              <PlayButton
                size="sm"
                label="Executar"
                disabled={exec.running}
                onClick={(event) => {
                  // O botão fica dentro do resumo: abrir a janela do ▶ não pode também abrir ou fechar os detalhes.
                  event.preventDefault();
                  event.stopPropagation();
                  play.open({ ids: [r.id] });
                }}
                data-testid="rec-play"
                data-rule={r.ruleId}
              />
            ) : null}
            {r.category === 'manual' && settingsPage ? (
              <PlayButton
                size="sm"
                label="Abrir no Windows"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  void call('app:open-settings', { page: settingsPage });
                }}
                data-testid="rec-open-settings"
                data-rule={r.ruleId}
              />
            ) : null}
          </span>
        </summary>

        <div className="rec-body">
          {r.gameNote ? (
            <p className="rec-gamenote" data-testid="game-note">
              Para o seu jogo: {r.gameNote.text}
              {r.gameNote.source ? (
                <>
                  {' '}
                  (<ExternalLink url={r.gameNote.source.url}>{r.gameNote.source.publisher}</ExternalLink>)
                </>
              ) : null}
            </p>
          ) : null}
          <dl className="rec-seven">
            <Field label="O que será alterado">{r.what}</Field>
            <Field label="Por que está sendo recomendada">{r.why}</Field>
            <Field label="Benefício esperado">{r.benefit}</Field>
            <Field label="Riscos e efeitos colaterais">{r.risks}</Field>
            <Field label="Reinício">{RESTART_LABEL[r.restart]}</Field>
            <Field label="Pode ser desfeita?">
              <strong>{REVERSIBLE_LABEL[r.reversible]}.</strong> {r.revert}
            </Field>
            {r.requiresAdmin ? <Field label="Privilégios">Exige administrador. O pedido de elevação só aparece quando a alteração for aplicada.</Field> : null}
          </dl>

          {r.items.length > 0 ? (
            <div className="rec-block">
              <h4>Itens envolvidos</h4>
              <ul className="rec-items">
                {r.items.map((item) => (
                  <li key={item.label} data-protected={item.protected}>
                    <strong>{item.label}</strong>
                    <span>{item.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="rec-block">
            <h4>Evidências da análise</h4>
            <ul className="rec-evidence">
              {r.evidence.map((e, i) => (
                <li key={`${e.label}-${i}`}>
                  <span>{e.label}</span>
                  <strong>{e.value}</strong>
                  <ConfidencePill fact={{ value: e.value, confidence: e.confidence, source: e.source }} />
                </li>
              ))}
            </ul>
          </div>

          {r.compat.length > 0 ? (
            <div className="rec-block">
              <h4>Verificação de compatibilidade</h4>
              <ul className="rec-compat">
                {r.compat.map((c) => (
                  <li key={c.description} data-result={c.result}>
                    <span className="compat-mark" aria-label={COMPAT_ICON[c.result].label} title={COMPAT_ICON[c.result].label}>
                      {COMPAT_ICON[c.result].mark}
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

          {r.caveats.length > 0 ? (
            <div className="rec-block">
              <h4>Limitações e ressalvas</h4>
              <ul className="plain-list">
                {r.caveats.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {r.measure.length > 0 ? (
            <div className="rec-block">
              <h4>Como conferir o efeito depois</h4>
              <p className="muted">O ganho só será afirmado se estas medições mudarem, em condições semelhantes:</p>
              <ul className="plain-list">
                {r.measure.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {r.manual && (r.category === 'manual' || r.category === 'automatic') ? (
            <p className="rec-note">
              {r.category === 'manual' ? 'Como fazer:' : 'Alternativa manual:'} {r.manual.summary}{' '}
              {r.manual.tutorialId ? (
                <Link className="btn btn-secondary btn-sm" to={`/app/tutoriais/${r.manual.tutorialId}`}>
                  Ver o passo a passo
                </Link>
              ) : null}{' '}
              {settingsPage ? (
                <PlayButton size="sm" label={`Abrir no Windows: ${SETTINGS_PAGES[settingsPage].label}`} onClick={() => void call('app:open-settings', { page: settingsPage })} data-testid="rec-open-settings-body" />
              ) : null}
              {settingsPage ? <span className="muted"> Abre {SETTINGS_PAGES[settingsPage].where}; a alteração é sua.</span> : null}
            </p>
          ) : null}
          {r.category === 'automatic' && r.action ? (
            <p className="rec-note">
              Ação automática: <span className="mono">{r.action.id}</span>. O ▶ lê o estado atual do Windows, mostra o que vai mudar e só aplica depois da sua confirmação.{' '}
              <PlayButton size="sm" label="Executar" disabled={exec.running} onClick={() => play.open({ ids: [r.id] })} data-testid="rec-play-body" data-rule={r.ruleId} />{' '}
              <Link className="btn btn-ghost btn-sm" to="/app/execucao">
                Ver os comandos e o script
              </Link>
            </p>
          ) : null}

          <div className="rec-block">
            <h4>Fontes oficiais</h4>
            <ul className="rec-sources">
              {r.sources.map((s) => (
                <li key={s.id}>
                  <span className="muted">{s.publisher}:</span> <ExternalLink url={s.url}>{s.title}</ExternalLink>
                  <span className="muted"> (conferida em {s.verifiedAt.split('-').reverse().join('/')})</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </article>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rec-field">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
