import type { ButtonHTMLAttributes } from 'react';

/**
 * O triângulo do ▶, preenchido (os demais ícones do app são de traço). Desenhado já centrado no quadrado de 24: o ponto do meio entre o
 * centro de massa do triângulo (x ≈ 11,3) e o centro da sua caixa (x ≈ 12,9) cai em x = 12, que é onde o olho o vê centrado dentro de um disco.
 * Os cantos arredondados vêm do traço (stroke-linejoin), com os pontos recuados pela metade da sua espessura.
 */
export function PlayGlyph({ className = 'play-glyph' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <polygon points="8.1,6 8.1,18 17.7,12" fill="currentColor" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

interface PlayButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** O que o botão faz, em palavras. Aparece ao lado do ▶ e é o nome acessível. */
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  /** Só o ▶, sem texto (precisa de `label` para o nome acessível). */
  iconOnly?: boolean;
}

/**
 * O botão ▶ de tudo o que o Mago consegue executar sozinho. Apertar o ▶ é a autorização daquela ação: ele abre a janela que mostra o
 * que vai mudar, e só executa depois do segundo clique ali (ver `PlayProvider`).
 */
export function PlayButton({ label = 'Executar', size = 'md', iconOnly = false, className = '', type = 'button', ...rest }: PlayButtonProps) {
  return (
    <button
      type={type}
      className={`btn btn-play btn-play-${size}${iconOnly ? ' btn-play-icon' : ''}${className ? ` ${className}` : ''}`}
      {...(iconOnly ? { 'aria-label': label, title: label } : {})}
      {...rest}
    >
      <span className="play-disc">
        <PlayGlyph />
      </span>
      {iconOnly ? null : <span className="play-label">{label}</span>}
    </button>
  );
}
