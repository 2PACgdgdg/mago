/**
 * Inventário do que o Mago guarda. É a fonte única usada pela página
 * "Configurações e privacidade" e por docs/privacidade-e-dados.md.
 * Cada fase que passar a gravar um dado novo deve registrá-lo aqui.
 */
export interface DataItem {
  id: string;
  label: string;
  /** Por que o dado é necessário. */
  purpose: string;
  /** Como é protegido. */
  protection: string;
  /** false enquanto o recurso que grava esse dado ainda não existe. */
  active: boolean;
}

export const DATA_INVENTORY: readonly DataItem[] = [
  {
    id: 'account.email',
    label: 'E-mail',
    purpose:
      'Identifica a sua conta no login. Também deixa a conta pronta para um vínculo opcional com a nuvem no futuro.',
    protection: 'Fica só no banco local, dentro da pasta de dados do seu usuário do Windows. Nunca é enviado a servidores.',
    active: true
  },
  {
    id: 'account.displayName',
    label: 'Nome de exibição',
    purpose: 'Mostrar o seu nome na interface.',
    protection: 'Banco local, no seu usuário do Windows.',
    active: true
  },
  {
    id: 'account.passwordHash',
    label: 'Hash da senha',
    purpose: 'Conferir a senha no login sem guardá-la.',
    protection:
      'A senha nunca é gravada. Guardamos apenas o resultado de scrypt (N=2^17, r=8, p=1) com sal aleatório próprio.',
    active: true
  },
  {
    id: 'account.recoveryHash',
    label: 'Hash do código de recuperação',
    purpose: 'Permitir redefinir a senha sem e-mail nem servidor.',
    protection: 'O código é mostrado uma única vez. Guardamos apenas o hash (scrypt), nunca o código.',
    active: true
  },
  {
    id: 'account.security',
    label: 'Controle de tentativas e datas',
    purpose: 'Bloqueio temporário após várias senhas erradas e exibição do último acesso.',
    protection: 'Banco local.',
    active: true
  },
  {
    id: 'audit.events',
    label: 'Registro de eventos de segurança',
    purpose: 'Histórico de cadastro, logins, falhas, trocas de senha. Não guarda e-mails nem senhas.',
    protection: 'Banco local, vinculado à sua conta e apagado junto com ela.',
    active: true
  },
  {
    id: 'hardware.scan',
    label: 'Análises do computador (hardware e Windows)',
    purpose:
      'Base das recomendações e das comparações antes e depois. Guarda modelos de componentes, drivers, configurações do Windows, programas de inicialização (só nome e caminho do executável), o tipo de início e o estado de seis serviços fixos do Windows (telemetria, Fax e Xbox), o nível de aceleração do mouse e a suspensão seletiva de USB na tomada, quais de seis efeitos visuais do Windows estão ligados, os processos que mais usam memória e CPU, as medições de uso, e quantos itens há na Lixeira e o tamanho que o Windows informa para eles (nunca os nomes dos arquivos). As 20 análises mais recentes ficam guardadas.',
    protection:
      'Banco local, vinculado à sua conta, e apagado com ela. NÃO são coletados números de série, endereços MAC, nome do computador nem nome de usuário (a pasta pessoal é trocada por %USERPROFILE%). Nunca sai do computador sem a sua ação explícita.',
    active: true
  },
  {
    id: 'preferences',
    label: 'Perfil de uso, jogo escolhido e nível de otimização',
    purpose: 'Lembrar para que você usa o PC (trabalho, jogos ou uso geral), qual jogo você escolheu e até onde ir, para gerar as recomendações.',
    protection: 'Banco local, vinculado à sua conta, e apagado com ela.',
    active: true
  },
  {
    id: 'session.remembered',
    label: 'Sessão mantida ("Manter-me conectado")',
    purpose:
      'Abrir o app já na sua conta depois de fechar ou desligar o computador, quando você marca "Manter-me conectado neste computador" no login. Desligada por padrão: sem a marca, a sessão acaba ao fechar o app.',
    protection:
      'O banco guarda só o hash do token (nunca o token), com as datas de uso e de validade. O token fica em um arquivo cifrado pelo Windows (DPAPI, via Electron safeStorage), que só o seu usuário do Windows decifra. Vale até 30 dias sem uso (renova a cada uso) e, no máximo, 90 dias. Termina ao sair da conta, ao trocar ou redefinir a senha, ao excluir a conta ou pelo botão "Encerrar sessão mantida" nas Configurações.',
    active: true
  },
  {
    id: 'onboarding.done',
    label: 'Apresentação inicial concluída',
    purpose: 'Mostrar a apresentação de boas-vindas só no primeiro acesso: guarda apenas se você concluiu ou pulou e quando.',
    protection: 'Banco local, vinculado à sua conta e apagado com ela.',
    active: true
  },
  {
    id: 'optimization.history',
    label: 'Histórico de otimizações e pontos de restauração',
    purpose:
      'Mostrar o que foi alterado e permitir desfazer. Cada execução guarda quais alterações você aprovou, o resultado de cada uma, o registro das etapas (sem nomes de arquivos) e se o ponto de restauração foi criado. As 100 execuções mais recentes ficam guardadas; você pode apagar qualquer uma do histórico.',
    protection:
      'Banco local, vinculado à sua conta, e apagado com ela. Não guarda senhas de administrador (o Windows cuida do pedido de permissão), nomes ou caminhos de arquivos apagados, nem a descrição de pontos de restauração de outros programas.',
    active: true
  },
  {
    id: 'metrics.snapshots',
    label: 'Estado do Windows antes e depois',
    purpose:
      'Comprovar com leituras reais se uma alteração teve efeito: valor da configuração, quantidade e tamanho dos arquivos temporários e espaço livre, lidos antes e depois. É também o que permite desfazer. Não são medições de desempenho.',
    protection: 'Banco local, junto do histórico da execução, e apagado com a conta. Nunca sai do computador sem a sua ação explícita.',
    active: true
  },
  {
    id: 'monitor.live',
    label: 'Leituras ao vivo do monitoramento',
    purpose: 'Mostrar uso, frequência, memória, temperatura e consumo enquanto a página Monitoramento está aberta.',
    protection:
      'Ficam só na memória, apenas enquanto a página está aberta, e somem ao sair dela. Não são gravadas, não entram na exportação e nunca saem do computador.',
    active: true
  },
  {
    id: 'network.consent',
    label: 'Permissão para consultar a internet',
    purpose: 'Lembrar se você ligou a consulta às fontes oficiais de notas de atualização dos jogos (desligada por padrão) e quando.',
    protection: 'Banco local, vinculada à sua conta, apagada com ela e incluída na exportação. Enquanto estiver desligada, o Mago não faz nenhuma conexão.',
    active: true
  },
  {
    id: 'patchnotes.cache',
    label: 'Notas de atualização guardadas',
    purpose:
      'Mostrar as últimas notas dos jogos sem uma nova consulta e quando você está sem internet. Guarda, de cada publicação oficial, o título, a data, as primeiras linhas e o endereço (dados públicos), e quando foram lidas.',
    protection: 'Banco local, vinculado à sua conta, apagado com ela ou pelo botão "Apagar notas guardadas", e incluído na exportação.',
    active: true
  },
  {
    id: 'network.tools',
    label: 'Permissão para acionar o winget e o Windows Update',
    purpose:
      'Lembrar se você deixou o Mago acionar o winget (programas) e o Windows Update (atualizações e drivers do Windows). Com ela ligada, o Mago consulta versões e, só se você clicar em "Atualizar tudo" e confirmar a lista, roda "winget upgrade --all". Desligada por padrão. Quem se conecta, nesse caso, é a ferramenta da Microsoft.',
    protection: 'Banco local, vinculada à sua conta, apagada com ela e incluída na exportação. Enquanto estiver desligada, o Mago não aciona nenhuma dessas ferramentas.',
    active: true
  },
  {
    id: 'updates.live',
    label: 'Resultado das verificações de atualização',
    purpose: 'Mostrar quais programas, atualizações e drivers têm versão mais nova. A lista de programas instalados revela o que você usa, por isso ela é tratada com cuidado.',
    protection: 'Só na memória, enquanto o app está aberto e a conta está conectada; some ao sair da conta ou fechar o app. Não é gravada nem entra na exportação.',
    active: true
  },
  {
    id: 'updates.upgrade-run',
    label: 'Resultado da última atualização de programas ("Atualizar tudo" ou o ▶ de um programa)',
    purpose:
      'Deixar você consultar depois o que o winget fez: de cada programa, nome, versão de antes e de depois e o resultado (atualizado, falhou ou ignorado), mais as últimas linhas da saída do winget (no máximo 400, sem barras de progresso). Só o resultado da última operação fica guardado.',
    protection:
      'Banco local, vinculado à sua conta, apagado com ela e incluído na exportação. A lista de programas revela o que você usa, por isso só a última operação é mantida e não há cópia fora do computador.',
    active: true
  },
  {
    id: 'network.log',
    label: 'Registro das consultas desta sessão',
    purpose: 'Mostrar exatamente a quais endereços o Mago se conectou, quando e com que resultado.',
    protection: 'Só na memória, até 50 consultas; some ao fechar o app. Nunca é gravado.',
    active: true
  },
  {
    id: 'monitor.measurements',
    label: 'Medições de desempenho',
    purpose:
      'Comparar o computador antes e depois de uma otimização com números lidos de verdade. Cada medição (só quando você pede) guarda média, mínimo e máximo de cada leitura numa janela de 30 segundos, mais o nome das GPUs e dos discos. Não guarda nomes de programas.',
    protection:
      'Banco local, vinculado à sua conta. As 30 mais recentes ficam guardadas; você pode apagar cada uma, e todas somem com a conta. Entram na exportação dos seus dados.',
    active: true
  },
  {
    id: 'tools.processes',
    label: 'Programas abertos (Modo Jogo)',
    purpose: 'Mostrar o que está aberto e quanta memória usa, para você escolher o que fechar antes de jogar, e reabrir depois o que o Modo Jogo fechou.',
    protection: 'Só na memória, enquanto o app está aberto. O caminho dos programas fechados some ao fechar o Mago. Não é gravado nem entra na exportação.',
    active: true
  },
  {
    id: 'cleanup.registry-backups',
    label: 'Cópias das chaves do registro removidas (Limpeza)',
    purpose: 'Deixar você restaurar a chave de um programa desinstalado, se ela fizer falta: cada arquivo .reg tem o conteúdo da chave antes de sair.',
    protection: 'Arquivos em %LOCALAPPDATA%\\Mago\\backups\\registro, no seu usuário do Windows. Não entram no banco nem na exportação, e o Mago nunca os apaga: você apaga quando quiser.',
    active: true
  },
  {
    id: 'media.rufus',
    label: 'Rufus baixado (Instalação limpa)',
    purpose: 'Abrir o Rufus para criar o pen drive sem baixar de novo.',
    protection: 'Um arquivo em Downloads\\Mago, baixado só quando você pede, do GitHub oficial. O tamanho e o SHA-256 são conferidos antes de cada abertura. Você pode apagá-lo quando quiser.',
    active: true
  },
  {
    id: 'media.iso',
    label: 'ISO do Windows e o Fido (Instalação limpa)',
    purpose: 'Criar o pen drive de instalação do Windows sem baixar a ISO de novo.',
    protection:
      'A ISO (cerca de 7 GB) fica em Downloads\\Mago, baixada só quando você pede, direto do servidor da Microsoft, e só é aceita se o SHA-256 bater com o que a Microsoft publica. O Fido (script do autor do Rufus que pede o link à Microsoft) fica na pasta de dados do Mago, com o hash conferido. A Microsoft recebe o pedido como qualquer download do site dela; o Mago não manda nenhum dado seu. Você pode apagar a ISO quando quiser.',
    active: true
  },
  {
    id: 'apps.removed',
    label: 'Apps do Windows que você removeu pelo Mago',
    purpose: 'Mostrar a lista "Removidos por você" e reinstalar cada app com um clique.',
    protection: 'Banco local, vinculado à sua conta e apagado com ela. Guarda o nome do app, o nome do pacote, a pasta do pacote dentro de WindowsApps e a data. Some da lista quando você reinstala o app.',
    active: true
  },
  {
    id: 'fps.results',
    label: 'Medições do Placar de FPS',
    purpose: 'Mostrar o seu placar e comparar uma medição com outra.',
    protection:
      'Banco local, vinculado à sua conta e apagado com ela. Guarda o nome que você deu, a data, o nome do programa medido (ex.: o .exe do jogo) e os números (FPS e tempos de quadro). O arquivo bruto do PresentMon é apagado assim que o resumo é feito. O PresentMon fica na pasta de dados do Mago, com o hash conferido antes de cada uso. Salvar o placar num arquivo só acontece quando você pede, no lugar que você escolhe.',
    active: true
  },
  {
    id: 'admin.access',
    label: 'Acesso de administrador (só no app do dono)',
    purpose: 'Lembrar que esta conta, neste PC, liberou a receita exata do Mago Tweaks no Modo Extremo.',
    protection:
      'Banco local, vinculado à sua conta e apagado com ela. Guarda só uma marca da credencial e a data (ou, na conta do dono, se ele desligou o próprio acesso), nunca o usuário nem a senha de administrador. A credencial (hash scrypt) vai dentro do app só no instalador pessoal de quem a define, e nele a primeira conta criada já é a do dono; as versões publicadas no GitHub não têm acesso de administrador.',
    active: true
  },
  {
    id: 'wallpaper.previous',
    label: 'Papel de parede do Mago e o papel de parede anterior',
    purpose: 'A arte fica numa pasta fixa para o Windows não perder o caminho dela. O caminho do papel de parede que você usava fica no histórico daquela execução, para o desfazer voltar a ele.',
    protection: 'A imagem fica na pasta de dados do app. O caminho anterior fica no banco local, no histórico da execução, e é apagado com a conta.',
    active: true
  }
];

export interface PrivacySummary {
  dataDir: string;
  databaseFile: string;
  accountCreatedAt: number;
  auditEventCount: number;
  inventory: readonly DataItem[];
  /** Estado de rede e telemetria: hoje o app não faz nenhuma das duas. */
  telemetry: 'none';
  /**
   * 'off': nem o Mago nem ferramentas acionadas por ele se conectam. 'official-sources-only': a pessoa ligou a leitura de notas e o Mago só
   * fala com os endereços oficiais fixos. 'microsoft-tools-only': ela liberou o winget e o Windows Update (que se conectam por conta própria).
   * 'official-sources-and-microsoft-tools': as duas permissões.
   */
  networkRequests: 'off' | 'official-sources-only' | 'microsoft-tools-only' | 'official-sources-and-microsoft-tools';
}
