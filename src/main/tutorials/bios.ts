import { discreteGpus, ev, show } from '../engine/helpers';
import { mago, note, step, type NoteDef, type TutorialDef } from './types';

const NAMES_IN_ENGLISH = mago('info', 'Os nomes de menu, tecla e opção aparecem como na página oficial, em inglês.');

/** Dito em todo passo a passo de BIOS: nomes e telas variam por modelo e versão. */
const BIOS_VARIES = mago(
  'warning',
  'Os nomes das opções e as telas da BIOS variam por modelo de placa e por versão de BIOS. Se algo não bater com a sua tela, pare e consulte o manual da sua placa em vez de tentar adivinhar.'
);

/** O Mago só traz passo a passo próprio de fabricante de placa cuja página oficial ele conseguiu ler por inteiro. */
const OTHER_VENDORS = mago(
  'info',
  'O Mago só traz o passo a passo próprio de fabricantes de placa-mãe cuja página oficial ele conseguiu ler por inteiro; hoje isso vale só para a ASUS. Para os demais fabricantes, as páginas oficiais bloqueiam a leitura automática, então ele não inventa os menus: use este passo a passo geral e o manual do seu modelo.'
);

const amdWarranty: NoteDef = note(
  'warning',
  'amdExpo',
  'A AMD avisa que alterar frequências, tempos ou tensão da memória fora das especificações publicadas por ela anula a garantia do produto AMD aplicável, mesmo quando habilitado por hardware ou software da AMD.'
);
const intelWarranty: NoteDef = note(
  'warning',
  'intelXmp',
  'A Intel avisa que alterar a frequência ou a tensão fora das especificações da Intel pode anular a garantia do processador.'
);

const memoryContext: NonNullable<TutorialDef['context']> = (scan) => [
  ev('Placa-mãe', scan.board.model),
  ev('Processador', scan.cpu.name),
  ev('Tipo de memória', scan.memory.type),
  ev('Velocidade configurada', scan.memory.configuredSpeedMHz, 'MT/s'),
  ev('Velocidade informada pelo módulo', scan.memory.ratedSpeedMHz, 'MT/s'),
  ev('Perfil XMP/EXPO', scan.memory.profileHint)
];

const asusMemoryNotes: NoteDef[] = [
  note('warning', 'asusExpoFaq', '"XMP Tweaked" é um perfil mais agressivo, sem garantia de estabilidade e sem suporte em todas as placas e kits. Este passo a passo não o usa.'),
  note('info', 'asusExpoFaq', 'A própria ASUS avisa que as opções e as telas podem variar conforme o modelo da placa e a versão da BIOS.'),
  note('info', 'asusExpoFaq', 'Se o perfil não carregar, a ASUS sugere: usar módulos da lista de compatibilidade (QVL) dela; em 2 ou 4 módulos, usar um kit casado e não misturar kits; testar um módulo por vez em cada slot.'),
  mago('info', 'Depois de ativar, o Mago só vê a nova velocidade na próxima análise. Compare a velocidade configurada com a informada pelo módulo.'),
  BIOS_VARIES,
  NAMES_IN_ENGLISH
];

export const biosMemoryProfile: TutorialDef = {
  id: 'bios.memory-profile',
  title: 'Ativar o perfil de memória (EXPO ou XMP) na BIOS',
  area: 'bios',
  summary: 'Como ligar o perfil de memória do fabricante do kit. Para placas ASUS há o passo a passo do fabricante; para as demais, o geral.',
  mode: 'pick-best',
  context: memoryContext,
  variants: [
    {
      id: 'asus-amd',
      label: 'Placa-mãe ASUS com processador AMD (EXPO ou DOCP)',
      when: { board: ['asus'], cpu: 'AMD' },
      steps: [
        step('asusExpoFaq', 'Descubra se o seu kit é XMP ou EXPO: nas informações de SPD da memória, na BIOS, aparece "XMP" ou "EXPO". Isso define qual opção escolher no passo 5.', ['SPD']),
        step('asusExpoFaq', 'Ligue o PC e pressione a tecla "delete" para entrar na BIOS (o "EZ Mode").', ['EZ Mode']),
        step('asusExpoFaq', 'Pressione "F7" para mudar para o "Advance Mode" (pule este passo se a BIOS já abrir nele).', ['Advance Mode']),
        step('asusExpoFaq', 'Abra a página "Ai Tweaker".', ['Ai Tweaker']),
        step('asusExpoFaq', 'Em "Ai Overclock Tuner": se a memória suporta EXPO, escolha "EXPO I"; se suporta XMP, escolha "DOCP".', ['Ai Overclock Tuner', 'EXPO I', 'DOCP']),
        step('asusExpoFaq', 'Pressione "F10", clique em "OK" e o sistema reinicia sozinho.', ['F10'])
      ],
      verify: [
        step('asusExpoFaq', 'Para conferir a velocidade: no EZ Mode da BIOS, a informação da memória mostra a frequência; no Windows, abra o Gerenciador de Tarefas ("Task Manager"), aba "Performance" > "Memory".', ['Task Manager', 'Performance'])
      ],
      undo: [
        step('asusExpoFaq', 'Se o perfil falhar ou o PC ficar instável, restaure a BIOS limpando o CMOS (CLRTC); a ASUS tem um FAQ "How to Clear CMOS" ligado a essa página.', ['CLRTC'])
      ],
      notes: [amdWarranty, ...asusMemoryNotes]
    },
    {
      id: 'asus-intel',
      label: 'Placa-mãe ASUS com processador Intel (XMP ou DOCP)',
      when: { board: ['asus'], cpu: 'Intel' },
      steps: [
        step('asusExpoFaq', 'Descubra se o seu kit é XMP ou EXPO: nas informações de SPD da memória, na BIOS, aparece "XMP" ou "EXPO". Isso define qual opção escolher no passo 5.', ['SPD']),
        step('asusExpoFaq', 'Ligue o PC e pressione a tecla "delete" para entrar na BIOS (o "EZ Mode").', ['EZ Mode']),
        step('asusExpoFaq', 'Pressione "F7" para mudar para o "Advance Mode" (pule este passo se a BIOS já abrir nele).', ['Advance Mode']),
        step('asusExpoFaq', 'Abra a página "Ai Tweaker".', ['Ai Tweaker']),
        step('asusExpoFaq', 'Em "Ai Overclock Tuner": se a memória suporta XMP, escolha "XMP I"; se suporta EXPO, escolha "DOCP".', ['Ai Overclock Tuner', 'XMP I', 'DOCP']),
        step('asusExpoFaq', 'Pressione "F10", clique em "OK" e o sistema reinicia sozinho.', ['F10'])
      ],
      verify: [
        step('asusExpoFaq', 'Para conferir a velocidade: no EZ Mode da BIOS, a informação da memória mostra a frequência; no Windows, abra o Gerenciador de Tarefas ("Task Manager"), aba "Performance" > "Memory".', ['Task Manager', 'Performance'])
      ],
      undo: [
        step('intelXmp', 'Para voltar ao padrão, selecione de novo o perfil padrão: segundo a Intel, isso restaura as configurações padrão da plataforma.'),
        step('asusExpoFaq', 'Se o PC não iniciar, restaure a BIOS limpando o CMOS (CLRTC); a ASUS tem um FAQ "How to Clear CMOS" ligado a essa página.', ['CLRTC'])
      ],
      notes: [intelWarranty, ...asusMemoryNotes]
    },
    {
      id: 'generic-amd',
      label: 'Outras placas-mãe com processador AMD (EXPO)',
      when: { cpu: 'AMD' },
      steps: [
        step('amdExpo', 'Confirme que o seu kit de memória DDR5 tem o perfil AMD EXPO: a página da AMD lista os kits e mostra se cada um suporta o EXPO, é certificado ou é compatível com XMP.', ['AMD EXPO'])
      ],
      notes: [
        mago('warning', 'A página da AMD usada pelo Mago descreve o EXPO, mas não traz o passo a passo de BIOS. Por isso o Mago não escreve os menus: procure a opção de perfil EXPO (algumas placas usam o nome XMP para o mesmo fim) no manual do seu modelo, ligue-a, salve e reinicie.'),
        amdWarranty,
        OTHER_VENDORS,
        BIOS_VARIES,
        NAMES_IN_ENGLISH
      ]
    },
    {
      id: 'generic-intel',
      label: 'Outras placas-mãe com processador Intel (XMP)',
      when: { cpu: 'Intel' },
      steps: [
        step('intelXmp', 'Confirme que a sua placa é de uma série compatível e que o seu kit é "Intel XMP certified": segundo a Intel, placas das séries Z e B têm o recurso, e os módulos certificados foram testados em placas e processadores específicos.', ['Intel XMP']),
        step('intelXmp', 'Entre na BIOS/UEFI e ative o Intel XMP. Segundo a Intel, com ele ativado o sistema aplica automaticamente as melhores configurações para a sua memória e a sua placa. O menu exato varia: veja o site do fabricante da placa.', ['Intel XMP'])
      ],
      undo: [step('intelXmp', 'Para voltar ao padrão, selecione de novo o perfil padrão: segundo a Intel, isso restaura as configurações padrão da plataforma.')],
      notes: [
        note('info', 'intelXmp', 'Segundo a Intel, módulos XMP iniciam primeiro com as configurações padrão JEDEC, até o perfil ser ativado.'),
        intelWarranty,
        OTHER_VENDORS,
        BIOS_VARIES,
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

/* ───────── Resizable BAR ───────── */

const rebarContext: NonNullable<TutorialDef['context']> = (scan) => [
  ev('Placa-mãe', scan.board.model),
  ev('Versão da BIOS', scan.board.biosVersion),
  ev('Data da BIOS', scan.board.biosDate),
  ev('Tipo de firmware', scan.board.firmware),
  ...discreteGpus(scan).flatMap((g) => [ev('Placa de vídeo dedicada', g.name), ev('Resizable BAR', g.resizableBar)]),
  ...scan.storage.disks.filter((d) => d.isSystemDisk.value === true).map((d) => ev(`Estilo de partição do disco do sistema (${show(d.name)})`, d.partitionStyle))
];

const csmWarning = mago(
  'warning',
  'Desativar o CSM e usar o modo UEFI só funciona se o Windows foi instalado no modo UEFI (disco GPT). Confira acima o tipo de firmware e o estilo de partição que o Mago leu: se o disco do sistema não for GPT, não desative o CSM sem antes buscar a orientação do fabricante.'
);

export const biosResizableBar: TutorialDef = {
  id: 'bios.resizable-bar',
  title: 'Ativar o Resizable BAR na BIOS',
  area: 'bios',
  summary: 'O que é preciso atualizar antes, como ligar a opção na BIOS e como conferir se funcionou.',
  mode: 'pick-best',
  context: rebarContext,
  variants: [
    {
      id: 'asus',
      label: 'Placa-mãe ASUS',
      when: { board: ['asus'] },
      steps: [
        step('asusResizeBarFaq', 'Antes de tudo: o Resize BAR exige, ao mesmo tempo, suporte da BIOS da placa-mãe, do VBIOS da placa de vídeo e do driver. Atualize os três para a versão mais recente.', ['VBIOS']),
        step('asusResizeBarFaq', 'Ligue o PC e pressione a tecla "delete" para entrar na BIOS (o "EZ Mode").', ['EZ Mode']),
        step('asusResizeBarFaq', 'Clique no ícone "Resize BAR" e coloque em "On".', ['Resize BAR']),
        step('asusResizeBarFaq', 'Pressione "F10", confirme com "OK" e deixe o sistema reiniciar.', ['F10'])
      ],
      verify: [
        step('asusResizeBarFaq', 'Para conferir: clique com o botão direito na área de trabalho, abra o "NVIDIA Control Panel" e vá em "Help" > "System Information". Se "Resizable BAR" mostrar "Yes", está ativo.', ['NVIDIA Control Panel', 'System Information', 'Resizable BAR']),
        step('asusResizeBarFaq', 'Outra forma: rode o "GPU-Z" como administrador; "Resizable BAR" deve mostrar "Enabled".', ['GPU-Z'])
      ],
      notes: [
        note('warning', 'asusResizeBarFaq', 'A opção "Launch CSM" precisa estar desativada ("Disabled") para o Resize BAR funcionar.'),
        note('info', 'asusResizeBarFaq', 'A página da ASUS usa uma placa de exemplo (TUF GAMING X570-PLUS) e descreve o "EZ Mode"; ela não cita as opções Above 4G Decoding nem Re-Size BAR Support (que a Intel cita no passo a passo geral), e avisa que menus e telas podem variar entre placas e versões.'),
        csmWarning,
        BIOS_VARIES,
        NAMES_IN_ENGLISH
      ]
    },
    {
      id: 'generic',
      label: 'Passo a passo geral (outras placas-mãe)',
      steps: [
        step('nvidiaRebar', 'Antes: atualize a BIOS da placa-mãe, se necessário, com uma atualização do fabricante. Segundo a NVIDIA, algumas placas de vídeo (RTX 3060 Ti, 3070, 3080 e 3090) podem exigir um VBIOS atualizado, e é preciso usar o driver Game Ready mais recente.', ['VBIOS']),
        step('intelRebar', 'Entre no menu de configuração do firmware ao ligar o PC (a Intel cita a tecla "DEL"; a tecla varia por fabricante).', ['DEL']),
        step('intelRebar', 'Desative o "CSM" ou o "Legacy Mode" e habilite o modo de boot UEFI.', ['CSM']),
        step('intelRebar', 'Defina "Above 4G Decoding" e "Re-Size BAR Support" como "Enabled" (ou "Auto", se não houver a opção "Enabled").', ['Above 4G Decoding', 'Re-Size BAR Support'])
      ],
      verify: [
        step('nvidiaRebar', 'Em placa NVIDIA: abra o "NVIDIA Control Panel" e clique em "System Information". Se "Resizable BAR" mostrar "Yes", está ativo; se mostrar "No", confira a opção na BIOS e reinicie.', ['NVIDIA Control Panel', 'System Information']),
        step('intelRebar', 'A Intel indica o aplicativo "Intel DSA" (Driver & Support Assistant) para confirmar que o Resizable BAR está ativo no seu sistema.')
      ],
      notes: [
        note('info', 'intelRebar', 'Segundo a Intel, a opção pode aparecer como Re-Size BAR, Smart Access Memory ou Clever Access Memory, conforme o fabricante.'),
        note('info', 'amdSam', 'Para a AMD (Smart Access Memory), a página cita: placa Radeon série 6000, processador Ryzen 5000 ou 3000 (exceto o Ryzen 5 3400G e o Ryzen 3 3200G) e placa-mãe série 500 com a BIOS mais recente.'),
        note('info', 'nvidiaRebar', 'Segundo a NVIDIA, no desktop o recurso depende de CPU e placa-mãe compatíveis e de uma atualização de BIOS.'),
        csmWarning,
        OTHER_VENDORS,
        BIOS_VARIES,
        NAMES_IN_ENGLISH
      ]
    }
  ]
};

/* ───────── Atualização de BIOS (microcódigo Intel 13ª/14ª geração) ───────── */

const microcodeContext: NonNullable<TutorialDef['context']> = (scan) => [
  ev('Placa-mãe', scan.board.model),
  ev('Fabricante da placa', scan.board.manufacturer),
  ev('Versão da BIOS', scan.board.biosVersion),
  ev('Data da BIOS', scan.board.biosDate),
  ev('Processador', scan.cpu.name),
  ev('Microcódigo atual', scan.cpu.microcode)
];

const flashRisk = mago(
  'warning',
  'Atualizar a BIOS tem risco real: uma falha de energia durante a gravação pode inutilizar a placa. Use somente o arquivo do fabricante da SUA placa e siga o procedimento dele. Perfis de BIOS personalizados podem ser perdidos, e voltar a uma BIOS anterior depende do que o fabricante permite.'
);

export const biosIntelMicrocodeUpdate: TutorialDef = {
  id: 'bios.intel-microcode-update',
  title: 'Atualizar a BIOS para o microcódigo 0x12F (Intel 13ª/14ª geração)',
  area: 'bios',
  summary: 'O que a Intel orienta e, para placas ASUS, o passo a passo do EZ Flash 3. Para outras placas, o passo a passo é o do fabricante.',
  mode: 'pick-best',
  context: microcodeContext,
  variants: [
    {
      id: 'asus-ez-flash',
      label: 'Placa-mãe ASUS (EZ Flash 3)',
      when: { board: ['asus'] },
      steps: [
        step('asusEzFlash3', 'Faça backup de todos os dados do disco antes de atualizar.'),
        step('asusEzFlash3', 'Use um pendrive em FAT16/32 de setor único (1 GB ou mais é recomendado). Formatar o pendrive apaga tudo o que estiver nele.'),
        step('asusEzFlash3', 'No Download Center da ASUS, informe o modelo da placa, vá em "Driver & Utility" > "BIOS & FIRMWARE" e escolha uma versão.', ['Driver & Utility', 'BIOS & FIRMWARE']),
        step('intelVmin', 'Escolha uma BIOS que contenha o microcódigo 0x12F ou posterior, como a Intel orienta (a versão de BIOS mais recente que o contenha).', ['0x12F']),
        step('asusEzFlash3', 'Salve o arquivo no pendrive, descompacte e confirme que há um arquivo ".CAP" na raiz do pendrive. Conecte o pendrive a uma porta USB da placa-mãe.', ['.CAP']),
        step('asusEzFlash3', 'Ligue o PC e, quando o logotipo da ASUS aparecer, pressione "DEL".', ['DEL']),
        step('asusEzFlash3', 'Na BIOS, pressione "F7" ou clique em "Advance Mode".', ['Advance Mode']),
        step('asusEzFlash3', 'Clique na página "Tools" e depois em "ASUS EZ Flash 3 Utilities".', ['Tools', 'ASUS EZ Flash 3 Utilities']),
        step('asusEzFlash3', 'Selecione a unidade que contém a BIOS e depois o arquivo ".CAP". Clique em "YES" na confirmação, confira as informações da BIOS e clique em "YES" de novo para iniciar.', ['YES']),
        step('asusEzFlash3', 'Quando a barra de progresso terminar e aparecer "OK", clique nele: o sistema reinicia para concluir a atualização.'),
        step('intelVmin', 'Depois de atualizar, use as configurações "Intel Default Settings" na BIOS, como a Intel orienta. O nome e o lugar delas variam por placa: consulte o manual.', ['Intel Default Settings'])
      ],
      notes: [
        note('warning', 'asusEzFlash3', 'Não desligue nem reinicie o sistema durante a atualização da BIOS: a ASUS avisa que o sistema pode falhar ao iniciar.'),
        note('info', 'asusEzFlash3', 'Segundo a página, o EZ Flash 3 vale só para placas UEFI que o têm embutido: confira na página de especificações do produto, em "Software Features".'),
        note('info', 'intelVmin', 'A Intel identificou a causa raiz de uma instabilidade por Vmin Shift em alguns processadores desktop Core de 13ª e 14ª geração e orienta usar uma BIOS com o microcódigo 0x12F ou posterior e as configurações Intel Default Settings.'),
        flashRisk,
        BIOS_VARIES,
        NAMES_IN_ENGLISH
      ]
    },
    {
      id: 'generic',
      label: 'Passo a passo geral (outras placas-mãe)',
      steps: [
        step('intelVmin', 'Use a versão de BIOS mais recente que contenha o microcódigo 0x12F ou posterior, como a Intel orienta. A versão e a data da sua BIOS atual estão acima.', ['0x12F']),
        step('intelVmin', 'Depois de atualizar, siga as configurações "Intel Default Settings" na BIOS.', ['Intel Default Settings'])
      ],
      notes: [
        mago('warning', 'A atualização em si é específica de cada fabricante de placa. Baixe a BIOS do SEU modelo exato no site do fabricante e siga o procedimento que ele publica: o Mago não inventa esse passo a passo.'),
        flashRisk,
        OTHER_VENDORS,
        BIOS_VARIES,
        NAMES_IN_ENGLISH
      ]
    }
  ]
};
