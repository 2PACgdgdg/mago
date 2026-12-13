import type { RuleDefinition } from '../types';
import {
  amdBoardGeneration,
  boolOf,
  cpuVendorOf,
  ev,
  fail,
  intelChipsetClass,
  numberOf,
  pass,
  show,
  stringOf,
  unknown
} from '../helpers';
import { draft, NOT_MEASURED } from './draft';

/* ───────── AMD Ryzen: pacote de chipset ───────── */
export const amdChipsetDriver: RuleDefinition = {
  id: 'amd.chipset-driver',
  title: 'Drivers de chipset AMD',
  area: 'cpu',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    if (cpuVendorOf(scan) !== 'AMD') return [];
    const family = numberOf(scan.cpu.family);
    if (family === null || ![23, 25, 26].includes(family)) return []; // fora das famílias Ryzen cobertas
    const installed = boolOf(scan.software.amdChipset);
    if (installed === null) {
      return [{ kind: 'insufficient', reason: 'Não foi possível ler a lista de programas instalados para procurar o pacote de chipset da AMD.' }];
    }
    if (installed) return [{ kind: 'ok', detail: 'O pacote AMD Chipset Software está instalado.' }];

    const customPlan = stringOf(scan.power.planKind) === 'personalizado';
    const boardGen = amdBoardGeneration(stringOf(scan.board.chipset));
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'medium',
          title: 'Conferir o pacote de chipset da AMD',
          component: `${show(scan.cpu.name)} em placa ${show(scan.board.manufacturer)} ${show(scan.board.model)}`,
          what: 'Instalar (ou atualizar) o pacote "AMD Chipset Software", baixado do site da AMD ou da página de suporte do fabricante da placa-mãe.',
          why: 'O pacote "AMD Chipset Software" não aparece na lista de programas instalados. Segundo a AMD, ele reúne drivers da plataforma Ryzen, entre eles o componente "AMD Ryzen Power Plan / AMD Processor Power Management Support" (gerenciamento de energia do processador).',
          benefit: `Deixa os drivers de plataforma da AMD na versão do fabricante. O ganho pode ser nenhum se o Windows já usa drivers equivalentes. ${NOT_MEASURED}`,
          risks: 'A instalação exige administrador e pode exigir reinício. A AMD orienta fechar os aplicativos e desativar temporariamente o antivírus durante a instalação. Baixe somente do site da AMD ou do fabricante da placa.',
          restart: 'depends',
          reversible: 'yes',
          revert: 'O pacote pode ser desinstalado em Aplicativos instalados. Crie um ponto de restauração antes, se possível.',
          requiresAdmin: true,
          evidence: [
            ev('Fabricante do processador', scan.cpu.vendor),
            ev('Pacote "AMD Chipset Software"', scan.software.amdChipset),
            ev('Chipset da placa', scan.board.chipset),
            ev('Plano de energia ativo', scan.power.planName)
          ],
          compat: [
            pass('Processador AMD Ryzen', `Família CPUID ${family}.`),
            String(scan.os.architecture.value ?? '').includes('64')
              ? pass('Windows de 64 bits', 'Exigido pelo pacote.')
              : unknown('Windows de 64 bits', 'Não foi possível confirmar a arquitetura do Windows.'),
            boardGen !== null
              ? pass('Chipset AMD reconhecido', `Chipset ${show(scan.board.chipset)} deduzido do nome da placa.`)
              : unknown('Chipset AMD reconhecido', 'O chipset não pôde ser deduzido do nome da placa; use a página do fabricante da sua placa.')
          ],
          sources: ['amdChipsetInstall', 'amdChipsetNotes', 'amdDrivers'],
          caveats: [
            'A ausência do pacote na lista de programas não prova a ausência dos drivers: o Windows ou o fabricante da placa podem ter instalado componentes equivalentes.',
            ...(customPlan ? [`O seu plano de energia ativo ("${show(scan.power.planName)}") é personalizado. O Mago não troca o plano ativo sem você pedir, e o pacote pode adicionar planos da AMD.`] : [])
          ],
          measure: ['frequência média da CPU em carga', 'temperatura da CPU (quando houver sensor)'],
          manual: { summary: 'Baixar e instalar o AMD Chipset Software do fabricante.', tutorialId: 'amd.chipset-driver' }
        })
      }
    ];
  }
};

/* ───────── Intel 13ª/14ª geração desktop: microcódigo ───────── */
const INTEL_MICROCODE_MIN = 0x12f;

export const intelRaptorMicrocode: RuleDefinition = {
  id: 'intel.raptor-microcode',
  title: 'Microcódigo dos Intel Core de 13ª/14ª geração',
  area: 'cpu',
  level: 'intermediate',
  goals: 'all',
  evaluate({ scan }) {
    if (cpuVendorOf(scan) !== 'Intel') return [];
    // Modelo 0xB7 (183) = Raptor Lake-S, a variante desktop; só i5, i7 e i9 constam do artigo da Intel.
    if (numberOf(scan.cpu.family) !== 6 || numberOf(scan.cpu.model) !== 183) return [];
    const name = stringOf(scan.cpu.name) ?? '';
    if (!/\bi[579]-1[34]\d{3}/i.test(name)) return [];

    const hex = stringOf(scan.cpu.microcode);
    const microcode = hex ? Number.parseInt(hex, 16) : null;
    if (microcode !== null && microcode >= INTEL_MICROCODE_MIN) {
      return [{ kind: 'ok', detail: `O microcódigo lido (${hex}) é o 0x12F ou mais novo, que é o que a Intel recomenda para este processador. A leitura é uma estimativa.` }];
    }
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'high',
          title: 'Atualizar a BIOS para o microcódigo 0x12F ou mais novo',
          component: `${show(scan.cpu.name)} (13ª/14ª geração, desktop)`,
          what: 'Atualizar a BIOS/UEFI para uma versão que inclua o microcódigo 0x12F ou posterior (arquivo do fabricante da SUA placa) e usar, na BIOS, o perfil "Intel Default Settings".',
          why: 'A Intel identificou a causa raiz de uma instabilidade por Vmin Shift em alguns processadores desktop Core i5, i7 e i9 de 13ª e 14ª geração. A recomendação da Intel é usar uma BIOS com microcódigo 0x12F ou posterior e seguir as configurações Intel Default Settings.',
          benefit: 'Reduz o risco associado ao problema descrito pela Intel. Não é um ganho de FPS e não deve ser apresentado como tal.',
          risks: 'Atualizar a BIOS tem risco real: uma falha de energia durante a gravação pode inutilizar a placa. Use somente o arquivo do fabricante da sua placa e siga o procedimento dele. Configurações personalizadas da BIOS (como overclock) normalmente são perdidas.',
          restart: 'yes',
          reversible: 'partial',
          revert: 'Perfis de BIOS salvos podem ser restaurados; a volta a uma BIOS anterior depende do que o fabricante da placa permite.',
          evidence: [
            ev('Processador', scan.cpu.name),
            ev('Família/modelo (CPUID)', scan.cpu.model),
            ev('Microcódigo atual', scan.cpu.microcode),
            ev('Versão da BIOS', scan.board.biosVersion),
            ev('Data da BIOS', scan.board.biosDate)
          ],
          compat: [
            pass('Processador Raptor Lake desktop (i5/i7/i9 de 13ª/14ª geração)', 'Modelo CPUID 183 e nome do processador.'),
            microcode === null
              ? unknown('Microcódigo atual', 'Não foi possível ler a revisão do microcódigo; confira a versão da BIOS nas notas do fabricante da placa.')
              : fail(`Microcódigo ${hex} anterior ao 0x12F`, 'Leitura do registro do Windows (estimativa: o formato não é documentado pela Microsoft).')
          ],
          sources: ['intelVmin'],
          caveats: ['A leitura do microcódigo é uma estimativa: o formato do registro não é documentado e este projeto não o validou em hardware Intel. A página do fabricante da placa informa qual microcódigo cada BIOS contém.'],
          manual: { summary: 'Atualizar a BIOS com o arquivo do fabricante da placa e aplicar o perfil Intel Default Settings.', tutorialId: 'bios.intel-microcode-update' }
        })
      }
    ];
  }
};

/* ───────── Memória: perfil XMP (Intel) ou EXPO (AMD) ───────── */
export const memProfile: RuleDefinition = {
  id: 'mem.profile',
  title: 'Perfil de memória (XMP/EXPO)',
  area: 'memoria',
  level: 'intermediate',
  goals: ['gaming-fps', 'stutter', 'competitive', 'general', 'work'],
  evaluate({ scan }) {
    const hint = stringOf(scan.memory.profileHint);
    if (hint === 'provavelmente ativo') {
      return [{ kind: 'ok', detail: `A memória roda a ${show(scan.memory.configuredSpeedMHz, 'MT/s')}, acima dos ${show(scan.memory.ratedSpeedMHz, 'MT/s')} informados pelo módulo: um perfil XMP/EXPO provavelmente está ativo (dedução).` }];
    }
    if (hint === null) {
      return [{ kind: 'insufficient', reason: scan.memory.profileHint.note ?? 'Não foi possível comparar a velocidade configurada com a do módulo.' }];
    }

    const vendor = cpuVendorOf(scan);
    const type = stringOf(scan.memory.type);
    const socket = stringOf(scan.cpu.socket);
    const evidence = [
      ev('Velocidade configurada', scan.memory.configuredSpeedMHz, 'MT/s'),
      ev('Velocidade informada pelo módulo', scan.memory.ratedSpeedMHz, 'MT/s'),
      ev('Perfil XMP/EXPO', scan.memory.profileHint),
      ev('Tipo de memória', scan.memory.type)
    ];
    const common = {
      priority: 'medium' as const,
      component: `Memória ${show(scan.memory.type)} ${show(scan.memory.totalGB, 'GB')}`,
      restart: 'yes' as const,
      reversible: 'yes' as const,
      measure: ['velocidade da memória configurada', 'FPS médio e 1% low no mesmo jogo', 'estabilidade (sem travamentos nem telas azuis)']
    };

    if (vendor === 'AMD') {
      if (socket !== 'AM5' || type !== 'DDR5') {
        return [{ kind: 'insufficient', reason: `O Mago não tem fonte oficial catalogada para o nome do perfil de memória nesta plataforma AMD (soquete ${socket ?? 'desconhecido'}, memória ${type ?? 'desconhecida'}).` }];
      }
      return [
        {
          kind: 'recommend',
          draft: draft({
            ...common,
            category: 'manual',
            title: 'Ativar o perfil EXPO da memória na BIOS',
            what: 'Na BIOS/UEFI, selecionar o perfil EXPO do módulo (algumas placas e kits usam o nome XMP para o mesmo fim).',
            why: `A memória roda a ${show(scan.memory.configuredSpeedMHz, 'MT/s')}, abaixo dos ${show(scan.memory.ratedSpeedMHz, 'MT/s')} que o módulo informa. A AMD descreve o EXPO como perfis de overclock de memória DDR5 pré-configurados para a plataforma AM5. A comparação das velocidades é uma dedução: o Windows não lê o perfil diretamente.`,
            benefit: `A memória passa a operar na velocidade anunciada pelo fabricante do módulo. O ganho depende do uso: é mais perceptível em tarefas limitadas pela memória e não é garantido em jogos. ${NOT_MEASURED}`,
            risks: 'É um overclock de memória aprovado pelo fabricante do módulo, mas pode causar instabilidade (travamentos, telas azuis, falha de boot) e aumenta tensão e temperatura da memória. Pode exigir uma BIOS mais recente. A AMD avisa que alterar frequências, tempos ou tensão da memória fora das especificações publicadas por ela anula a garantia do produto AMD aplicável, mesmo quando habilitado por hardware ou software da AMD.',
            revert: 'Voltar a memória ao padrão (desativar o perfil) na BIOS ou carregar os padrões otimizados da BIOS; se o PC não iniciar, o fabricante da placa documenta o procedimento de recuperação.',
            evidence,
            compat: [
              pass('Plataforma AM5 com memória DDR5', `Soquete ${socket} e ${type}.`),
              unknown('O módulo tem perfil EXPO', 'O Windows não informa os perfis gravados no módulo; confira no rótulo do kit ou na lista de compatibilidade da AMD.')
            ],
            sources: ['amdExpo'],
            caveats: ['A velocidade informada pelo módulo no Windows pode ser a velocidade padrão (JEDEC), e não a do perfil.'],
            manual: { summary: 'Ativar o perfil EXPO na BIOS e testar a estabilidade.', tutorialId: 'bios.memory-profile' }
          })
        }
      ];
    }

    if (vendor === 'Intel') {
      const chipsetClass = intelChipsetClass(stringOf(scan.board.chipset));
      if (chipsetClass === 'H') {
        return [
          {
            kind: 'recommend',
            draft: draft({
              ...common,
              category: 'not-recommended',
              title: 'Ativar XMP em uma placa com chipset série H',
              what: 'Não tentar ativar o XMP sem antes confirmar, no manual da placa, que ela o suporta.',
              why: `A Intel documenta o XMP em placas das séries Z e B. O chipset desta placa (${show(scan.board.chipset)}, deduzido do nome) é da série H, que a Intel não cita nessa documentação, então não há como confirmar que a opção existe ou funciona.`,
              benefit: 'Nenhum ganho é afirmado para um recurso cujo suporte não foi confirmado.',
              risks: 'Se a placa não suportar, a opção simplesmente não aparecerá na BIOS; forçar velocidades fora do suportado pode causar instabilidade.',
              revert: 'Não se aplica: nada é alterado.',
              evidence: [...evidence, ev('Chipset da placa', scan.board.chipset)],
              compat: [fail('Chipset série Z ou B', 'A Intel documenta o XMP em placas Z e B.')],
              sources: ['intelXmp'],
              caveats: ['O chipset foi deduzido do nome da placa; confirme no manual ou no site do fabricante.']
            })
          }
        ];
      }
      return [
        {
          kind: 'recommend',
          draft: draft({
            ...common,
            category: 'manual',
            title: 'Ativar o perfil XMP da memória na BIOS',
            what: 'Na BIOS/UEFI, selecionar o perfil XMP do módulo de memória.',
            why: `A memória roda a ${show(scan.memory.configuredSpeedMHz, 'MT/s')}, abaixo dos ${show(scan.memory.ratedSpeedMHz, 'MT/s')} que o módulo informa. A Intel explica que uma memória rápida opera em velocidade padrão, abaixo da anunciada, até o XMP ser ativado. A comparação das velocidades é uma dedução: o Windows não lê o perfil diretamente.`,
            benefit: `A memória passa a operar na velocidade anunciada pelo fabricante do módulo. O ganho depende do uso e não é garantido em jogos. ${NOT_MEASURED}`,
            risks: 'É um overclock de memória validado pelo fabricante do módulo, mas pode causar instabilidade (travamentos, telas azuis, falha de boot) e aumenta tensão e temperatura da memória. A Intel observa que os módulos XMP foram testados em placas e processadores específicos e avisa que alterar a frequência ou a tensão fora das especificações da Intel pode anular a garantia do processador.',
            revert: 'Voltar ao perfil padrão na BIOS. A Intel indica que selecionar de novo o perfil padrão restaura as configurações originais da plataforma.',
            evidence: [...evidence, ev('Chipset da placa', scan.board.chipset)],
            compat: [
              chipsetClass === 'Z' || chipsetClass === 'B'
                ? pass('Chipset série Z ou B', `Chipset ${show(scan.board.chipset)} (deduzido do nome da placa); a Intel documenta o XMP nessas séries.`)
                : unknown('Chipset série Z ou B', 'O chipset não pôde ser identificado; confirme no manual da placa se há suporte a XMP.'),
              unknown('O módulo tem perfil XMP', 'O Windows não informa os perfis gravados no módulo; confira no rótulo do kit.')
            ],
            sources: ['intelXmp'],
            caveats: ['A velocidade informada pelo módulo no Windows pode ser a velocidade padrão (JEDEC), e não a do perfil.'],
            manual: { summary: 'Ativar o perfil XMP na BIOS e testar a estabilidade.', tutorialId: 'bios.memory-profile' }
          })
        }
      ];
    }
    return [{ kind: 'insufficient', reason: 'O fabricante do processador não foi identificado, então não dá para saber se o perfil se chama XMP ou EXPO.' }];
  }
};

