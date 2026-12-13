import { discreteGpus, ev } from '../engine/helpers';
import { mago, note, step, type NoteDef, type TutorialDef, type VariantDef } from './types';

const NAMES_IN_ENGLISH = mago('info', 'Os nomes de menu, botão e opção aparecem como na página oficial, em inglês. O programa em português pode mostrá-los traduzidos.');

/* ───────── Drivers de chipset AMD ───────── */

export const amdChipsetDriver: TutorialDef = {
  id: 'amd.chipset-driver',
  title: 'Instalar o AMD Chipset Software (drivers de chipset do Ryzen)',
  area: 'drivers',
  summary: 'Como baixar e instalar o pacote de drivers de chipset da AMD, a partir da página oficial.',
  mode: 'pick-best',
  context: (scan) => [ev('Processador', scan.cpu.name), ev('Chipset da placa', scan.board.chipset), ev('Pacote "AMD Chipset Software" instalado', scan.software.amdChipset)],
  variants: [
    {
      id: 'amd-install',
      label: 'Baixar e instalar',
      steps: [
        step('amdChipsetInstall', 'Abra a página "AMD Drivers and Support" (o link está nas fontes abaixo).', ['AMD Drivers and Support']),
        step('amdChipsetInstall', 'Use o seletor de produtos ("product selector") para escolher o seu chipset AMD e clique em "Submit" para ir à página de download.', ['product selector', 'Submit']),
        step('amdChipsetInstall', 'Na página de download, selecione o seu sistema operacional para ver os drivers mais recentes e clique em "Download" no pacote de drivers de chipset AMD Ryzen.', ['Download']),
        step('amdChipsetInstall', 'Para instalar, é preciso estar com a conta de administrador (ou ter direitos de administrador no PC). Salve e feche os aplicativos abertos.'),
        step('amdChipsetInstall', 'Dê um clique duplo no arquivo "AMD Chipset Software". O instalador extrai os arquivos e abre o "AMD Chipset Software Installer", que mostra a lista de drivers a instalar (há um link para ler o contrato de licença).', ['AMD Chipset Software Installer']),
        step('amdChipsetInstall', 'Quando a instalação terminar com sucesso, clique em "Close" para reiniciar o sistema.', ['Close'])
      ],
      undo: [
        step('amdChipsetInstall', 'Para desinstalar, abra "Programs and Features" e dê um clique duplo em "AMD Chipset Software"; o instalador mostra a lista de drivers a desinstalar. Ao terminar, clique em "Finish".', ['Programs and Features', 'Finish'])
      ],
      notes: [
        note('warning', 'amdChipsetInstall', 'A AMD avisa que remover componentes do driver de chipset pelo Gerenciador de Dispositivos ou com programas de terceiros tem efeitos indesejados no sistema. Desinstale só pelo instalador, como no passo de desfazer.'),
        note('info', 'amdChipsetInstall', 'A AMD sugere salvar e fechar os aplicativos e desativar temporariamente o antivírus antes de instalar, para evitar conflitos.'),
        mago('warning', 'O Mago não recomenda desligar a proteção do Windows para instalar. Se a instalação falhar, veja a seção de erros e soluções da página da AMD.'),
        note('info', 'amdChipsetInstall', 'Os passos da página foram escritos para a revisão 7 do pacote (página atualizada em 10/06/2025): a tela do instalador pode variar em versões mais novas.'),
        note('info', 'amdDrivers', 'A página "Drivers and Support" da AMD também oferece detecção automática ("Auto-Detect and Install Driver Updates") para placas Radeon e chipsets Ryzen.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

/* ───────── Drivers de vídeo: instalar (genérico) e atualizar (antigo) ───────── */

function vendorDriverVariants(): VariantDef[] {
  const officialOnly: NoteDef = mago('warning', 'Baixe drivers somente da página oficial do fabricante (os links nas fontes abaixo), nunca de sites de "atualização de drivers" de terceiros.');
  return [
    {
      id: 'nvidia',
      label: 'Placa de vídeo NVIDIA',
      when: { gpu: 'NVIDIA' },
      steps: [
        step('nvidiaDrivers', 'Abra a página "Download The Official NVIDIA Drivers".', ['Download The Official NVIDIA Drivers']),
        step(
          'nvidiaDrivers',
          'Em "Manual Driver Search", preencha "Select Product Category", "Select Product Series" e "Select Product" com o modelo da sua placa de vídeo (o Mago mostra o modelo lido acima), além do sistema operacional, do idioma e do tipo de driver ("Game Ready Driver" ou "Studio Driver"). Depois clique em "Find Drivers".',
          ['Manual Driver Search', 'Select Product Category', 'Select Product Series', 'Select Product', 'Game Ready Driver', 'Studio Driver', 'Find Drivers']
        ),
        step('nvidiaDrivers', 'Alternativa automática: a página recomenda o aplicativo "NVIDIA App" para manter os drivers atualizados.', ['NVIDIA App'])
      ],
      notes: [
        note('info', 'nvidiaDrivers', 'A página destaca o driver "Game Ready" para jogadores e o "Studio" para criadores.'),
        officialOnly,
        NAMES_IN_ENGLISH
      ]
    },
    {
      id: 'amd',
      label: 'Placa de vídeo AMD Radeon',
      when: { gpu: 'AMD' },
      steps: [
        step('amdDrivers', 'Abra a página "Drivers and Support for Processors and Graphics" da AMD.', ['Drivers and Support for Processors and Graphics']),
        step(
          'amdDrivers',
          'Em "Windows Drivers", use a opção "Auto-Detect and Install Driver Updates for AMD Radeon Series Graphics and Ryzen Chipsets": baixe e execute o programa diretamente no computador que será atualizado.',
          ['Auto-Detect and Install Driver Updates']
        ),
        step('amdDrivers', 'Ou use "Search or Browse Products" para escolher o seu produto manualmente.', ['Search or Browse Products'])
      ],
      notes: [officialOnly, NAMES_IN_ENGLISH]
    },
    {
      id: 'intel',
      label: 'Gráficos Intel',
      when: { gpu: 'Intel' },
      steps: [
        step('intelDrivers', 'Abra a página "Download Intel Drivers and Software".', ['Download Intel Drivers and Software']),
        step('intelDrivers', 'Em "Select Your Product", escolha a categoria (por exemplo, "Graphics") e o seu produto.', ['Select Your Product', 'Graphics']),
        step('intelDrivers', 'Alternativa automática: em "Automatically update your drivers and software", selecione "Get started"; a ferramenta identifica o hardware Intel e procura atualizações de drivers e software.', ['Automatically update your drivers and software', 'Get started'])
      ],
      notes: [officialOnly, NAMES_IN_ENGLISH]
    },
    {
      id: 'unknown',
      label: 'Fabricante da placa de vídeo não identificado',
      steps: [
        step('nvidiaDrivers', 'Placa NVIDIA: use a página oficial "Download The Official NVIDIA Drivers" (busca manual por produto ou o aplicativo NVIDIA App).', ['Download The Official NVIDIA Drivers']),
        step('amdDrivers', 'Placa AMD Radeon: use a página oficial "Drivers and Support for Processors and Graphics" (detecção automática ou busca de produtos).', ['Drivers and Support for Processors and Graphics']),
        step('intelDrivers', 'Gráficos Intel: use a página oficial "Download Intel Drivers and Software" (seletor de produtos ou atualização automática).', ['Download Intel Drivers and Software'])
      ],
      notes: [officialOnly, NAMES_IN_ENGLISH]
    }
  ];
}

const gpuContext: NonNullable<TutorialDef['context']> = (scan) =>
  scan.gpus.flatMap((g) => [ev(`Placa de vídeo (${g.id})`, g.name), ev('Versão do driver', g.driverVersion), ev('Data do driver', g.driverDate)]);

export const gpuInstallVendorDriver: TutorialDef = {
  id: 'gpu.install-vendor-driver',
  title: 'Instalar o driver do fabricante da placa de vídeo',
  area: 'drivers',
  summary: 'O Windows está usando um driver genérico de vídeo. Como achar e baixar o driver do fabricante da sua placa, na página oficial dele.',
  mode: 'pick-best',
  context: gpuContext,
  variants: vendorDriverVariants()
};

export const gpuUpdateDriver: TutorialDef = {
  id: 'gpu.update-driver',
  title: 'Atualizar o driver da placa de vídeo',
  area: 'drivers',
  summary: 'Como conferir e baixar um driver mais novo na página oficial do fabricante, comparando com a versão e a data que o Mago leu.',
  mode: 'pick-best',
  context: gpuContext,
  variants: vendorDriverVariants().map((v) => ({
    ...v,
    notes: [
      mago('info', 'Um driver mais novo nem sempre é melhor para o seu uso: leia as notas de versão na página do fabricante antes de atualizar, e compare com a versão e a data lidas acima.'),
      ...(v.notes ?? [])
    ]
  }))
};

/* ───────── Painéis e opções de jogos ───────── */

export const nvidiaPowerMode: TutorialDef = {
  id: 'nvidia.power-mode',
  title: 'Modo de gerenciamento de energia no Painel de Controle NVIDIA',
  area: 'gpu',
  summary: 'Como escolher "Prefer maximum performance" só para o jogo (e como voltar atrás).',
  mode: 'pick-best',
  context: (scan) => discreteGpus(scan).map((g) => ev('Placa de vídeo', g.name)),
  variants: [
    {
      id: 'nvidia-control-panel',
      label: 'Painel de Controle NVIDIA',
      when: { gpu: 'NVIDIA' },
      steps: [
        step('nvidiaRebar', 'Abra o Painel de Controle NVIDIA ("NVIDIA Control Panel").', ['NVIDIA Control Panel']),
        step(
          'nvidiaPowerMode',
          'Entre em "Manage 3D Settings". Na aba "Program Settings" você cria configurações 3D para um jogo ou aplicativo específico; a aba "Global Settings" vale para todos os programas.',
          ['Manage 3D Settings', 'Program Settings', 'Global Settings']
        ),
        step(
          'nvidiaPowerMode',
          'Em "Power management mode", escolha "Prefer maximum performance". Segundo a NVIDIA, essa opção usa a GPU só em desempenho máximo enquanto a maioria dos aplicativos 3D está rodando.',
          ['Power management mode', 'Prefer maximum performance']
        )
      ],
      undo: [
        step('nvidiaPowerMode', 'Para voltar atrás, escolha "NVIDIA driver controlled" (o driver decide) ou "Adaptive" (reduz o desempenho conforme a necessidade do aplicativo) na mesma opção.', ['NVIDIA driver controlled', 'Adaptive'])
      ],
      notes: [
        note('info', 'nvidiaPowerMode', 'Segundo a página, este controle só existe em placas GeForce série 9 e mais novas. As outras opções são "NVIDIA driver controlled", "Adaptive" e "Prefer consistent performance" (mantém um estado de desempenho consistente, usado com frequência no desenvolvimento de software).'),
        mago('warning', 'Manter a GPU em desempenho máximo implica mais consumo, mais calor e possível ruído das ventoinhas. Por isso a recomendação é aplicar só ao perfil do jogo ("Program Settings"), e não ao perfil global.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const nvidiaReflex: TutorialDef = {
  id: 'nvidia.reflex',
  title: 'Ligar o NVIDIA Reflex nos jogos compatíveis',
  area: 'gpu',
  summary: 'O Reflex é uma opção dentro de cada jogo: onde ligar e o que o guia da NVIDIA diz sobre ele.',
  mode: 'pick-best',
  context: (scan) => discreteGpus(scan).map((g) => ev('Placa de vídeo', g.name)),
  variants: [
    {
      id: 'in-game',
      label: 'No menu de opções do jogo',
      steps: [
        step('nvidiaReflex', 'Abra o menu de opções do jogo, procure a opção "NVIDIA Reflex Low Latency Mode" e coloque em "On".', ['NVIDIA Reflex Low Latency Mode'])
      ],
      notes: [
        note('info', 'nvidiaReflex', 'O guia diz que o modo funciona em placas a partir da série GTX 900 e remete a uma lista de jogos compatíveis no site da NVIDIA.'),
        note('info', 'nvidiaReflex', 'Segundo o guia, ligar o modo faz com que a CPU envie trabalho à GPU "just in time" (na hora certa) para ser renderizado.'),
        mago('info', 'A opção só existe nos jogos que têm o Reflex integrado, e o nome e o lugar exatos variam de jogo para jogo. Para desfazer, desligue a opção no mesmo menu do jogo.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

export const amdAntiLag: TutorialDef = {
  id: 'amd.anti-lag',
  title: 'Ligar o Radeon Anti-Lag no AMD Software',
  area: 'gpu',
  summary: 'As duas formas que a página da AMD cita para ligar o Anti-Lag, e os requisitos.',
  mode: 'alternatives',
  context: (scan) => scan.gpus.filter((g) => /radeon|amd/i.test(String(g.name.value ?? ''))).map((g) => ev('Placa de vídeo AMD', g.name)),
  variants: [
    {
      id: 'amd-software',
      label: 'Pelo AMD Software: Adrenalin Edition',
      steps: [
        step('amdAntiLag', 'Abra o "AMD Software: Adrenalin Edition".', ['AMD Software']),
        step('amdAntiLag', 'Para ligar em um clique, use um perfil "HYPR-RX", acessado direto da aba inicial ("home") do AMD Software.', ['HYPR-RX']),
        step('amdAntiLag', 'Ou ligue o Anti-Lag jogo a jogo, usando os "Game Profiles".', ['Game Profiles'])
      ],
      notes: [
        note('info', 'amdAntiLag', 'Requisitos segundo a página: placa Radeon RX 400 e mais nova (de consumo, dedicada) ou APU Ryzen 2000 e mais novo, com Windows 10 ou 11.'),
        note('info', 'amdAntiLag', 'A página informa compatibilidade com DirectX 9, 11 e 12 e diz que não há suporte a várias GPUs (mGPU).'),
        note('info', 'amdAntiLag', 'O "Anti-Lag 2" é uma tecnologia dentro do jogo que exige integração do desenvolvedor; a página cita Counter-Strike 2, Dota 2 e Ghost of Tsushima DIRECTOR\'S CUT.'),
        mago('info', 'A página oficial não dá o caminho dos menus dentro do AMD Software (que varia por versão), então o Mago não o inventa: procure as opções "HYPR-RX" e "Game Profiles" na interface.'),
        NAMES_IN_ENGLISH
      ]
    }
  ]
};
