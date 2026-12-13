import { Link, useNavigate } from 'react-router-dom';
import { GAME_BY_ID, purposeOf } from '@shared/games';
import { INPUT_LAG_HONESTY, INPUT_LAG_ITEMS, type InputLagItem } from '@shared/input-lag';
import type { Recommendation, RecommendationPlan } from '@shared/recommendations';
import { SETTINGS_PAGES } from '@shared/settings-pages';
import { PlayButton } from '../../components/PlayButton';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { usePlan, usePrefs } from '../../engine/hooks';
import { useExec } from '../../exec/ExecContext';
import { call } from '../../lib/api';
import { usePlay } from '../../play/PlayContext';
import { useScan } from '../../scan/ScanContext';

type ItemState =
  | { kind: 'recommended'; rec: Recommendation }
  | { kind: 'ok'; detail: string }
  | { kind: 'limited'; reason: string }
  | { kind: 'hidden'; level: string }
  | { kind: 'left-out'; reason: string }
  | { kind: 'none' };

const LEVEL_LABEL: Record<string, string> = { basic: 'Básico', intermediate: 'Intermediário', advanced: 'Avançado' };

/** O estado de uma regra no plano atual: recomendada, verificada, não avaliada, escondida por nível ou fora do perfil. */
function stateOf(plan: RecommendationPlan, ruleId: string): ItemState {
  const rec = plan.recommendations.find((r) => r.ruleId === ruleId);
  if (rec) return { kind: 'recommended', rec };
  const checked = plan.checked.find((c) => c.ruleId === ruleId);
  if (checked) return { kind: 'ok', detail: checked.detail };
  const limited = plan.limitations.find((l) => l.ruleId === ruleId);
  if (limited) return { kind: 'limited', reason: limited.reason };
  const hidden = plan.hiddenByLevel.find((h) => h.id.split(':')[0] === ruleId);
  if (hidden) return { kind: 'hidden', level: LEVEL_LABEL[hidden.level] ?? hidden.level };
  const leftOut = plan.notApplicable.find((n) => n.ruleId === ruleId);
  if (leftOut) return { kind: 'left-out', reason: leftOut.reason };
  return { kind: 'none' };
}

function ItemRow({ item, state }: { item: InputLagItem; state: ItemState }) {
  const play = usePlay();
  const exec = useExec();
  const rec = state.kind === 'recommended' ? state.rec : null;
  const runnable = rec !== null && rec.category === 'automatic' && rec.action !== null;
  const settingsPage = rec?.manual?.settingsPage;
  return (
    <article className="il-item" data-testid="il-item" data-rule={item.ruleId} data-state={state.kind}>
      <div className="il-main">
        <h3>{item.title}</h3>
        <p className="il-blurb">{item.blurb}</p>
        <p className="il-state" data-testid="il-state">
          {state.kind === 'recommended' ? (
            <>
              <Pill tone={rec!.category === 'automatic' ? 'accent' : 'muted'}>{rec!.category === 'automatic' ? 'O Mago pode aplicar' : 'Você testa'}</Pill> {rec!.title}.
            </>
          ) : state.kind === 'ok' ? (
            <>
              <Pill tone="ok">Verificado</Pill> {state.detail}
            </>
          ) : state.kind === 'limited' ? (
            <>
              <Pill tone="muted">Não avaliado</Pill> {state.reason}
            </>
          ) : state.kind === 'hidden' ? (
            <>
              <Pill tone="muted">Nível {state.level}</Pill> Este ajuste aparece no nível {state.level}. Você escolhe o nível em{' '}
              <Link to="/app/objetivo">Perfil e nível</Link>.
            </>
          ) : state.kind === 'left-out' ? (
            <>
              <Pill tone="muted">Fora do seu perfil</Pill> {state.reason}
            </>
          ) : (
            <>
              <Pill tone="muted">Não se aplica</Pill> Este computador não tem o que este ajuste mexe.
            </>
          )}
        </p>
      </div>
      {rec ? (
        <div className="il-actions">
          {runnable ? (
            <PlayButton size="sm" label="Executar" disabled={exec.running} onClick={() => play.open({ ids: [rec.id] })} data-testid="il-play" data-rule={item.ruleId} />
          ) : null}
          {!runnable && settingsPage ? (
            <PlayButton
              size="sm"
              label={`Abrir: ${SETTINGS_PAGES[settingsPage].label}`}
              title={`Abre ${SETTINGS_PAGES[settingsPage].where}`}
              onClick={() => void call('app:open-settings', { page: settingsPage })}
              data-testid="il-open-settings"
              data-rule={item.ruleId}
            />
          ) : null}
          {rec.manual?.tutorialId ? (
            <Link className="btn btn-secondary btn-sm" to={`/app/tutoriais/${rec.manual.tutorialId}`} data-testid="il-tutorial">
              Ver o passo a passo
            </Link>
          ) : null}
          <Link className="btn btn-ghost btn-sm" to="/app/recomendacoes" data-testid="il-details">
            Ver o motivo e a fonte
          </Link>
        </div>
      ) : null}
    </article>
  );
}

export function InputLag() {
  const { scan, loaded, running, start } = useScan();
  const { plan, error, loading } = usePlan();
  const { prefs, loaded: prefsLoaded } = usePrefs();
  const navigate = useNavigate();
  const gaming = purposeOf(plan?.goal ?? prefs.goal) === 'gaming';
  const game = plan?.profile.game?.id ?? prefs.game;

  return (
    <div className="page" data-testid="input-lag-page">
      <PageHeader
        title="Input lag"
        subtitle="Ajustes que deixam o mouse e a entrada mais diretos em jogos. Todos são opcionais."
        actions={
          <Link className="btn btn-secondary btn-sm" to="/app/objetivo">
            Perfil e nível
          </Link>
        }
      />

      <Alert variant="info">
        <span data-testid="il-honesty">{INPUT_LAG_HONESTY}</span>
      </Alert>

      {!loaded || !prefsLoaded || loading ? (
        <section className="card" role="status">
          Montando a lista…
        </section>
      ) : !gaming ? (
        <section className="card noscan" data-testid="il-not-gaming">
          <h3>Esta aba é para o perfil Jogos</h3>
          <p>Seu perfil atual não é o de Jogos, então o Mago não propõe ajustes de input lag. Troque o perfil quando quiser.</p>
          <div className="spaced">
            <Link className="btn btn-primary" to="/app/objetivo">
              Escolher o perfil
            </Link>
          </div>
        </section>
      ) : error || plan === null ? (
        <section className="card noscan">
          <h3>{error?.code === 'NO_SCAN' ? 'Ainda não há uma análise deste computador' : error?.code === 'STALE_SCAN' ? 'A análise é de uma versão anterior' : 'Não foi possível montar a lista'}</h3>
          <p>{error?.message ?? 'Tente de novo em instantes.'}</p>
          {error?.code === 'NO_SCAN' || error?.code === 'STALE_SCAN' ? (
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
      ) : (
        <>
          <p className="il-profile muted" data-testid="il-profile">
            Perfil: {plan.profile.label}
            {game && !plan.profile.label.includes(GAME_BY_ID[game]?.name ?? '') ? ` (${GAME_BY_ID[game]?.name})` : ''}. Nível: {LEVEL_LABEL[plan.level] ?? plan.level}.
          </p>
          <div className="il-list">
            {INPUT_LAG_ITEMS.map((item) => (
              <ItemRow key={item.ruleId} item={item} state={stateOf(plan, item.ruleId)} />
            ))}
          </div>
          <Alert variant="info">
            O ponto de restauração do Windows é obrigatório antes de mexer na suspensão seletiva de USB (é uma mudança no plano de energia). Se ele não puder ser criado, o Mago para antes de alterar e explica por quê.
          </Alert>
        </>
      )}
    </div>
  );
}
