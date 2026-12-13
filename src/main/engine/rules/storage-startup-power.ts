import type { RecommendationItem } from '@shared/recommendations';
import type { RuleDefinition } from '../types';
import { boolOf, ev, fail, intelGeneration, numberOf, pass, show, stringOf, unknown, cpuVendorOf } from '../helpers';
import { draft, NOT_MEASURED } from './draft';

const GB = 1024;

/* ───────── Armazenamento ───────── */

/** TRIM desativado com SSD instalado. */
export const storageTrimOff: RuleDefinition = {
  id: 'storage.trim-off',
  title: 'TRIM do SSD',
  area: 'armazenamento',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const ssds = scan.storage.disks.filter((d) => d.mediaType.value === 'SSD');
    if (ssds.length === 0) return [];
    const trim = boolOf(scan.storage.trim);
    if (trim === null) return [{ kind: 'insufficient', reason: 'Não foi possível consultar o estado do TRIM.' }];
    if (trim) return [{ kind: 'ok', detail: 'O TRIM está ativo para volumes NTFS, que é o padrão do Windows.' }];

    const spaces = scan.storage.disks.some((d) => d.bus.value === 'Spaces');
    const allNtfs = scan.storage.volumes.length > 0 && scan.storage.volumes.every((v) => v.fileSystem === 'NTFS');
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'medium',
          title: 'Ativar o TRIM para o SSD',
          component: `SSD ${ssds.map((d) => show(d.name)).join(', ')}`,
          what: 'Executar `fsutil behavior set DisableDeleteNotify 0`, que ativa o TRIM (notificação de exclusão) para volumes NTFS.',
          why: 'Segundo a Microsoft, o TRIM vem ativado por padrão no NTFS, a menos que um administrador o desative. Aqui ele está desativado e há SSD instalado.',
          benefit: `Devolve o comportamento padrão do Windows para SSDs. O efeito prático é gradual: o Mago não o apresenta como ganho imediato de velocidade. ${NOT_MEASURED}`,
          risks: 'A Microsoft observa que alguns dispositivos podem ter queda de desempenho quando a notificação de exclusão (TRIM) está ativada; nesse caso ela pode ser desligada de novo, e o Mago faz isso se você pedir. O comando, sem indicar o sistema de arquivos, vale para NTFS e ReFS v1; no ReFS v2 o TRIM vem desativado por padrão e tem outro comando, que o Mago não altera.',
          restart: 'no',
          reversible: 'yes',
          revert: 'O Mago guarda o valor anterior e o restaura com `fsutil behavior set DisableDeleteNotify 1`.',
          requiresAdmin: true,
          evidence: [ev('TRIM (NTFS)', scan.storage.trim), ...ssds.map((d) => ev(`Disco ${show(d.name)}`, d.mediaType))],
          compat: [
            pass('Há SSD instalado', 'Tipo de mídia lido do Windows.'),
            allNtfs ? pass('Volumes em NTFS', 'Todos os volumes fixos usam NTFS.') : unknown('Volumes em NTFS', 'Há volumes com outro sistema de arquivos; o ajuste só afeta o NTFS.'),
            spaces ? fail('Sem Storage Spaces', 'Um disco é um espaço de armazenamento: a Microsoft recomenda outro comportamento nesse caso.') : pass('Sem Storage Spaces', 'Nenhum disco é um espaço de armazenamento.')
          ],
          sources: ['msFsutil'],
          measure: ['estado do TRIM (fsutil behavior query DisableDeleteNotify)'],
          action: { id: 'storage.enable-trim', executable: false }
        })
      }
    ];
  }
};

/** Pouco espaço livre em algum volume. */
export const storageLowSpace: RuleDefinition = {
  id: 'storage.low-space',
  title: 'Espaço livre nos volumes',
  area: 'armazenamento',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const volumes = scan.storage.volumes.filter((v) => v.sizeGB > 0);
    if (volumes.length === 0) return [{ kind: 'insufficient', reason: 'Nenhum volume foi listado pelo Windows.' }];
    const low = volumes.filter((v) => v.freePct < 10 || (v.freeGB < 20 && v.freePct < 20));
    if (low.length === 0) {
      return [{ kind: 'ok', detail: `Todos os volumes têm espaço livre confortável (o menor tem ${Math.min(...volumes.map((v) => v.freePct))}% livre).` }];
    }
    const items: RecommendationItem[] = low.map((v) => ({
      label: `Unidade ${v.letter}:`,
      detail: `${v.freeGB} GB livres de ${v.sizeGB} GB (${v.freePct}%)`,
      protected: false
    }));
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'medium',
          title: `Liberar espaço em ${low.map((v) => `${v.letter}:`).join(', ')}`,
          component: `Volume${low.length > 1 ? 's' : ''} ${low.map((v) => `${v.letter}:`).join(', ')}`,
          what: 'Liberar espaço nos volumes listados: o Sensor de Armazenamento do Windows remove arquivos temporários e itens da Lixeira, e você pode revisar o que mais ocupa espaço.',
          why: 'Os volumes listados estão com menos de 10% livres, ou com menos de 20 GB e menos de 20% livres.',
          benefit: 'Mais espaço livre. A Microsoft descreve o Sensor de Armazenamento como a ferramenta para remover arquivos temporários e liberar espaço. Nenhum ganho de desempenho é afirmado.',
          risks: 'Apagar arquivos pode ser irreversível: confira o que está sendo removido e mantenha um backup do que importa.',
          restart: 'no',
          reversible: 'partial',
          revert: 'Itens enviados à Lixeira podem ser restaurados enquanto ela não for esvaziada; o restante, não.',
          evidence: low.map((v) => ({ label: `Unidade ${v.letter}:`, value: `${v.freePct}% livre (${v.freeGB} GB)`, confidence: 'verified' as const, source: 'Windows (Get-Volume)' })),
          sources: ['msStorageSense'],
          items,
          measure: ['espaço livre em GB'],
          manual: { summary: 'Usar o Sensor de Armazenamento e revisar o que ocupa espaço.', tutorialId: 'windows.free-space', settingsPage: 'storage' }
        })
      }
    ];
  }
};

/** Limpeza da pasta temporária do usuário. */
export const storageTempCleanup: RuleDefinition = {
  id: 'storage.temp-cleanup',
  title: 'Arquivos temporários',
  area: 'armazenamento',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const total = numberOf(scan.storage.temp.userMB);
    const old = numberOf(scan.storage.temp.userOldMB);
    if (total === null || old === null) {
      return [{ kind: 'insufficient', reason: 'Não foi possível medir a pasta de arquivos temporários do usuário.' }];
    }
    if (total < GB && old < GB / 2) {
      return [{ kind: 'ok', detail: `Os arquivos temporários do usuário ocupam ${show(scan.storage.temp.userMB, 'MB')}, pouco para justificar uma limpeza.` }];
    }
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'low',
          title: 'Limpar arquivos temporários antigos do usuário',
          component: 'Pasta temporária do usuário',
          what: `Apagar da pasta temporária do usuário os arquivos que não foram modificados nos últimos 7 dias (${show(scan.storage.temp.userOldMB, 'MB')}). Arquivos em uso são ignorados.`,
          why: `A pasta temporária ocupa ${show(scan.storage.temp.userMB, 'MB')}, dos quais ${show(scan.storage.temp.userOldMB, 'MB')} não foram tocados há mais de 7 dias. A Microsoft descreve a remoção de arquivos temporários como uma das funções do Sensor de Armazenamento.`,
          benefit: `Libera ${show(scan.storage.temp.userOldMB, 'MB')} de espaço; os programas recriam o que precisarem. Nenhum ganho de desempenho é afirmado.`,
          risks: 'A exclusão não pode ser desfeita. Um programa que guardou algo importante só na pasta temporária pode perder esse conteúdo. Por isso a ação exige uma confirmação específica, mesmo dentro de um lote aprovado.',
          restart: 'no',
          reversible: 'no',
          revert: 'Não há como restaurar arquivos apagados desta forma. Se houver dúvida, use a limpeza manual e revise o que será removido.',
          evidence: [ev('Temporários do usuário', scan.storage.temp.userMB, 'MB'), ev('Com mais de 7 dias', scan.storage.temp.userOldMB, 'MB')],
          compat: [pass('Pasta do próprio usuário', 'A limpeza só toca a pasta temporária do usuário atual, não a do Windows.')],
          sources: ['msStorageSense'],
          caveats: scan.storage.temp.userMB.note ? [scan.storage.temp.userMB.note] : [],
          measure: ['espaço livre em GB'],
          action: { id: 'storage.clean-user-temp', executable: false }
        })
      }
    ];
  }
};

/** Disco que o Windows não considera saudável. */
export const storageDiskHealth: RuleDefinition = {
  id: 'storage.disk-health',
  title: 'Saúde dos discos',
  area: 'armazenamento',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const disks = scan.storage.disks;
    if (disks.length === 0) return [{ kind: 'insufficient', reason: 'Nenhum disco foi listado pelo Windows.' }];
    const known = disks.filter((d) => d.health.value !== null);
    if (known.length === 0) return [{ kind: 'insufficient', reason: 'O Windows não informou a saúde dos discos.' }];
    const bad = known.filter((d) => d.health.value !== 'Saudável');
    if (bad.length === 0) return [{ kind: 'ok', detail: `O Windows classifica ${known.length === 1 ? 'o disco' : 'os discos'} como ${known.length === 1 ? 'saudável' : 'saudáveis'}.` }];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'high',
          title: `O Windows não considera ${bad.length === 1 ? 'um disco saudável' : 'alguns discos saudáveis'}`,
          component: bad.map((d) => show(d.name)).join(', '),
          what: 'Fazer backup dos dados importantes agora e verificar o disco com a ferramenta do fabricante.',
          why: 'O estado de saúde informado pelo Windows (Healthy, Warning, Unhealthy ou Unknown) está fora de "saudável". Por si só isso não prova uma falha, mas é um aviso que não deve ser ignorado.',
          benefit: 'Proteger os seus dados. Não é uma otimização de desempenho.',
          risks: 'Nenhum risco na verificação. Evite gravar dados novos no disco até ter um backup.',
          restart: 'no',
          reversible: 'yes',
          revert: 'Não se aplica: a recomendação não altera nada no sistema.',
          evidence: bad.map((d) => ev(`Saúde de ${show(d.name)}`, d.health)),
          sources: ['msGetPhysicalDisk'],
          items: bad.map((d) => ({ label: show(d.name), detail: `Saúde: ${show(d.health)}`, protected: false })),
          manual: { summary: 'Copiar os dados e verificar o disco.', tutorialId: 'storage.disk-health' }
        })
      }
    ];
  }
};

/* ───────── Inicialização ───────── */

/** Fabricantes de hardware e software de segurança: o Mago não propõe mexer. */
const PROTECTED_PUBLISHER = /(microsoft|nvidia|advanced micro devices|\bamd\b|intel|realtek|asus)/i;
const PROTECTED_NAME = /(defender|security|antiv|vanguard|anti-?cheat|battleye|easyanticheat|open-?shell|classic ?shell|onedrive)/i;

export const startupReview: RuleDefinition = {
  id: 'startup.review',
  title: 'Programas de inicialização',
  area: 'inicializacao',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const enabled = scan.startup.filter((s) => s.enabled);
    if (scan.startup.length === 0) return [{ kind: 'ok', detail: 'Nenhum programa de inicialização foi encontrado nos locais verificados.' }];
    const isProtected = (s: (typeof enabled)[number]) => PROTECTED_PUBLISHER.test(s.publisher ?? '') || PROTECTED_NAME.test(s.name);
    const optional = enabled.filter((s) => !isProtected(s));
    if (optional.length < 3) {
      return [{ kind: 'ok', detail: `${enabled.length} programa${enabled.length === 1 ? '' : 's'} habilitado${enabled.length === 1 ? '' : 's'} na inicialização, ${optional.length} opcional${optional.length === 1 ? '' : 'is'}: pouco para justificar uma revisão.` }];
    }
    const items: RecommendationItem[] = [
      ...optional.map((s) => ({ label: s.name, detail: `${s.publisher ?? 'fabricante desconhecido'} (${s.exePath || 'caminho não identificado'})`, protected: false })),
      ...enabled.filter(isProtected).map((s) => ({
        label: s.name,
        detail: `${s.publisher ?? 'fabricante desconhecido'}: não proposto (hardware, segurança ou componente do sistema)`,
        protected: true
      }))
    ];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'low',
          title: `Revisar ${optional.length} programas opcionais que iniciam com o Windows`,
          component: 'Programas de inicialização',
          what: 'Revisar a lista e desabilitar o que você não precisa ter aberto desde o login, em Configurações > Aplicativos > Inicialização (ou na aba Aplicativos de inicialização do Gerenciador de Tarefas), como a Microsoft descreve.',
          why: `${enabled.length} programas estão habilitados na inicialização, ${optional.length} deles opcionais. Quanto mais programas abrem sozinhos, mais memória e processamento são usados em segundo plano logo após o login.`,
          benefit: `Pode reduzir o uso de memória e de CPU em segundo plano depois do login. O efeito depende de cada programa e a decisão do que é dispensável é sua. ${NOT_MEASURED}`,
          risks: 'Desabilitar não desinstala nada: o programa só deixa de abrir sozinho. Aplicativos de periféricos (mouse, teclado, headset) podem ficar sem recursos como iluminação ou perfis até serem abertos. Por isso o Mago não propõe desativar software de segurança nem de fabricantes de hardware.',
          restart: 'no',
          reversible: 'yes',
          revert: 'Habilite o programa de novo no mesmo lugar.',
          evidence: [{ label: 'Programas habilitados na inicialização', value: `${enabled.length} (${optional.length} opcionais)`, confidence: 'verified', source: 'Registro do Windows e pastas de inicialização' }],
          compat: [pass('Programas de segurança e de hardware ficam de fora', 'A lista marca como "não proposto" o que é de fabricante de hardware ou de segurança.')],
          sources: ['msStartup'],
          items,
          caveats: ['A lista não inclui tarefas agendadas nem serviços, que também podem iniciar com o Windows.'],
          measure: ['memória em uso depois do login', 'tempo de inicialização (quando o Windows o registrar)'],
          manual: { summary: 'Revisar os programas de inicialização nas Configurações do Windows.', tutorialId: 'windows.startup-apps', settingsPage: 'startup-apps' }
        })
      }
    ];
  }
};

/* ───────── Energia ───────── */

/** Estado máximo do processador abaixo de 100% na tomada, em desktop. */
export const powerCpuMaxLimited: RuleDefinition = {
  id: 'power.cpu-max-limited',
  title: 'Estado máximo do processador',
  area: 'energia',
  level: 'intermediate',
  goals: ['gaming-fps', 'stutter', 'competitive', 'general', 'work'],
  evaluate({ scan }) {
    const max = numberOf(scan.power.cpuMaxPctAC);
    if (max === null) return [{ kind: 'insufficient', reason: 'Não foi possível ler o estado máximo do processador do plano de energia.' }];
    if (max >= 100) return [{ kind: 'ok', detail: 'O estado máximo do processador está em 100% na tomada: sem limite imposto pelo plano de energia.' }];

    const portable = boolOf(scan.platform.portable);
    if (portable === true) return []; // em notebook, limitar o processador pode ser uma escolha legítima de bateria e temperatura
    if (portable === null) {
      return [{ kind: 'insufficient', reason: `O estado máximo do processador está em ${max}%, mas não dá para saber se este é um notebook (onde limitar pode ser intencional).` }];
    }
    // Com o plano de Economia de energia ativo, o limite vem do próprio plano: a recomendação de trocar de plano cuida disso.
    if (stringOf(scan.power.planKind) === 'economia de energia') return [];
    const hybridIntel = cpuVendorOf(scan) === 'Intel' && (intelGeneration(scan) ?? 0) >= 12;
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'medium',
          title: `Remover o limite de ${max}% do processador no plano de energia`,
          component: `Plano de energia "${show(scan.power.planName)}"`,
          what: 'Voltar o "Estado máximo do processador" do plano ativo, na tomada, para 100% (powercfg /setacvalueindex ... PROCTHROTTLEMAX 100).',
          why: `O plano ativo limita o processador a ${max}% do desempenho máximo enquanto o computador está ligado na tomada. Segundo a Microsoft, o ajuste é uma porcentagem do desempenho máximo do processador, de 0 a 100%; em 100% não há limite imposto pelo plano.`,
          benefit: `Remove um teto que impede o processador de usar toda a sua capacidade em cargas pesadas. ${NOT_MEASURED}`,
          risks: 'Mais consumo e mais temperatura sob carga pesada, com possível aumento do ruído das ventoinhas.',
          restart: 'no',
          reversible: 'yes',
          revert: `O Mago guarda o valor anterior (${max}%) e o restaura se você pedir.`,
          requiresAdmin: true,
          evidence: [ev('Estado máximo na tomada', scan.power.cpuMaxPctAC, '%'), ev('Plano ativo', scan.power.planName), ev('Equipamento portátil', scan.platform.portable)],
          compat: [
            scan.platform.portable.confidence === 'estimated'
              ? unknown('Equipamento desktop', 'Dedução: sem bateria e com chassi de desktop. Se for um notebook, ignore esta recomendação.')
              : pass('Equipamento desktop', 'Sem bateria detectada.'),
            pass('Valor lido do plano de energia ativo', 'A alteração vale só para o plano ativo.')
          ],
          sources: ['msMaxPerformance', 'msPowercfg'],
          caveats: hybridIntel
            ? ['Em processadores Intel híbridos (núcleos P e E), há relatos de comunidade de que essa configuração afeta os tipos de núcleo de forma diferente; a Microsoft não confirma isso, então confira o efeito depois.']
            : [],
          measure: ['frequência média da CPU sob carga', 'temperatura da CPU (quando houver sensor)'],
          action: { id: 'power.set-max-processor-state', executable: false }
        })
      }
    ];
  }
};

/** Plano de Economia de energia ativo em desktop: voltar ao plano Equilibrado, que é o padrão do Windows. */
export const powerSaverPlan: RuleDefinition = {
  id: 'power.saver-plan',
  title: 'Plano de energia ativo',
  area: 'energia',
  level: 'intermediate',
  goals: ['gaming-fps', 'stutter', 'competitive', 'general', 'work'],
  evaluate({ scan }) {
    const kind = stringOf(scan.power.planKind);
    if (kind === null) return [{ kind: 'insufficient', reason: 'Não foi possível identificar o plano de energia ativo.' }];
    if (kind !== 'economia de energia') {
      return [{ kind: 'ok', detail: 'O plano de energia ativo ("' + show(scan.power.planName) + '") não é o de Economia de energia, então não há o que trocar. O Mago não altera planos personalizados.' }];
    }
    const portable = boolOf(scan.platform.portable);
    if (portable === true) return []; // em notebook, economizar energia pode ser uma escolha legítima
    if (portable === null) {
      return [{ kind: 'insufficient', reason: 'O plano ativo é o de Economia de energia, mas não dá para saber se este é um notebook (onde ele pode ser intencional).' }];
    }
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'medium',
          title: 'Trocar o plano de Economia de energia pelo Equilibrado',
          component: 'Plano de energia "' + show(scan.power.planName) + '"',
          what: 'Ativar o plano de energia Equilibrado, que é o padrão do Windows (powercfg /setactive SCHEME_BALANCED). Só muda qual plano está ativo: nenhum plano é editado ou apagado.',
          why: 'O plano ativo é o de Economia de energia. A Microsoft descreve o plano Equilibrado como a configuração padrão, com boa eficiência energética e impacto mínimo no desempenho, e descreve a Economia de energia como um plano que limita o desempenho para economizar energia, "não recomendado sem testes completos para garantir que o desempenho é adequado".',
          benefit: 'Volta ao comportamento padrão do Windows, sem o limite de desempenho do plano de Economia de energia. ' + NOT_MEASURED,
          risks: 'Mais consumo de energia e, sob carga, mais calor e mais ruído das ventoinhas do que no plano de Economia de energia. Se o computador estava nesse plano de propósito, a troca vai contra essa escolha.',
          restart: 'no',
          reversible: 'yes',
          revert: 'O Mago guarda o plano que estava ativo e o reativa se você pedir (powercfg /setactive com o código do plano anterior).',
          requiresAdmin: true,
          evidence: [ev('Plano de energia ativo', scan.power.planName), ev('Tipo do plano', scan.power.planKind), ev('Equipamento portátil', scan.platform.portable)],
          compat: [
            scan.platform.portable.confidence === 'estimated'
              ? unknown('Equipamento desktop', 'Dedução: sem bateria e com chassi de desktop. Se for um notebook, ignore esta recomendação.')
              : pass('Equipamento desktop', 'Sem bateria detectada.'),
            pass('O plano ativo é o padrão "Economia de energia" do Windows', 'Identificado pelo código (GUID) do plano, não pelo nome.')
          ],
          sources: ['msPowerPlans', 'msPowercfg'],
          caveats: [
            'A tabela de planos está na documentação do Windows Server; os planos internos têm os mesmos nomes no Windows para PC, mas a página citada não repete a tabela para o Windows cliente.',
            'Se a energia é controlada pela BIOS do fabricante, trocar o plano do Windows pode não ter efeito (nota da própria Microsoft).'
          ],
          measure: ['plano de energia ativo', 'frequência média da CPU sob carga (não medida pelo Mago)'],
          action: { id: 'power.set-balanced-plan', executable: false }
        })
      }
    ];
  }
};

/** Lixeira com itens: esvaziar libera espaço, mas é definitivo. */
export const storageRecycleBin: RuleDefinition = {
  id: 'storage.recycle-bin',
  title: 'Lixeira',
  area: 'armazenamento',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const items = numberOf(scan.storage.temp.recycleBinItems);
    if (items === null) return [{ kind: 'insufficient', reason: 'O Windows não informou a Lixeira deste usuário na análise.' }];
    if (items === 0) return [{ kind: 'ok', detail: 'A Lixeira está vazia.' }];
    const sizeNote = scan.storage.temp.recycleBinMB.note ? [scan.storage.temp.recycleBinMB.note] : [];
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'low',
          title: `Esvaziar a Lixeira (${items.toLocaleString('pt-BR')} ${items === 1 ? 'item' : 'itens'})`,
          component: 'Lixeira do usuário',
          what: `Apagar definitivamente o que está na Lixeira do seu usuário (${items.toLocaleString('pt-BR')} ${items === 1 ? 'item' : 'itens'}), como o comando "Esvaziar Lixeira" do Windows (Clear-RecycleBin -Force).`,
          why: 'A Lixeira guarda arquivos apagados que continuam ocupando espaço nas unidades até ela ser esvaziada. A Microsoft descreve o cmdlet Clear-RecycleBin como equivalente a "Esvaziar Lixeira" do Windows, e o Sensor de Armazenamento também libera itens da Lixeira.',
          benefit: 'Libera o espaço que esses arquivos ocupam. O tamanho que o Windows informa é aproximado, e nenhum ganho de desempenho é afirmado.',
          risks: 'O que sai da Lixeira não volta. Se houver algo que você ainda quer, restaure antes. Por isso a ação exige uma confirmação específica.',
          restart: 'no',
          reversible: 'no',
          revert: 'Não há como restaurar o que foi apagado da Lixeira. Se houver dúvida, abra a Lixeira e confira antes.',
          evidence: [ev('Itens na Lixeira', scan.storage.temp.recycleBinItems), ev('Tamanho informado pelo Windows', scan.storage.temp.recycleBinMB, 'MB')],
          compat: [pass('Só a Lixeira do seu usuário', 'O comando esvazia a Lixeira do usuário atual, não a de outros usuários do computador.')],
          sources: ['msClearRecycleBin', 'msShellSpecialFolders', 'msStorageSense'],
          caveats: sizeNote,
          measure: ['itens na Lixeira', 'espaço livre em GB'],
          action: { id: 'storage.empty-recycle-bin', executable: false }
        })
      }
    ];
  }
};

/**
 * Plano Equilibrado ativo em desktop, no perfil de jogos: oferece o Alto desempenho. É opcional e tem custo (energia e calor), dito na
 * recomendação. Notebook fica de fora (bateria e calor), e o plano de Economia de energia tem a sua própria recomendação.
 */
export const powerHighPerformance: RuleDefinition = {
  id: 'power.high-performance',
  title: 'Plano de energia Alto desempenho',
  area: 'energia',
  level: 'intermediate',
  goals: ['gaming-fps', 'stutter', 'competitive'],
  evaluate({ scan }) {
    const kind = stringOf(scan.power.planKind);
    if (kind === null) return [{ kind: 'insufficient', reason: 'Não foi possível identificar o plano de energia ativo.' }];
    if (kind === 'alto desempenho') return [{ kind: 'ok', detail: 'O plano de energia Alto desempenho já está ativo.' }];
    // Economia de energia tem a sua recomendação (voltar ao Equilibrado); planos personalizados o Mago não troca.
    if (kind !== 'equilibrado') return [];
    const portable = boolOf(scan.platform.portable);
    if (portable === true) return []; // em notebook, o plano Equilibrado protege a bateria e a temperatura
    if (portable === null) {
      return [{ kind: 'insufficient', reason: 'O plano ativo é o Equilibrado, mas não dá para saber se este é um notebook (onde o plano Alto desempenho pesa na bateria e no calor).' }];
    }
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'low',
          title: 'Ativar o plano de energia Alto desempenho',
          component: 'Plano de energia "' + show(scan.power.planName) + '"',
          what: 'Ativar o plano de energia Alto desempenho do Windows (powercfg /setactive SCHEME_MIN). Só muda qual plano está ativo: nenhum plano é editado ou apagado.',
          why: 'A Microsoft descreve o plano Alto desempenho como o que aumenta o desempenho ao custo de um consumo de energia alto, para aplicativos de baixa latência e sensíveis a mudanças de desempenho do processador, e o Equilibrado como o padrão, com impacto mínimo no desempenho. Na página de dicas de desempenho, ela diz que, se o consumo de energia não é problema, o modo de energia "Melhor desempenho" pode ajudar a CPU a render mais quando necessário. Aqui o plano ativo é o Equilibrado, o computador é um desktop e o perfil escolhido é de jogos.',
          benefit: 'Segundo a Microsoft, o plano troca energia por desempenho. Em processadores recentes a diferença costuma ser pequena e varia por jogo, e o Mago não a mediu neste computador. ' + NOT_MEASURED,
          risks: 'Mais consumo de energia e, sob carga e em repouso, mais calor e ruído das ventoinhas, porque o processador passa mais tempo em frequências altas. Num desktop bem refrigerado costuma ser aceitável; se não gostar, desfaça.',
          restart: 'no',
          reversible: 'yes',
          revert: 'O Mago guarda o plano que estava ativo (Equilibrado) e o reativa se você pedir (powercfg /setactive com o código do plano anterior).',
          requiresAdmin: true,
          evidence: [ev('Plano de energia ativo', scan.power.planName), ev('Tipo do plano', scan.power.planKind), ev('Equipamento portátil', scan.platform.portable)],
          compat: [
            scan.platform.portable.confidence === 'estimated'
              ? unknown('Equipamento desktop', 'Dedução: sem bateria e com chassi de desktop. Se for um notebook, ignore esta recomendação.')
              : pass('Equipamento desktop', 'Sem bateria detectada.'),
            pass('O plano ativo é o Equilibrado padrão do Windows', 'Identificado pelo código (GUID) do plano, não pelo nome.'),
            unknown('O plano Alto desempenho existe neste Windows', 'Alguns computadores o escondem. O Mago confere na hora de executar e, se ele não existir, não cria nenhum plano.')
          ],
          sources: ['msPowerPlans', 'msPowercfg', 'msPerfTips'],
          caveats: [
            'A tabela de planos está na documentação do Windows Server; os planos internos têm os mesmos nomes no Windows para PC, mas a página citada não repete a tabela para o Windows cliente.',
            'No Windows 11, as Configurações têm também o "Modo de energia" (Melhor desempenho), que é outro recurso. O Mago troca o plano clássico de energia, não o modo de energia.',
            'Se a energia é controlada pela BIOS do fabricante, trocar o plano do Windows pode não ter efeito (nota da própria Microsoft).'
          ],
          measure: ['plano de energia ativo', 'frequência média da CPU sob carga (não medida pelo Mago)', 'temperatura da CPU (quando houver sensor)'],
          action: { id: 'power.set-high-performance-plan', executable: false }
        })
      }
    ];
  }
};
