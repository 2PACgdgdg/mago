import { Link } from 'react-router-dom';
import { GAME_BY_ID, PURPOSES, PURPOSE_GOAL, purposeOf, WORK_GUARANTEES, type Purpose } from '@shared/games';
import { LEVELS, type Level } from '@shared/recommendations';
import { PurposeIcon } from '../../components/GameBadge';
import { GameChoices } from '../../components/GameChoices';
import { Alert, PageHeader, Pill } from '../../components/ui';
import { GameCompatCard } from '../../engine/GameCompat';
import { usePlan, usePrefs } from '../../engine/hooks';

export function Profile() {
  const { prefs, loaded, saving, error, version, save } = usePrefs();
  const { plan } = usePlan(version);
  const purpose = purposeOf(prefs.goal);
  const game = purpose === 'gaming' && prefs.game ? GAME_BY_ID[prefs.game] : null;

  return (
    <div className="page">
      <PageHeader
        title="Perfil e nível"
        subtitle="O perfil diz para que você usa o PC e, portanto, o que faz sentido otimizar. O nível diz até onde ir. Os dois se somam, e o nível nunca libera algo que o perfil exclui."
        actions={
          <Link className="btn btn-primary" to="/app/recomendacoes">
            Ver recomendações
          </Link>
        }
      />

      {error ? <Alert variant="danger">{error}</Alert> : null}

      <section className="card">
        <fieldset className="choice-set" disabled={!loaded}>
          <legend>
            <h3>Para que você usa este PC?</h3>
          </legend>
          <div className="choice-grid purposes-grid">
            {PURPOSES.map((p) => (
              <label className="choice purpose-choice" data-selected={purpose === p.id} key={p.id}>
                <input
                  type="radio"
                  name="purpose"
                  value={p.id}
                  checked={purpose === p.id}
                  onChange={() => void save({ goal: PURPOSE_GOAL[p.id as Purpose] })}
                />
                <span className="purpose-icon">
                  <PurposeIcon purpose={p.id} />
                </span>
                <span className="choice-title">{p.title}</span>
                <span className="choice-desc">{p.description}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      {purpose === 'gaming' ? (
        <section className="card" data-testid="game-picker">
          <fieldset className="choice-set" disabled={!loaded}>
            <legend>
              <h3>Qual jogo?</h3>
            </legend>
            <p className="choice-help">
              As recomendações consideram os requisitos e as tecnologias oficiais do jogo. Você pode trocar quando quiser.
              Os emblemas são do Mago: os logotipos oficiais são marcas registradas dos donos dos jogos e não são reproduzidos aqui.
            </p>
            {prefs.game === null ? <Alert variant="warn">Escolha um jogo para as recomendações levarem em conta o que vale para ele.</Alert> : null}
            <GameChoices value={prefs.game} onChange={(id) => void save({ game: id })} />
          </fieldset>
        </section>
      ) : null}

      {purpose === 'work' ? (
        <section className="card work-guarantees" data-testid="work-guarantees">
          <h3>
            O que o modo Trabalho garante <Pill tone="ok">segurança em primeiro lugar</Pill>
          </h3>
          <p className="muted">
            O objetivo é um Windows mais responsivo sem comprometer a proteção dos seus dados, a estabilidade nem a confiabilidade do
            computador.
          </p>
          <ul className="plain-list spaced">
            {WORK_GUARANTEES.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card">
        <fieldset className="choice-set" disabled={!loaded}>
          <legend>
            <h3>Nível de otimização</h3>
          </legend>
          <p className="choice-help">
            Os níveis são cumulativos: o Intermediário inclui o Básico, e o Avançado inclui os dois. Em qualquer nível, o Mago diz quando algo não
            é recomendado para o seu hardware.
          </p>
          <div className="choice-grid levels-grid">
            {LEVELS.map((level) => (
              <label className="choice" data-selected={prefs.level === level.id} key={level.id}>
                <input
                  type="radio"
                  name="level"
                  value={level.id}
                  checked={prefs.level === level.id}
                  onChange={() => void save({ level: level.id as Level })}
                />
                <span className="choice-title">
                  {level.title} <span className="choice-tag">{level.tag}</span>
                </span>
                <span className="choice-desc">{level.description}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      {game && plan?.game ? <GameCompatCard game={plan.game} /> : null}
      {game && !plan ? (
        <Alert variant="info">
          Faça uma análise do computador para ver como ele se compara aos requisitos oficiais de <strong>{game.name}</strong>.{' '}
          <Link to="/app/diagnostico">Ir para o diagnóstico</Link>
        </Alert>
      ) : null}

      <p className="muted" role="status" aria-live="polite">
        {saving ? 'Salvando…' : loaded ? 'Suas escolhas são salvas automaticamente, só neste computador.' : 'Carregando…'}
      </p>

      <Alert variant="info">
        Escolher um perfil ou um nível não altera nada no Windows: isso só define quais recomendações você vê. Overclock e
        undervolt nunca são aplicados automaticamente, nem no nível Avançado.
      </Alert>
    </div>
  );
}
