import { FOCUS_LABEL, GAMES, type GameId } from '@shared/games';
import { GameBadge } from './GameBadge';

/**
 * A lista dos jogos (com o emblema, o tipo, o resumo e a prioridade de cada um). É a mesma na página Perfil e nível, na configuração
 * inicial e nas Configurações, para a escolha parecer igual em todo lugar.
 */
export function GameChoices({ value, onChange, name = 'game', disabled = false }: { value: GameId | null; onChange: (id: GameId) => void; name?: string; disabled?: boolean }) {
  return (
    <div className="choice-grid games-grid">
      {GAMES.map((g) => (
        <label className="choice game-choice" data-selected={value === g.id} key={g.id}>
          <input type="radio" name={name} value={g.id} checked={value === g.id} disabled={disabled} onChange={() => onChange(g.id)} />
          <span className="game-choice-head">
            <GameBadge game={g} />
            <span>
              <span className="choice-title">{g.name}</span>
              <span className="game-kind">{g.kind}</span>
            </span>
          </span>
          <span className="choice-desc">{g.summary}</span>
          <span className="game-focus">{FOCUS_LABEL[g.focus]}</span>
        </label>
      ))}
    </div>
  );
}
