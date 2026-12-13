/** Ícones de traço (mesmo estilo da apresentação). Só enfeitam: quem usa sempre mantém o nome em texto. */
const PATHS = {
  home: 'M3 11.2 12 3.8l9 7.4M5.5 9.6V19a1.2 1.2 0 0 0 1.2 1.2h3.3v-5.7h4v5.7h3.3a1.2 1.2 0 0 0 1.2-1.2V9.6',
  play: 'M8.5 5.2v13.6a.9.9 0 0 0 1.4.8l10.4-6.8a.9.9 0 0 0 0-1.5L9.9 4.4a.9.9 0 0 0-1.4.8Z',
  painel: 'M4 4h6.5v6.5H4ZM13.5 4H20v6.5h-6.5ZM4 13.5h6.5V20H4ZM13.5 13.5H20V20h-6.5Z',
  componentes: 'M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4',
  diagnostico: 'M3 12h4l3-8 4 16 3-8h4',
  monitoramento: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM8 21h8M12 17v4M7 12l2.5-3 2.5 2 3-4',
  atualizacoes: 'M20 11a8 8 0 0 0-14.5-3.5M4 4v4h4M4 13a8 8 0 0 0 14.5 3.5M20 20v-4h-4',
  perfil: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  recomendacoes: 'M10 6h10M10 12h10M10 18h10M3.5 6l1.5 1.5L7.5 5M3.5 12 5 13.5 7.5 11M3.5 18 5 19.5 7.5 17',
  execucao: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM10 8.5l5.5 3.5-5.5 3.5Z',
  overclock: 'M13 2 4.5 13.5H11L10 22l8.5-11.5H12Z',
  relatorio: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8ZM14 3v5h5M9 13h6M9 17h6',
  historico: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5M3.5 3.5v5h5M12 8v4.5l3 2',
  patchnotes: 'M5 4h12a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2ZM9 8h6M9 12h6M9 16h3',
  tutoriais: 'M12 6c-2-1.5-4.5-2-8-2v14c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2V4c-3.5 0-6 .5-8 2ZM12 6v14',
  config: 'M12 3 4 6v6c0 4.4 3.2 8.2 8 9 4.8-.8 8-4.6 8-9V6l-8-3ZM9 12l2 2 4-4',
  cuidados: 'M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2ZM12 10.5v4M10 12.5h4',
  niveis: 'M12 3 3 8l9 5 9-5-9-5ZM3 12.5l9 5 9-5M3 17l9 5 9-5',
  input: 'M12 3a5.5 5.5 0 0 0-5.5 5.5v7a5.5 5.5 0 0 0 11 0v-7A5.5 5.5 0 0 0 12 3ZM12 3v6.5M6.5 9.5h11',
  jogos: 'M7 8h10a4 4 0 0 1 4 4.2l-.6 4.2a2 2 0 0 1-3.4 1.1L15 15.5H9L7 17.5a2 2 0 0 1-3.4-1.1L3 12.2A4 4 0 0 1 7 8ZM8 11v3M6.5 12.5h3',
  conectado: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1ZM12 15v2.5',
  extremo: 'M12 3c1.5 3 4.5 4.5 4.5 8a4.5 4.5 0 0 1-9 0c0-1.3.5-2.3 1.2-3.2.4 1 1 1.6 1.8 1.9C10.3 8 10 6 12 3Z',
  /** Modo Jogo: controle com um raio (fecha o que pesa e libera o PC para o jogo). */
  'modo-jogo': 'M7 8h10a4 4 0 0 1 4 4.2l-.6 4.2a2 2 0 0 1-3.4 1.1L15 15.5H9L7 17.5a2 2 0 0 1-3.4-1.1L3 12.2A4 4 0 0 1 7 8ZM8 10.5v3M6.5 12h3M16.6 10l-1.6 2.2h2l-1.6 2.3',
  /** Limpeza: vassoura. */
  limpeza: 'M20 4l-7.5 7.5M12.5 11.5c-1.6-.9-3.6-.6-4.9.7L4 15.8l4.2 4.2 3.6-3.6c1.3-1.3 1.6-3.3.7-4.9ZM6 18l2-2M8 20l1.5-1.5',
  /** Ajustes de vídeo: tela. */
  tela: 'M3.5 5h17a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM8 21h8M12 17v4',
  /** Instalação limpa: pen drive. */
  chave: 'M14.5 3.5a6 6 0 1 1-5.6 8.2L3.5 17.1V20.5h3.4v-2.2h2.2v-2.2h2.2l1-1a6 6 0 0 1 2.2-11.6ZM16.5 7.5h.01',
  pendrive: 'M8 10h8v9.5A1.5 1.5 0 0 1 14.5 21h-5A1.5 1.5 0 0 1 8 19.5ZM9.5 3h5v7h-5ZM11 5.5v1M13 5.5v1',
  /** Placar de FPS: velocímetro. */
  placar: 'M3.5 17a8.5 8.5 0 1 1 17 0M12 17l4-5M6.6 11.6l1.3 1M12 8.5v1.7M17.4 11.6l-1.3 1M10.5 17h3',
  /** Engrenagem (configurações). */
  engrenagem: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6'
} as const;

export type IconName = keyof typeof PATHS;

/** O nome vem de dados (por exemplo, do registro de funcionalidades): só vira ícone se existir. */
export function isIconName(name: string): name is IconName {
  return Object.prototype.hasOwnProperty.call(PATHS, name);
}

export function Icon({ name, className = 'nav-icon' }: { name: IconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
