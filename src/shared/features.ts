/**
 * Registro de funcionalidades e seu estado real. A interface usa esta lista
 * para marcar claramente o que ainda não está implementado. Quando uma fase
 * for concluída E verificada, troque o status para 'available'.
 */
export type FeatureStatus = 'available' | 'planned';

/** Os quatro blocos em que a página Home agrupa o que o Mago faz. */
export type HomeGroup = 'analisar' | 'otimizar' | 'manter' | 'aprender';

export const HOME_GROUPS: ReadonlyArray<{ id: HomeGroup; title: string; subtitle: string }> = [
  { id: 'analisar', title: 'Conhecer o PC', subtitle: 'Leituras do computador e do Windows. Nada é alterado.' },
  { id: 'otimizar', title: 'Otimizar', subtitle: 'O que o Mago aplica sozinho, depois do seu ▶.' },
  { id: 'manter', title: 'Manter em dia', subtitle: 'Atualizações, jogos e o estado do computador ao longo do tempo.' },
  { id: 'aprender', title: 'Aprender e cuidar', subtitle: 'Passo a passo e boas práticas, com a fonte de cada orientação.' }
];

/** Como a funcionalidade aparece na página Home: o grupo, a página que ela abre, o ícone e uma frase curta. */
export interface FeatureHome {
  group: HomeGroup;
  /** Rota dentro do app (HashRouter). */
  route: string;
  /** Nome de um ícone de src/renderer/components/Icon.tsx. */
  icon: string;
  /** Uma frase só: o que a pessoa ganha. */
  tagline: string;
  /** Texto do botão que abre a página. */
  cta: string;
}

export interface Feature {
  id: string;
  title: string;
  description: string;
  status: FeatureStatus;
  /** Fase do plano de desenvolvimento em que a funcionalidade é entregue. */
  phase: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;
  /** Só as funcionalidades que têm uma página própria aparecem na Home. */
  home?: FeatureHome;
}

export const PHASES: Record<Feature['phase'], string> = {
  0: 'Fundação, contas e privacidade',
  1: 'Análise do computador',
  2: 'Recomendações por hardware',
  3: 'Execução e reversão (nível Básico)',
  4: 'Níveis Intermediário e Avançado',
  5: 'Tutoriais de BIOS/UEFI e Windows',
  6: 'Testes, instalador e entrega',
  7: 'Perfis: Trabalho e jogos',
  8: 'Monitoramento de hardware em tempo real',
  9: 'Patch notes dos jogos',
  10: 'Atualizações do sistema e dos drivers',
  11: 'Sessão mantida, apresentação inicial, cuidados com o PC, atualização de programas, Home e botão ▶',
  12: 'Ampliação da otimização: serviços do Windows, aba Input lag e efeitos visuais',
  13: 'Modo Extremo: ReviOS, ajustes agressivos e limpeza (irreversível, atrás de aviso e confirmação)',
  14: 'Nova identidade, Modo Jogo, Limpeza (temporários, dispositivos e programas), Ajustes de vídeo, Instalação limpa e papel de parede do Mago',
  15: 'Receita adaptada a cada PC, conta do dono, apps do Windows, ISO oficial e Placar de FPS'
};

export const FEATURES: readonly Feature[] = [
  {
    id: 'accounts',
    title: 'Contas locais e login',
    description: 'Cadastro, login, logout e redefinição de senha por código de recuperação, tudo no seu PC.',
    status: 'available',
    phase: 0
  },
  {
    id: 'privacy',
    title: 'Configurações e privacidade',
    description: 'O que é armazenado, por quê, exportação dos seus dados e exclusão da conta.',
    status: 'available',
    phase: 0
  },
  {
    id: 'scan',
    title: 'Análise completa do computador',
    description: 'Placa-mãe, CPU, GPU, RAM, armazenamento, Windows, drivers, inicialização e uso, com selo de confiança em cada dado. Somente leitura.',
    status: 'available',
    phase: 1,
    home: {
      group: 'analisar',
      route: '/app/diagnostico',
      icon: 'diagnostico',
      tagline: 'Lê placa-mãe, processador, placas de vídeo, memória, discos, Windows e drivers. Não altera nada.',
      cta: 'Abrir o diagnóstico'
    }
  },
  {
    id: 'dashboard',
    title: 'Painel e página de componentes',
    description: 'Resumo do computador e detalhes de cada componente identificado, cada dado com o seu selo de confiança.',
    status: 'available',
    phase: 1,
    home: {
      group: 'analisar',
      route: '/app/painel',
      icon: 'painel',
      tagline: 'O resumo do seu computador, cada dado com o selo de quanto dá para confiar nele.',
      cta: 'Abrir o painel'
    }
  },
  {
    id: 'engine',
    title: 'Recomendações por hardware',
    description: 'Regras específicas para Intel/AMD e NVIDIA/Radeon, separadas em automáticas, manuais e não recomendadas, com fontes oficiais. Elas só propõem: aplicar é uma decisão sua, na página Execução.',
    status: 'available',
    phase: 2,
    home: {
      group: 'otimizar',
      route: '/app/recomendacoes',
      icon: 'recomendacoes',
      tagline: 'Recomendações por hardware e por jogo, com o motivo, o risco e a fonte oficial de cada uma.',
      cta: 'Ver as recomendações'
    }
  },
  {
    id: 'goal-level',
    title: 'Perfil de uso e nível de otimização',
    description: 'Perfil (Trabalho, Jogos ou Uso geral) e nível (Básico, Intermediário ou Avançado), que se combinam: o perfil diz o que otimizar, o nível diz até onde ir.',
    status: 'available',
    phase: 2,
    home: {
      group: 'otimizar',
      route: '/app/objetivo',
      icon: 'perfil',
      tagline: 'Trabalho, Jogos ou Uso geral, e até onde ir: Básico, Intermediário ou Avançado.',
      cta: 'Escolher perfil e nível'
    }
  },
  {
    id: 'apply',
    title: 'Execução com aprovação individual',
    description: 'Ponto de restauração, aprovação item a item, leitura do estado real antes e conferência depois, administrador só quando necessário, progresso, registro e desfazer. Cobre todas as alterações automáticas do catálogo; cada uma só aparece no nível e no perfil em que faz sentido.',
    status: 'available',
    phase: 3,
    home: {
      group: 'otimizar',
      route: '/app/execucao',
      icon: 'execucao',
      tagline: 'Aplica as alterações automáticas, confere cada uma com uma nova leitura e permite desfazer.',
      cta: 'Abrir a execução'
    }
  },
  {
    id: 'report',
    title: 'Relatório, histórico e estado antes/depois',
    description: 'O que foi alterado, com o estado do Windows lido antes e depois de cada alteração. Não mede desempenho (FPS, latência).',
    status: 'available',
    phase: 3,
    home: {
      group: 'otimizar',
      route: '/app/historico',
      icon: 'historico',
      tagline: 'Tudo o que foi alterado, o estado antes e depois e o botão de desfazer.',
      cta: 'Abrir o histórico'
    }
  },
  {
    id: 'advanced',
    title: 'Overclock e undervolt (separado, somente leitura)',
    description: 'Avalia se o seu hardware é compatível e resume os avisos oficiais dos fabricantes (garantia e estabilidade). Nunca é automático, não sugere valores e só aparece no nível Avançado.',
    status: 'available',
    phase: 4,
    home: {
      group: 'aprender',
      route: '/app/overclock',
      icon: 'overclock',
      tagline: 'Overclock e undervolt separados: só avaliação de compatibilidade e avisos oficiais, nunca automáticos.',
      cta: 'Abrir a avaliação'
    }
  },
  {
    id: 'tutorials',
    title: 'Tutoriais de BIOS/UEFI, Windows, drivers e painéis de GPU',
    description: 'Passo a passo para o que o Mago não aplica sozinho, ligado às recomendações. Todo passo cita a página oficial em que se apoia. Para a BIOS, há passo a passo próprio só para fabricantes de placa cuja página oficial pôde ser lida por inteiro (hoje, ASUS).',
    status: 'available',
    phase: 5,
    home: {
      group: 'aprender',
      route: '/app/tutoriais',
      icon: 'tutoriais',
      tagline: 'Passo a passo de BIOS/UEFI e do Windows, cada passo com a página oficial em que se apoia.',
      cta: 'Ver os tutoriais'
    }
  },
  {
    id: 'delivery',
    title: 'Instalador para Windows e testes do app empacotado',
    description:
      'Instalador .exe (NSIS) com o ícone do Mago, instruções de instalação, atualização e desinstalação e testes que abrem o app empacotado de verdade. O instalador NÃO é assinado digitalmente: o SmartScreen avisa na primeira execução, e a documentação ensina a conferir o SHA-256.',
    status: 'available',
    phase: 6
  },
  {
    id: 'profiles',
    title: 'Modo Trabalho e perfis por jogo',
    description:
      'Perfil Trabalho (segurança e responsividade, sem mexer em atualizações, proteção nem serviços) e perfil Jogos com escolha do jogo: requisitos oficiais, TPM e Secure Boot exigidos pelo anti-cheat e suporte a Reflex/Anti-Lag conforme as páginas oficiais de cada jogo.',
    status: 'available',
    phase: 7
  },
  {
    id: 'monitoring',
    title: 'Monitoramento de hardware em tempo real',
    description:
      'Uso e frequência da CPU, memória, GPUs e discos ao vivo; temperatura, clock, consumo e ventoinha só onde o hardware informa (hoje: GPU NVIDIA pelo nvidia-smi e temperatura dos discos). O que não é lido aparece como indisponível, com o motivo. Medições de 30 s para comparar antes e depois.',
    status: 'available',
    phase: 8,
    home: {
      group: 'analisar',
      route: '/app/monitoramento',
      icon: 'monitoramento',
      tagline: 'Uso, frequência, temperatura e consumo ao vivo, e medições para comparar antes e depois.',
      cta: 'Abrir o monitoramento'
    }
  },
  {
    id: 'patch-notes',
    title: 'Patch notes dos jogos',
    description:
      'Últimas publicações oficiais de cada jogo (Steam: CS2, ARC Raiders e GTA V; fórum da Cfx.re: FiveM), lidas só com a sua permissão (desligada por padrão) e só de endereços fixos; VALORANT, Fortnite e Warzone só abrem a página oficial, com o motivo. Trocar de jogo na aba não muda o seu perfil.',
    status: 'available',
    phase: 9,
    home: {
      group: 'manter',
      route: '/app/patch-notes',
      icon: 'patchnotes',
      tagline: 'As últimas notas oficiais de VALORANT, CS2, Fortnite, Warzone, ARC Raiders e GTA V/FiveM.',
      cta: 'Abrir as notas'
    }
  },
  {
    id: 'system-updates',
    title: 'Atualizações do sistema, dos drivers e dos programas',
    description:
      'Windows, drivers e programas num só lugar, com versão atual, versão disponível e origem. No Windows Update e nos drivers o Mago só detecta e guia: não baixa nem instala nada. Programas (winget) e atualizações do Windows são consultados só com a sua permissão (desligada por padrão); a versão mais nova de driver de vídeo ele não consulta, e diz por quê.',
    status: 'available',
    phase: 10,
    home: {
      group: 'manter',
      route: '/app/atualizacoes',
      icon: 'atualizacoes',
      tagline: 'Windows, drivers e programas num lugar só, com o botão "Atualizar tudo" para os programas.',
      cta: 'Ver as atualizações'
    }
  },
  {
    id: 'home',
    title: 'Home',
    description:
      'A página de entrada do app (a logo da barra lateral leva a ela): o botão ▶ para analisar e otimizar, o resumo do perfil e da última otimização, as ações rápidas e tudo o que o Mago faz, com um atalho para cada funcionalidade. É separada do Painel, que mostra o resumo do hardware.',
    status: 'available',
    phase: 11
  },
  {
    id: 'play-actions',
    title: 'Botão ▶ nas ações automáticas',
    description:
      'Toda alteração que o Mago executa sozinho tem um ▶ (na Home, nas Recomendações e na Execução): ele lê o Windows de novo, mostra o que vai mudar e só executa depois da sua confirmação, confere o resultado e permite desfazer. As ações automáticas são o TRIM, o limite do processador, o plano de energia (Equilibrado e Alto desempenho), o Modo de Jogo, a limpeza de temporários, a Lixeira, os serviços, a aceleração do mouse, a suspensão seletiva de USB, os efeitos visuais e o papel de parede do Mago. Onde o Windows exige que a pessoa faça o ajuste, o ▶ abre a página certa das Configurações.',
    status: 'available',
    phase: 11
  },
  {
    id: 'remember-session',
    title: 'Manter-me conectado',
    description:
      'Opção no login que mantém a sessão neste computador depois de fechar o app ou desligar o PC. O token fica cifrado pelo Windows, vale até 30 dias sem uso (no máximo 90) e termina ao sair da conta, ao trocar a senha ou pelo botão nas Configurações. Desligada por padrão.',
    status: 'available',
    phase: 11
  },
  {
    id: 'onboarding',
    title: 'Apresentação inicial e escolha do jogo',
    description:
      'No primeiro acesso, uma apresentação curta (análise, diagnóstico, recomendações, níveis, ajustes automáticos e manuais, cuidados) que dá para pular, seguida da escolha do jogo. Aparece uma vez por conta e pode ser revista nas Configurações.',
    status: 'available',
    phase: 11
  },
  {
    id: 'game-setting',
    title: 'Jogo escolhido nas Configurações',
    description:
      'Seção própria nas Configurações com o jogo atual e a opção de escolher outro; as recomendações se ajustam ao jogo (competitivo ou de história) sem refazer a configuração inicial.',
    status: 'available',
    phase: 11
  },
  {
    id: 'care',
    title: 'Cuidados e recomendações para o PC',
    description:
      'Aba com boas práticas depois dos ajustes, categorias de programas a evitar ou usar com cautela e programas que costumam não fazer diferença relevante. Cada ponto explica por quê, diz o que fazer, cita a página oficial ou assume que é observação do Mago, e nunca chama um programa de nocivo só pela categoria.',
    status: 'available',
    phase: 11,
    home: {
      group: 'aprender',
      route: '/app/cuidados',
      icon: 'cuidados',
      tagline: 'Boas práticas depois dos ajustes e o que evitar, usar com cautela ou ignorar.',
      cta: 'Ver os cuidados'
    }
  },
  {
    id: 'winget-upgrade-all',
    title: 'Atualizar tudo (winget)',
    description:
      'Em Atualizações, o botão "Atualizar tudo" (e o ▶ de cada programa da tabela, para atualizar só aquele) lista o que o winget atualizaria, pede a sua confirmação e então roda o winget, mostrando o programa atual e o resultado de cada um. O resultado de cada programa é conferido por uma nova listagem do winget. Nunca roda sozinho, nunca desinstala e só aceita contratos se você marcar.',
    status: 'available',
    phase: 11
  },
  {
    id: 'windows-services',
    title: 'Serviços do Windows (telemetria, Fax e Xbox)',
    description:
      'No nível Avançado e nos perfis de jogos e Uso geral (nunca no Trabalho), o Mago propõe desativar seis serviços de uma lista fixa: DiagTrack (telemetria), Fax e os quatro do Xbox. SysMain e Registro Remoto ficam de fora. Cada serviço aparece com o que faz e o risco, exige administrador e o ponto de restauração do Windows, o Xbox pede a confirmação "não uso o Xbox", e tudo pode ser desfeito.',
    status: 'available',
    phase: 12
  },
  {
    id: 'input-lag',
    title: 'Input lag (perfil Jogos)',
    description:
      'Aba só para o perfil Jogos com cinco ajustes opcionais: Modo de Jogo, aceleração do mouse e suspensão seletiva de USB (que o Mago aplica, com desfazer) e HAGS e otimizações de tela cheia (que ele só orienta, porque a Microsoft só documenta a opção pela interface). O texto é honesto: o ganho depende da máquina, e o Mago não mede latência de entrada.',
    status: 'available',
    phase: 12,
    home: {
      group: 'otimizar',
      route: '/app/input-lag',
      icon: 'input',
      tagline: 'Mouse, USB, HAGS e tela cheia: o que testar para a entrada ficar mais direta, sem promessa de ganho.',
      cta: 'Abrir o input lag'
    }
  },
  {
    id: 'visual-effects',
    title: 'Efeitos visuais, Game DVR e programas em segundo plano',
    description:
      'A partir do nível Intermediário, nos perfis de jogos e Uso geral (nunca no Trabalho), o Mago pode desligar seis animações do Windows, como as dos menus e das dicas, só no seu usuário e com desfazer. O Game DVR e os programas abertos em segundo plano ficam só como orientação, com passo a passo. A Microsoft não diz quanto isso ganha, e o Mago também não promete.',
    status: 'available',
    phase: 12
  },
  {
    id: 'extreme-mode',
    title: 'Modo Extremo (ReviOS + ajustes agressivos)',
    description:
      'Uma aba separada, atrás de um aviso forte e de uma frase digitada: o sistema ReviOS pelo motor AME (de terceiros, código aberto, baixados do GitHub oficial com o hash conferido) e ajustes agressivos por cima. Em cada PC o Mago monta uma receita adaptada (lê notebook, navegadores, OneDrive, Xbox, Teams, monitores e RAM, e mantém o antivírus e as proteções). A receita exata do Mago Tweaks, que tira o antivírus e desliga o UAC, é só para o administrador. Exige reinícios e NÃO tem desfazer no todo (só os ajustes de registro têm). Nunca entra no plano automático nem no perfil Trabalho.',
    status: 'available',
    phase: 13
  },
  {
    id: 'game-boost',
    title: 'Modo Jogo',
    description:
      'Fecha os navegadores (com todos os processos secundários) e os apps que pesam em segundo plano (nuvem, torrent, música, Creative Cloud, Widgets e outros de uma lista fixa), só depois de mostrar a lista e você confirmar. Discord, TeamSpeak e outros apps de conversa nunca são fechados. Mostra quanta memória liberou e reabre o que foi fechado com um botão.',
    status: 'available',
    phase: 14,
    home: {
      group: 'otimizar',
      route: '/app/modo-jogo',
      icon: 'modo-jogo',
      tagline: 'Fecha navegadores e apps que pesam antes de jogar. Apps de conversa ficam abertos.',
      cta: 'Abrir o Modo Jogo'
    }
  },
  {
    id: 'video-tweaks',
    title: 'Ajustes de vídeo',
    description:
      'Os ajustes do Mago Tweaks que não mexem na segurança e têm desfazer, fora do Modo Extremo: hoje, desligar o MPO (Multiplane Overlay), que costuma corrigir piscadas e travadinhas de imagem. Pede o ponto de restauração e administrador; vale depois de reiniciar.',
    status: 'available',
    phase: 14,
    home: {
      group: 'otimizar',
      route: '/app/video',
      icon: 'tela',
      tagline: 'Desligar o MPO quando a imagem pisca ou trava ao trocar de janela, com desfazer.',
      cta: 'Abrir os ajustes de vídeo'
    }
  },
  {
    id: 'cleanup',
    title: 'Limpeza',
    description:
      'Quatro limpezas num lugar só. Apps do Windows: os que vêm com o Windows, um por um, com o que cada um é; nada vem marcado, a lista é confirmada antes e eles saem só da sua conta, com Reinstalar. Temporários: Temp, Temp do Windows, Prefetch, Recentes, cache de shaders da NVIDIA e Lixeira, cada um escolhido por você. Dispositivos: remove do Gerenciador de Dispositivos o que não está mais conectado. Programas: chama o desinstalador do próprio programa e depois procura as sobras; pastas vão para a Lixeira e chaves do registro ganham uma cópia de segurança antes de sair.',
    status: 'available',
    phase: 14,
    home: {
      group: 'manter',
      route: '/app/limpeza',
      icon: 'limpeza',
      tagline: 'Temporários, dispositivos desconectados e programas, com as sobras que eles deixam.',
      cta: 'Abrir a limpeza'
    }
  },
  {
    id: 'clean-install',
    title: 'Instalação limpa',
    description:
      'Formatar o PC em duas partes. Antes: o Mago diz qual Windows instalar neste PC (edição pela sua licença, versão mais nova, requisitos), baixa o Rufus do GitHub oficial e a ISO direto da Microsoft, confere o SHA-256 de cada um com o oficial e abre o Rufus já com a ISO escolhida. Depois: atualizações, o Mago de novo, o Modo Extremo, os drivers e a otimização, na ordem certa.',
    status: 'available',
    phase: 14,
    home: {
      group: 'manter',
      route: '/app/instalacao-limpa',
      icon: 'pendrive',
      tagline: 'Pen drive de instalação do Windows: o Mago baixa o Rufus e guia cada passo.',
      cta: 'Abrir o passo a passo'
    }
  },
  {
    id: 'fps-score',
    title: 'Placar de FPS',
    description:
      'Mede o FPS de verdade enquanto você joga, com o PresentMon (da Intel, código aberto), baixado do GitHub oficial com o SHA-256 conferido. Mostra o FPS médio e o 1% e o 0,1% baixos (os piores quadros, que dão a sensação de travada) e compara duas medições. O placar pode ser salvo num arquivo para comparar depois de formatar. O PresentMon só lê os quadros: não muda nada no Windows nem no jogo.',
    status: 'available',
    phase: 15,
    home: {
      group: 'analisar',
      route: '/app/placar',
      icon: 'placar',
      tagline: 'Mede o FPS no jogo e compara antes e depois de otimizar ou formatar.',
      cta: 'Abrir o placar'
    }
  },
  {
    id: 'mago-wallpaper',
    title: 'Papel de parede do Mago',
    description:
      'A última alteração da otimização: aplica a arte do Mago em todos os monitores, preenchendo a tela, com desfazer (volta o papel de parede de antes). Aparece como uma recomendação automática que você pode desmarcar. Não é desempenho; é só visual.',
    status: 'available',
    phase: 14
  }
];
