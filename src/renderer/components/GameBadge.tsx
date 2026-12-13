import type { CSSProperties } from 'react';
import type { GameInfo } from '@shared/games';

/**
 * Emblema do jogo: monograma e cor PRÓPRIOS do Mago. Os logotipos oficiais são marcas registradas dos donos dos jogos e não
 * são reproduzidos aqui (nem baixados da internet): o emblema só ajuda a reconhecer o jogo na lista.
 */
export function GameBadge({ game, size = 44 }: { game: GameInfo; size?: number }) {
  const style = { '--hue': game.badge.hue, width: size, height: size, fontSize: size * (game.badge.mark.length > 2 ? 0.28 : 0.4) } as CSSProperties;
  return (
    <span className="game-badge" style={style} role="img" aria-label={`Emblema de ${game.name}`} data-game={game.id}>
      <span aria-hidden="true">{game.badge.mark}</span>
    </span>
  );
}

/** Ícones simples (traço único, sem marca de terceiros) das finalidades. */
export function PurposeIcon({ purpose }: { purpose: 'work' | 'gaming' | 'general' }) {
  const common = { width: 28, height: 28, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false } as const;
  if (purpose === 'work') {
    return (
      <svg {...common}>
        <rect x="3" y="7" width="18" height="12" rx="2" />
        <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
        <path d="M3 13h18" />
      </svg>
    );
  }
  if (purpose === 'gaming') {
    return (
      <svg {...common}>
        <path d="M7 8h10a4 4 0 0 1 4 4.2l-.6 4.2a2 2 0 0 1-3.4 1.1L15 15.5H9L7 17.5a2 2 0 0 1-3.4-1.1L3 12.2A4 4 0 0 1 7 8Z" />
        <path d="M8 11v3M6.5 12.5h3" />
        <circle cx="16" cy="11.5" r=".6" fill="currentColor" />
        <circle cx="18" cy="13.5" r=".6" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}
