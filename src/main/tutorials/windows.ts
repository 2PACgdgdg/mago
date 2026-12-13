import { VISUAL_EFFECTS } from '@shared/visual-effects';
import { ev, show } from '../engine/helpers';
import { isProtectedProcess } from '../engine/rules/work';
import { mago, note, step, type TutorialDef } from './types';

/** Os nomes entre aspas são os da página oficial, em inglês; o Windows em português mostra os equivalentes traduzidos. */
const NAMES_IN_ENGLISH = mago('info', 'Os nomes de menu e de botão aparecem como na página oficial da Microsoft, em inglês. O Windows em português mostra os equivalentes traduzidos.');

export const windowsUac: TutorialDef = {
  id: 'windows.uac',
  title: 'Reativar o Controle de Conta de Usuário (UAC)',
  area: 'windows',
  summary: 'Como voltar o UAC a um nível que pede a sua confirmação antes de programas fazerem mudanças no computador.',
  mode: 'pick-best',
  context: (scan) => [ev('UAC (EnableLUA)', scan.security.uac)],
  variants: [
    {
      id: 'control-panel',
      label: 'Pelo Painel de Controle',
      steps: [
        step('msUacSettings', 'Abra o Painel de Controle ("Control Panel") e entre em "System and Security".', ['Control Panel', 'System and Security']),
        step('msUacSettings', 'Selecione "Change User Account Control settings".', ['Change User Account Control settings']),
        step(
          'msUacSettings',
          'Mova o controle deslizante até o nível que você quer. O nível padrão, "Notify me only when apps try to make changes to my computer (default)", avisa quando programas instalam software ou mudam o computador, mas não quando é você quem muda configurações do Windows.',
          ['Notify me only when apps try to make changes to my computer']
        ),
        step('msUacSettings', 'Selecione "OK" para salvar.')
      ],
      undo: [step('msUacSettings', 'Para voltar atrás, repita os passos e mova o controle deslizante para a posição anterior.')],
      notes: [
        note('warning', 'msUacSettings', 'A posição "Never notify (Disable UAC)" desliga o UAC e, segundo a Microsoft, não é recomendada por motivos de segurança.'),
        note('info', 'msUacSettings', 'A página da Microsoft não informa se é preciso reiniciar. Se o Windows pedir, reinicie.'),
        note('info', 'msUac', 'Segundo a Microsoft, o UAC existe para limitar a capacidade de código malicioso de rodar com privilégios de administrador.'),
        mago('info', 'Muitas instalações personalizadas do Windows desligam o UAC de propósito; a decisão é sua.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsDefender: TutorialDef = {
  id: 'windows.defender',
  settingsPage: 'windows-security',
  title: 'Ligar a proteção em tempo real do Microsoft Defender',
  area: 'windows',
  summary: 'Como abrir a Segurança do Windows e ligar a proteção em tempo real contra vírus e ameaças.',
  mode: 'pick-best',
  context: (scan) => [ev('Antivírus registrados', scan.security.antivirus), ev('Microsoft Defender', scan.security.defender)],
  variants: [
    {
      id: 'windows-security',
      label: 'Pelo aplicativo Segurança do Windows',
      steps: [
        step('msWindowsSecurity', 'Procure por "Windows Security" no menu Iniciar e abra o aplicativo.', ['Windows Security']),
        step('msWindowsSecurity', 'Selecione "Virus & threat protection".', ['Virus & threat protection']),
        step('msWindowsSecurity', 'Selecione "Manage settings".', ['Manage settings']),
        step('msWindowsSecurity', 'Ligue ("On") o botão "Real-time protection".', ['Real-time protection'])
      ],
      notes: [
        note('info', 'msWindowsSecurity', 'Segundo a Microsoft, enquanto a proteção em tempo real está desligada, os arquivos que você abre ou baixa não são verificados contra ameaças.'),
        mago('warning', 'Não mantenha dois antivírus de tempo real ao mesmo tempo. Se você já usa outro antivírus de confiança, ele é quem deve ficar ativo.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsFirewall: TutorialDef = {
  id: 'windows.firewall',
  settingsPage: 'windows-security',
  title: 'Ligar o Firewall do Windows',
  area: 'windows',
  summary: 'Como ligar o Microsoft Defender Firewall nos perfis de rede em que ele está desligado.',
  mode: 'pick-best',
  context: (scan) => [ev('Firewall (todos os perfis)', scan.security.firewall)],
  variants: [
    {
      id: 'windows-security',
      label: 'Pelo aplicativo Segurança do Windows',
      steps: [
        step('msFirewall', 'Abra o aplicativo Segurança do Windows ("Windows Security") e selecione "Firewall & network protection".', ['Windows Security', 'Firewall & network protection']),
        step('msFirewall', 'Escolha um perfil de rede: "Domain network", "Private network" ou "Public network". O aplicativo indica a qual tipo você está conectado agora.', ['Domain network', 'Private network', 'Public network']),
        step('msFirewall', 'Em "Microsoft Defender Firewall", coloque a chave em "On".', ['Microsoft Defender Firewall']),
        step('msFirewall', 'Repita os dois passos anteriores para cada perfil que ainda estiver desligado.')
      ],
      notes: [
        note('warning', 'msFirewall', 'Segundo a Microsoft, desligar o Firewall do Windows pode deixar o dispositivo mais vulnerável a acesso não autorizado.'),
        note('info', 'msFirewall', 'Se a organização gerencia o dispositivo, as políticas dela podem impedir a mudança.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsFreeSpace: TutorialDef = {
  id: 'windows.free-space',
  settingsPage: 'storage',
  title: 'Liberar espaço com o Sensor de Armazenamento',
  area: 'windows',
  summary: 'Como ver o que ocupa espaço na unidade do Windows e remover arquivos temporários com segurança.',
  mode: 'pick-best',
  context: (scan) =>
    scan.storage.volumes.map((v) => ({
      label: `Unidade ${v.letter}:`,
      value: `${v.freeGB} GB livres de ${v.sizeGB} GB (${v.freePct}%)`,
      confidence: 'verified' as const,
      source: 'Windows (Get-Volume)'
    })),
  variants: [
    {
      id: 'storage-sense',
      label: 'Pelas Configurações do Windows',
      steps: [
        step('msStorageSense', 'Abra "Start" > "Settings" > "System" > "Storage".', ['Settings', 'System', 'Storage']),
        step('msStorageSense', 'Veja a barra de capacidade na página "Storage": ela fica vermelha quando falta espaço. Para revisar o que pode ser removido, use "Temporary files", em "disk usage".', ['Temporary files']),
        step('msStorageSense', 'Para outras unidades, vá em "Advanced storage settings" > "Storage used on other drives".', ['Advanced storage settings', 'Storage used on other drives']),
        step('msStorageSense', 'Para limpar na hora: em "Temporary files", marque o que quer remover e selecione "Remove files". Para apagar instalações antigas do Windows, marque antes "Previous Windows Installation(s)".', ['Remove files', 'Previous Windows Installation(s)']),
        step('msStorageSense', 'Para automatizar, ligue "Storage Sense" e selecione-o para ajustar com que frequência ele roda.', ['Storage Sense'])
      ],
      notes: [
        note('info', 'msStorageSense', 'O Sensor de Armazenamento só cuida da unidade do sistema (normalmente C:).'),
        note('warning', 'msStorageSense', 'A Lixeira é esvaziada depois do período que você definir em "Delete files in my recycle bin if they have been there for over". A pasta Downloads só é tocada se você ativar "Delete files in my Downloads folder if they haven\'t been opened for more than".'),
        note('info', 'msStorageSense', 'Arquivos da nuvem viram "online-only" (só na nuvem); segundo a página, essa configuração não apaga arquivos de forma permanente. Os marcados como "Always keep on this device" ficam de fora.'),
        mago('warning', 'Apagar arquivos pode ser irreversível: confira o que está marcado antes de remover e mantenha backup do que importa.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsGameMode: TutorialDef = {
  id: 'windows.game-mode',
  settingsPage: 'game-mode',
  title: 'Conferir o Modo de Jogo do Windows',
  area: 'windows',
  summary: 'Onde fica o Modo de Jogo e como conferir se está ligado.',
  mode: 'pick-best',
  context: (scan) => [ev('Modo de Jogo do Windows', scan.power.gameMode)],
  variants: [
    {
      id: 'settings',
      label: 'Pelas Configurações do Windows',
      steps: [step('msGameMode', 'Abra "Settings" > "Gaming" > "Game Mode" e confira se o Modo de Jogo está ligado.', ['Settings', 'Gaming', 'Game Mode'])],
      notes: [
        note('info', 'msGameMode', 'Segundo a Microsoft, o Modo de Jogo deveria estar ligado por padrão.'),
        note('info', 'msGameMode', 'A página não descreve o que o Modo de Jogo faz nem quanto ele ajuda; por isso o Mago não afirma nenhum ganho.'),
        mago('info', 'O Mago não liga o Modo de Jogo sozinho: a Microsoft não documenta o valor de registro correspondente, então a alteração fica manual.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsHags: TutorialDef = {
  id: 'windows.hags',
  settingsPage: 'graphics',
  title: 'Testar o agendamento de GPU por hardware (HAGS)',
  area: 'windows',
  summary: 'Onde fica a opção e como compará-la ligada e desligada, com o mesmo jogo e a mesma cena.',
  mode: 'pick-best',
  context: (scan) => [ev('Agendamento de GPU acelerado por hardware', scan.power.hags)],
  variants: [
    {
      id: 'settings',
      label: 'Pelas Configurações do Windows',
      steps: [
        step('msHagsBlog', 'Abra "Settings" > "System" > "Display" > "Graphics Settings".', ['Settings', 'System', 'Display', 'Graphics Settings']),
        step('msHagsBlog', 'Se a sua placa de vídeo e o seu driver suportam o agendamento por hardware, a opção aparece nessa página. Se ela não aparece, o seu computador não a suporta.'),
        step('msHagsBlog', 'Mude a opção para o estado que você quer testar. Se o Windows pedir, reinicie o computador.'),
        step('msHagsBlog', 'Jogue o mesmo jogo, na mesma cena, e compare o FPS médio, o 1% low e o tempo de quadro com o estado anterior. Fique com o estado em que o jogo roda melhor para você.')
      ],
      undo: [step('msHagsBlog', 'Para voltar atrás, volte a opção ao estado anterior na mesma página e reinicie se o Windows pedir.')],
      notes: [
        note('info', 'msHagsBlog', 'Segundo a Microsoft, o agendamento por hardware começou como um recurso opcional, desligado por padrão, e depende de uma GPU recente com um driver WDDM 2.7 ou mais novo.'),
        note('info', 'msHagsBlog', 'A Microsoft diz que não espera regressões de desempenho e que, para a maioria das pessoas, a mudança é transparente. Como o resultado varia, o Mago não afirma nenhum ganho.'),
        note('warning', 'msHagsBlog', 'O texto é de 2020. O padrão das versões atuais do Windows pode ser outro: confira o estado na própria página de configurações.'),
        mago('info', 'O Mago não liga nem desliga essa opção: a Microsoft só documenta o caminho pela interface, e o valor de registro correspondente não está documentado.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsFullscreenOptimizations: TutorialDef = {
  id: 'windows.fullscreen-optimizations',
  title: 'Desligar as otimizações de tela cheia de um jogo',
  area: 'windows',
  summary: 'Para um jogo em tela cheia com queda de desempenho ou input lag: a opção fica nas propriedades do executável dele.',
  mode: 'pick-best',
  context: (scan) => [ev('Sistema operacional', scan.os.name), ev('Versão do Windows', scan.os.displayVersion)],
  variants: [
    {
      id: 'properties',
      label: 'Pelas propriedades do executável do jogo',
      steps: [
        step('msFullscreenOptimizations', 'Clique com o botão direito no arquivo executável (.exe) do jogo e selecione "Properties".', ['Properties']),
        step('msFullscreenOptimizations', 'Abra a aba "Compatibility".', ['Compatibility']),
        step('msFullscreenOptimizations', 'Em "Settings", marque a opção que desativa as otimizações de tela cheia (a página a chama de Disable Fullscreen Optimizations).', ['Settings']),
        step('msFullscreenOptimizations', 'Clique em "Apply".', ['Apply'])
      ],
      undo: [step('msFullscreenOptimizations', 'Para voltar atrás, desmarque a mesma opção, nas mesmas propriedades, e clique em "Apply".', ['Apply'])],
      notes: [
        note('info', 'msFullscreenOptimizations', 'A Microsoft diz ter dados de desempenho indicando que quase todos os usuários que usam as otimizações de tela cheia têm desempenho igual ao da tela cheia exclusiva. Esses passos são para quem encontra queda de desempenho ou input lag.'),
        note('info', 'msFullscreenOptimizations', 'A opção vale só para o jogo em cujo executável você a marcou.'),
        mago('info', 'O Mago não marca essa opção por conta própria: a Microsoft só documenta o caminho pelas propriedades do arquivo, jogo a jogo.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsVisualEffects: TutorialDef = {
  id: 'windows.visual-effects',
  title: 'Ajustar os efeitos visuais para o melhor desempenho',
  area: 'windows',
  summary: 'A opção da Microsoft nas opções de desempenho do Windows. Ela muda mais coisas do que os seis efeitos que o Mago desliga sozinho.',
  mode: 'pick-best',
  context: (scan) => VISUAL_EFFECTS.map((e) => ev(e.label, scan.power.effects[e.id])),
  variants: [
    {
      id: 'performance-options',
      label: 'Pelas opções de desempenho do Windows',
      steps: [
        step('msPerfTips', 'Selecione "Start", digite "Adjust the appearance and performance of Windows" e abra o resultado.', ['Start', 'Adjust the appearance and performance of Windows']),
        step('msPerfTips', 'Na aba "Visual Effects", selecione "Adjust for best performance".', ['Visual Effects', 'Adjust for best performance'])
      ],
      undo: [step('msPerfTips', 'Para voltar atrás, abra a mesma janela e escolha outra opção na aba "Visual Effects".', ['Visual Effects'])],
      notes: [
        note('info', 'msPerfTips', 'Segundo a Microsoft, os efeitos visuais do Windows 11 podem usar recursos do sistema, e ajustá-los pode melhorar a resposta.'),
        mago('warning', 'Esta opção muda mais coisas do que os seis efeitos que o Mago desliga sozinho, e a Microsoft não diz quanto ela ganha. O visual do Windows fica mais simples.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsGameDvr: TutorialDef = {
  id: 'windows.game-dvr',
  settingsPage: 'game-dvr',
  title: 'Conferir a captura em segundo plano (Game DVR)',
  area: 'windows',
  summary: 'Abra a página "Game DVR" das Configurações e desligue a gravação em segundo plano se você não a usa.',
  mode: 'pick-best',
  context: (scan) => [ev('Game DVR do seu usuário (GameDVR_Enabled)', scan.power.gameDvr)],
  variants: [
    {
      id: 'settings',
      label: 'Pelas Configurações do Windows',
      steps: [
        step('msLaunchSettings', 'Abra a página "Game DVR" das Configurações do Windows. O botão ▶ do Mago abre essa página pelo endereço que a Microsoft lista para ela.', ['Game DVR']),
        step('msLaunchSettings', 'Na página, procure as opções de gravação em segundo plano e deixe-as desligadas se você não grava clipes dos seus jogos.')
      ],
      undo: [step('msLaunchSettings', 'Para voltar atrás, ligue a mesma opção de novo, na mesma página.')],
      notes: [
        note('info', 'msAllowGameDVR', 'A Microsoft descreve uma política de dispositivo (AllowGameDVR) que liga ou desliga a gravação e a transmissão de jogos do Windows, mas diz que ela só é aplicada no Windows 10 para desktop. O Mago não usa essa política.'),
        mago('info', 'O nome exato das opções de gravação e o caminho dentro da página não constam em uma página oficial que o Mago leu; por isso este passo a passo não os cita.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsStartupApps: TutorialDef = {
  id: 'windows.startup-apps',
  settingsPage: 'startup-apps',
  title: 'Revisar os programas que iniciam com o Windows',
  area: 'windows',
  summary: 'Duas formas de ver e desligar programas que abrem sozinhos quando você entra no Windows.',
  mode: 'alternatives',
  context: (scan) => [
    {
      label: 'Programas habilitados na inicialização',
      value: String(scan.startup.filter((s) => s.enabled).length),
      confidence: 'verified' as const,
      source: 'Registro do Windows e pastas de inicialização'
    }
  ],
  variants: [
    {
      id: 'settings',
      label: 'Pelas Configurações',
      steps: [
        step('msStartup', 'Selecione "Start" > "Settings" > "Apps" > "Startup".', ['Settings', 'Apps', 'Startup']),
        step('msStartup', 'Para cada programa da lista, coloque a chave em "Off" para que ele não inicie quando você entrar no Windows.'),
        step('msStartup', 'Para opções avançadas de um programa, selecione a seta ("chevron") dele.')
      ],
      undo: [step('msStartup', 'Para voltar atrás, ligue a chave do programa de novo ("On") no mesmo lugar.')],
      notes: [
        note('info', 'msStartup', 'A página só orienta a mexer no registro com cuidado: modificá-lo pode ter consequências inesperadas, então faça backup antes. Nada neste passo a passo exige editar o registro.'),
        mago('warning', 'Desabilitar não desinstala nada: o programa só deixa de abrir sozinho. O Mago não propõe desligar software de segurança nem de fabricantes de hardware (aplicativos de mouse, teclado e headset podem perder recursos como iluminação até serem abertos).'),
        NAMES_IN_ENGLISH
      ]
    },
    {
      id: 'task-manager',
      label: 'Pelo Gerenciador de Tarefas',
      steps: [
        step('msStartup', 'Clique com o botão direito no botão Iniciar e selecione "Task Manager".', ['Task Manager']),
        step('msStartup', 'Abra a aba "Startup apps".', ['Startup apps']),
        step('msStartup', 'Selecione o programa e depois "Disable" para que ele não inicie automaticamente.', ['Disable'])
      ],
      notes: [mago('warning', 'O mesmo cuidado vale aqui: o Mago não propõe desligar software de segurança nem de fabricantes de hardware.'), NAMES_IN_ENGLISH]
    }
  ]
};

export const windowsHeavyProcesses: TutorialDef = {
  id: 'windows.heavy-processes',
  title: 'Reduzir o que consome memória e roda em segundo plano',
  area: 'windows',
  summary: 'Dois métodos oficiais da Microsoft: fechar o que você não usa pelo Gerenciador de Tarefas e limitar a execução em segundo plano por aplicativo.',
  mode: 'alternatives',
  context: (scan) => [
    ev('Memória RAM instalada', scan.memory.totalGB, 'GB'),
    ev('Processos em execução', scan.processes.count),
    ...scan.processes.topMemory
      .filter((g) => !isProtectedProcess(g.name))
      .slice(0, 5)
      .map((g) => ({
        label: g.name,
        value: `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(g.memoryMB / 1024)} GB em ${g.instances} processo${g.instances === 1 ? '' : 's'}`,
        confidence: 'verified' as const,
        source: 'Windows (processos em execução, no momento da análise)'
      }))
  ],
  variants: [
    {
      id: 'task-manager',
      label: 'Fechar o que você não está usando (Gerenciador de Tarefas)',
      steps: [
        step('msPerfTips', 'Pressione Ctrl + Shift + Esc para abrir o "Task Manager".', ['Task Manager']),
        step('msPerfTips', 'Na aba "Processes", clique com o botão direito e feche os aplicativos que você não está usando.', ['Processes']),
        step('msPerfTips', 'Revise as abas "Performance" e "Startup apps" para identificar o que usa mais recursos.', ['Performance', 'Startup apps']),
        step('msPerfTips', 'Feche também os aplicativos e as abas do navegador de que você não precisa. Se o desempenho não melhorar, reinicie: "Start" > "Power" > "Restart". Depois, abra só o que for usar e feche quando terminar.', ['Start', 'Power', 'Restart'])
      ],
      notes: [
        mago('warning', 'Fechar um programa descarta o que não foi salvo nele. Não encerre processos do Windows, de segurança ou de drivers: o Mago deixa esses fora da lista e não os propõe.'),
        NAMES_IN_ENGLISH
      ]
    },
    {
      id: 'background-permissions',
      label: 'Limitar a execução em segundo plano de um aplicativo',
      steps: [
        step('msPerfTips', 'Selecione "Start" > "Settings" > "Apps" > "Installed apps".', ['Start', 'Settings', 'Apps', 'Installed apps']),
        step('msPerfTips', 'Encontre o aplicativo que você quer controlar, selecione "More options" e depois "Advanced options".', ['More options', 'Advanced options']),
        step('msPerfTips', 'Em "Background app permissions", na lista "Let this app run in the background", selecione "Never".', [
          'Background app permissions',
          'Let this app run in the background',
          'Never'
        ])
      ],
      notes: [
        note('info', 'msPerfTips', 'Segundo a Microsoft, alguns aplicativos executam processos em segundo plano mesmo sem uso, e desligar essa atividade pode melhorar o desempenho.'),
        mago('warning', 'Um aplicativo que depende de rodar em segundo plano (mensagens, sincronização de arquivos, backup) pode deixar de avisar ou sincronizar enquanto estiver fechado. Faça isso só com os que você não precisa que fiquem ativos.'),
        mago('info', 'Para voltar atrás, repita os passos e escolha outra opção na mesma lista.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const windowsUpgradeOrEsu: TutorialDef = {
  id: 'windows.upgrade-or-esu',
  settingsPage: 'windows-update',
  title: 'Windows 10 sem suporte: atualizar para o Windows 11 ou entrar no ESU',
  area: 'windows',
  summary: 'As opções oficiais da Microsoft para um PC com Windows 10 depois do fim do suporte, e como se inscrever nas atualizações de segurança estendidas.',
  mode: 'alternatives',
  context: (scan) => [ev('Sistema', scan.os.name), ev('Versão', scan.os.displayVersion), ev('Build', scan.os.build)],
  variants: [
    {
      id: 'upgrade',
      label: 'Atualizar para o Windows 11 (se o PC for elegível)',
      steps: [
        step('msWin10Eol', 'Vá em "Start" > "Settings" > "Update & Security" > "Windows Update" e selecione "Check for updates" para ver se a atualização gratuita está disponível para este PC.', ['Update & Security', 'Windows Update', 'Check for updates']),
        step('msWin10Eol', 'A página também indica o aplicativo "PC Health Check" para verificar a elegibilidade, mas não traz os passos dele.', ['PC Health Check'])
      ],
      notes: [
        note('info', 'msWin10Eol', 'Segundo a Microsoft, só PCs com Windows 10 versão 22H2 que atendem aos requisitos mínimos de hardware podem atualizar gratuitamente.'),
        note('info', 'msWin11Requirements', 'Os requisitos do Windows 11 estão na página oficial de requisitos (processador, TPM e outros).'),
        mago('warning', 'Atualizar muda o Windows inteiro: pode exigir drivers novos e reinstalar programas. Faça backup antes (veja o tutorial de backup na verificação de disco).'),
        NAMES_IN_ENGLISH
      ]
    },
    {
      id: 'esu',
      label: 'Inscrever-se nas Atualizações de Segurança Estendidas (ESU)',
      steps: [
        step('msWin10Esu', 'Vá em "Settings" > "Update & Security" > "Windows Update". Se o dispositivo for elegível, aparece um link de inscrição.', ['Update & Security', 'Windows Update']),
        step('msWin10Esu', 'Selecione "Enroll now". Se você usa uma conta local, será pedido o login com uma conta Microsoft.', ['Enroll now']),
        step('msWin10Esu', 'Escolha uma das três formas de se inscrever: sem custo adicional, se você sincroniza as configurações do PC; resgatando 1.000 pontos do "Microsoft Rewards"; ou com compra única de US$ 30 (ou o equivalente na moeda local, mais impostos, na data da conferência). Se você já faz backup das configurações do PC, o Windows só pede para inscrever o dispositivo.', ['Microsoft Rewards'])
      ],
      notes: [
        note('info', 'msWin10Esu', 'Elegibilidade segundo a página: Windows 10 versão 22H2 (Home, Pro, Pro Education ou Workstations), com a atualização mais recente instalada, uma conta Microsoft com direitos de administrador (que não seja de criança) e sem estar em domínio, em modo quiosque nem gerenciado por MDM.'),
        note('info', 'msWin10Esu', 'A cobertura vai até 12 de outubro de 2027, segundo a página. Valores e prazos podem mudar: confirme na página antes de decidir.'),
        note('info', 'msWin10Eol', 'Sem atualizações de segurança, segundo a Microsoft, o PC fica mais exposto a vírus e malware.'),
        mago('info', 'O ESU só entrega atualizações de segurança: não traz recursos novos nem suporte técnico.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const storageDiskHealth: TutorialDef = {
  id: 'storage.disk-health',
  title: 'Disco com saúde fora de "saudável": backup e verificação',
  area: 'windows',
  summary: 'Primeiro proteger os seus dados; depois ver o estado que o Windows informa e verificar o sistema de arquivos do disco.',
  mode: 'pick-best',
  context: (scan) => scan.storage.disks.map((d) => ev(`Saúde de ${show(d.name)}`, d.health)),
  variants: [
    {
      id: 'backup-and-check',
      label: 'Backup, estado de saúde e verificação',
      steps: [
        step('msWindowsBackup', 'Faça backup dos dados importantes antes de qualquer verificação. No Windows, abra o menu Iniciar, digite "backup" e abra o "Windows Backup". É preciso entrar com uma conta Microsoft (em "Settings" > "Accounts" > "Your info").', ['Windows Backup', 'Your info']),
        step('msWindowsBackup', 'Em "Folders", ligue as pastas que serão copiadas para o OneDrive (a página lista Desktop, Documents, Pictures, Videos e Music) e selecione "Back up".', ['Folders', 'Back up']),
        step('msGetPhysicalDisk', 'Para ver o estado de saúde que o Windows informa, abra o PowerShell e rode "Get-PhysicalDisk". A coluna "HealthStatus" mostra Healthy, Warning, Unhealthy ou Unknown.', ['Get-PhysicalDisk', 'HealthStatus']),
        step('msChkdsk', 'Para verificar o sistema de arquivos, abra o Prompt de Comando como administrador: no menu Iniciar, clique com o botão direito em "Command prompt" e selecione "Run as administrator".', ['Command prompt', 'Run as administrator']),
        step('msChkdsk', 'Rode "chkdsk C:" (troque a letra pela da unidade). Sem parâmetros, ele só mostra o estado do volume e não corrige nada.', ['chkdsk']),
        step('msChkdsk', 'Para corrigir erros do sistema de arquivos, use "chkdsk C: /f". Para localizar setores defeituosos e recuperar o que for legível, use "chkdsk C: /r" (inclui o /f). Se o volume estiver em uso, o Windows oferece agendar a verificação para a próxima reinicialização.', ['/f', '/r'])
      ],
      notes: [
        note('warning', 'msChkdsk', 'A Microsoft não recomenda interromper o chkdsk. Interromper não deixa o volume mais corrompido do que estava, e rodá-lo de novo verifica e deve reparar o que restar.'),
        note('info', 'msChkdsk', 'Em SSD, a página diz que rodar o chkdsk não é perigoso, mas varreduras completas repetidas (principalmente com /r) podem aumentar desnecessariamente os ciclos de gravação; para verificações ocasionais isso não é relevante.'),
        note('info', 'msWindowsBackup', 'O Backup do Windows usa o OneDrive (uma conta gratuita inclui 5 GB, segundo a página) e não funciona com contas de trabalho ou escola.'),
        mago('warning', 'Um estado diferente de "Healthy" não prova que o disco vai falhar, mas não deve ser ignorado. Evite gravar dados novos no disco até ter o backup.'),
        mago('info', 'O fabricante do disco pode ter uma ferramenta de diagnóstico própria (leitura SMART). O Mago não cita nenhuma por não ter uma fonte oficial catalogada para isso.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};
