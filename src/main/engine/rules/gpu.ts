import type { GpuInfo, ScanResult } from '@shared/scan';
import type { RuleDefinition, RuleResult } from '../types';
import type { SourceId } from '../sources';
import {
  amdBoardGeneration,
  boolOf,
  cpuVendorOf,
  discreteGpus,
  ev,
  fail,
  gpuName,
  gpuVendorOf,
  intelGeneration,
  nvidiaModel,
  pass,
  radeonRxSeries,
  reflexSupport,
  ryzenSeries,
  show,
  stringOf,
  unknown
} from '../helpers';
import { draft, NOT_MEASURED } from './draft';

const DAY_MS = 86_400_000;

function driverSources(gpu: GpuInfo): SourceId[] {
  const vendor = gpuVendorOf(gpu);
  if (vendor === 'NVIDIA') return ['nvidiaDrivers'];
  if (vendor === 'AMD') return ['amdDrivers'];
  if (vendor === 'Intel') return ['intelDrivers'];
  return ['nvidiaDrivers', 'amdDrivers', 'intelDrivers'];
}

/** Para cada GPU dedicada (ou a única GPU do equipamento), uma chamada. */
function eachGpu(scan: ScanResult, fn: (gpu: GpuInfo) => RuleResult[]): RuleResult[] {
  return discreteGpus(scan).flatMap((gpu) => fn(gpu).map((r) => ({ ...r, key: gpu.id })));
}

/* ───────── Driver genérico do Windows ───────── */
const BASIC_DRIVER = /Microsoft Basic (Display|Render)|Adaptador de v[ií]deo b[aá]sico da Microsoft/i;

export const gpuNoVendorDriver: RuleDefinition = {
  id: 'gpu.no-vendor-driver',
  title: 'Driver de vídeo do fabricante',
  area: 'gpu',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const basic = scan.gpus.filter((g) => BASIC_DRIVER.test(gpuName(g)));
    if (basic.length === 0) {
      return [{ kind: 'ok', detail: 'Nenhuma placa de vídeo está usando o driver genérico do Windows (Microsoft Basic Display Adapter).' }];
    }
    return basic.map((gpu): RuleResult => ({
      kind: 'recommend',
      key: gpu.id,
      draft: draft({
        category: 'manual',
        priority: 'high',
        title: 'Instalar o driver de vídeo do fabricante',
        component: `${gpuName(gpu)} (ID PCI ${show(gpu.pciIds)})`,
        what: 'Instalar o driver do fabricante da placa de vídeo (NVIDIA, AMD ou Intel), baixado do site oficial ou da página do fabricante do equipamento.',
        why: 'O Windows está usando o driver genérico "Microsoft Basic Display Adapter" em vez do driver do fabricante da GPU. O ID PCI da placa indica o fabricante correto para o download.',
        benefit: `Troca o driver genérico pelo do fabricante, que habilita os recursos da placa de vídeo. ${NOT_MEASURED}`,
        risks: 'A instalação pode exigir reinício e deixar a tela piscar. Baixe apenas do site oficial do fabricante e crie um ponto de restauração antes, se possível.',
        restart: 'depends',
        reversible: 'yes',
        revert: 'O driver pode ser desinstalado em Aplicativos instalados ou revertido no Gerenciador de Dispositivos.',
        requiresAdmin: true,
        evidence: [ev('Adaptador de vídeo', gpu.name), ev('ID PCI', gpu.pciIds), ev('Versão do driver', gpu.driverVersion)],
        compat: [pass('Fabricante identificado pelo ID PCI', `ID PCI ${show(gpu.pciIds)}.`)],
        sources: driverSources(gpu),
        manual: { summary: 'Baixar e instalar o driver do fabricante da GPU.', tutorialId: 'gpu.install-vendor-driver' }
      })
    }));
  }
};

/* ───────── Driver de vídeo antigo ───────── */
export const gpuDriverOld: RuleDefinition = {
  id: 'gpu.driver-old',
  title: 'Idade do driver de vídeo',
  area: 'gpu',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    const targets = discreteGpus(scan).length > 0 ? discreteGpus(scan) : scan.gpus.length === 1 ? scan.gpus : [];
    return targets
      .filter((g) => !BASIC_DRIVER.test(gpuName(g)))
      .flatMap((gpu): RuleResult[] => {
        const date = stringOf(gpu.driverDate);
        const ms = date ? Date.parse(date) : NaN;
        if (Number.isNaN(ms)) return [{ kind: 'insufficient', key: gpu.id, reason: `Não foi possível ler a data do driver de ${gpuName(gpu)}.` }];
        const age = Math.floor((scan.finishedAt - ms) / DAY_MS);
        if (age <= 365) return [{ kind: 'ok', key: gpu.id, detail: `O driver de ${gpuName(gpu)} tem ${age} dias (pacote de ${date}).` }];
        return [
          {
            kind: 'recommend',
            key: gpu.id,
            draft: draft({
              category: 'manual',
              priority: 'low',
              title: `Verificar se há driver de vídeo mais novo para ${gpuName(gpu)}`,
              component: `${gpuName(gpu)}, driver ${show(gpu.driverVersion)}`,
              what: 'Consultar no site ou no aplicativo do fabricante se existe um driver mais recente e ler as notas de versão antes de atualizar.',
              why: `O pacote do driver instalado é de ${date}, com mais de um ano. O Mago não consulta a internet, então não sabe se existe uma versão mais nova: esta é só uma indicação para você verificar.`,
              benefit: `Eventuais correções e suporte a jogos lançados depois. ${NOT_MEASURED}`,
              risks: 'Um driver novo também pode introduzir problemas. Leia as notas de versão e crie um ponto de restauração antes de atualizar. O Mago não atualiza drivers sozinho nesta fase.',
              restart: 'depends',
              reversible: 'yes',
              revert: 'O driver anterior pode ser reinstalado a partir da página do fabricante ou revertido no Gerenciador de Dispositivos.',
              evidence: [ev('Data do driver', gpu.driverDate), ev('Versão do driver', gpu.driverVersion)],
              compat: [pass('GPU com driver do fabricante', 'O driver instalado não é o genérico do Windows.')],
              sources: driverSources(gpu),
              caveats: ['Idade do pacote não significa defeito: um driver antigo pode funcionar perfeitamente.'],
              manual: { summary: 'Verificar e, se fizer sentido, atualizar o driver pelo fabricante.', tutorialId: 'gpu.update-driver' }
            })
          }
        ];
      });
  }
};

/* ───────── Resizable BAR / Smart Access Memory ───────── */
const REBAR_GOALS = ['gaming-fps', 'competitive', 'stutter'] as const;

export const gpuResizableBar: RuleDefinition = {
  id: 'gpu.rebar',
  title: 'Resizable BAR',
  area: 'gpu',
  level: 'intermediate',
  goals: REBAR_GOALS,
  evaluate({ scan }) {
    return eachGpu(scan, (gpu): RuleResult[] => {
      const vendor = gpuVendorOf(gpu);
      const name = gpuName(gpu);

      if (vendor === 'AMD') {
        return [{ kind: 'insufficient', reason: `Esta versão não lê o estado do Resizable BAR (Smart Access Memory) em placas Radeon, então ${name} não pôde ser avaliada.` }];
      }
      if (vendor !== 'NVIDIA') return [];
      const model = nvidiaModel(name);
      if (!model || model.line !== 'RTX' || model.series < 30) return []; // a fonte oficial trata das RTX série 30 em diante

      const state = boolOf(gpu.resizableBar);
      if (state === null) return [{ kind: 'insufficient', reason: gpu.resizableBar.note ?? `Não foi possível avaliar o Resizable BAR de ${name}.` }];
      if (state) return [{ kind: 'ok', detail: `${name}: a janela BAR1 cobre a VRAM, comportamento de Resizable BAR ativo (dedução a partir do nvidia-smi).` }];

      const cpu = cpuVendorOf(scan);
      const checks = [
        model.series === 30
          ? pass('GPU GeForce RTX série 30 ou mais nova', 'A página oficial da NVIDIA trata do Resizable BAR nas RTX série 30.')
          : unknown('GPU GeForce RTX série 30 ou mais nova', 'A fonte citada descreve a série 30; séries mais novas não são detalhadas ali. O estado se confere no Painel de Controle NVIDIA (Informações do sistema).')
      ];
      let blocked = false;
      if (cpu === 'AMD') {
        const series = ryzenSeries(scan);
        const exclusion = /3400G|3200G/i.test(show(scan.cpu.name));
        const cpuOk = series !== null && series >= 3000 && !exclusion;
        const boardGen = amdBoardGeneration(stringOf(scan.board.chipset));
        checks.push(
          series === null
            ? unknown('Ryzen 3000 ou mais novo', 'A série do processador não pôde ser identificada.')
            : cpuOk
              ? pass('Ryzen 3000 ou mais novo', `${show(scan.cpu.generation)}; é o requisito que a AMD publica para o SAM.`)
              : fail('Ryzen 3000 ou mais novo', exclusion ? 'A AMD exclui o Ryzen 5 3400G e o Ryzen 3 3200G.' : 'Processador anterior à série 3000.')
        );
        checks.push(
          boardGen === 'newer-or-500'
            ? pass('Placa série 500 ou mais nova', `Chipset ${show(scan.board.chipset)} (deduzido do nome da placa).`)
            : boardGen === 'older'
              ? fail('Placa série 500 ou mais nova', `Chipset ${show(scan.board.chipset)} (deduzido do nome da placa) é anterior à série 500 citada pela AMD.`)
              : unknown('Placa série 500 ou mais nova', 'O chipset não pôde ser identificado.')
        );
        blocked = checks.some((c) => c.result === 'fail');
      } else {
        const gen = cpu === 'Intel' ? intelGeneration(scan) : null;
        checks.push(
          unknown(
            'Processador e placa com suporte',
            `A NVIDIA exige que CPU, chipset e placa suportem o recurso e não publica uma lista única${gen ? ` (processador Intel de ${gen}ª geração)` : ''}; confira o manual da placa.`
          )
        );
      }

      const needsVbios = /\b30(60 Ti|70|80|90)\b/.test(name);
      const evidence = [ev('Resizable BAR', gpu.resizableBar), ev('GPU', gpu.name), ev('Processador', scan.cpu.name), ev('Chipset da placa', scan.board.chipset)];

      if (blocked) {
        return [
          {
            kind: 'recommend',
            draft: draft({
              category: 'not-recommended',
              priority: 'low',
              title: `Ativar o Resizable BAR em ${name} nesta plataforma`,
              component: `${name} com ${show(scan.cpu.name)}`,
              what: 'Não procurar o Resizable BAR na BIOS desta placa antes de confirmar, no manual dela, que o recurso é suportado.',
              why: 'A plataforma não atende aos requisitos que a AMD publica para o recurso equivalente (Smart Access Memory): processador Ryzen 3000 ou mais novo e placa série 500 ou mais nova. Sem suporte, a opção pode não existir na BIOS.',
              benefit: 'Nenhum ganho é afirmado para um recurso cujo suporte não foi confirmado.',
              risks: 'Atualizar a BIOS só para tentar habilitar o recurso tem risco e pode não adiantar.',
              restart: 'no',
              reversible: 'yes',
              revert: 'Não se aplica: nada é alterado.',
              evidence,
              compat: checks,
              sources: ['nvidiaRebar', 'amdSam'],
              caveats: ['Os requisitos da AMD são para as placas Radeon; a NVIDIA não publica uma lista própria. Se o manual da sua placa descreve o recurso, vale o manual.']
            })
          }
        ];
      }

      return [
        {
          kind: 'recommend',
          draft: draft({
            category: 'manual',
            priority: 'medium',
            title: `Ativar o Resizable BAR em ${name}`,
            component: `${name} (BAR1 de ${show(gpu.resizableBar)})`,
            what: 'Na BIOS/UEFI, ativar o Resizable BAR (em muitas placas, junto com "Above 4G Decoding") e confirmar depois no Painel de Controle NVIDIA, em Informações do sistema.',
            why: `${gpu.resizableBar.note ?? 'A janela BAR1 está no tamanho padrão.'} Esta é uma dedução a partir do nvidia-smi. A NVIDIA descreve o recurso como dependente de CPU, chipset e placa compatíveis, de BIOS atualizada e do driver.`,
            benefit: 'Situacional: a NVIDIA habilita o recurso por jogo, por perfis do driver, porque em alguns títulos o desempenho cai com ele ligado. O ganho não é garantido e não foi medido neste computador.',
            risks: `Alterar a BIOS pode afetar a inicialização. ${needsVbios ? 'Segundo a NVIDIA, este modelo pode precisar de atualização de VBIOS; a atualização é arriscada e deve usar só a ferramenta do fabricante da sua placa de vídeo.' : 'Alguns modelos de RTX série 30 precisam de atualização de VBIOS (a NVIDIA detalha quais); confira se o seu é um deles.'}`,
            restart: 'yes',
            reversible: 'yes',
            revert: 'Desativar a opção na BIOS ou carregar os padrões da BIOS; se o PC não iniciar, siga o procedimento de recuperação do fabricante da placa.',
            evidence,
            compat: checks,
            sources: cpu === 'AMD' ? ['nvidiaRebar', 'amdSam'] : ['nvidiaRebar'],
            caveats: ['O estado atual é uma dedução: compara a janela BAR1 com a VRAM, e não uma leitura direta do recurso.'],
            measure: ['FPS médio e 1% low no mesmo jogo, com a opção ligada e desligada'],
            manual: { summary: 'Ativar o Resizable BAR na BIOS e conferir no Painel de Controle NVIDIA.', tutorialId: 'bios.resizable-bar' }
          })
        }
      ];
    });
  }
};

/* ───────── NVIDIA Reflex ───────── */
export const gpuReflex: RuleDefinition = {
  id: 'gpu.reflex',
  title: 'NVIDIA Reflex',
  area: 'gpu',
  level: 'intermediate',
  goals: ['competitive', 'gaming-fps'],
  evaluate({ scan, goal }) {
    return eachGpu(scan, (gpu): RuleResult[] => {
      if (gpuVendorOf(gpu) !== 'NVIDIA') return [];
      const name = gpuName(gpu);
      const support = reflexSupport(name);
      if (support === null) return [{ kind: 'insufficient', reason: `Não foi possível confirmar se ${name} é compatível com o NVIDIA Reflex (a fonte cita as GeForce GTX 900 e mais novas).` }];
      if (!support) {
        return [
          {
            kind: 'recommend',
            draft: draft({
              category: 'not-recommended',
              priority: 'low',
              title: `NVIDIA Reflex em ${name}`,
              component: name,
              what: 'Não procurar a opção Reflex nos jogos: esta GPU é anterior às GeForce GTX 900.',
              why: 'A NVIDIA informa que o Reflex funciona em placas GeForce GTX 900 e mais novas.',
              benefit: 'Não se aplica.',
              risks: 'Nenhum: nada é alterado.',
              restart: 'no',
              reversible: 'yes',
              revert: 'Não se aplica.',
              evidence: [ev('GPU', gpu.name)],
              compat: [fail('GeForce GTX 900 ou mais nova', 'Requisito informado pela NVIDIA.')],
              sources: ['nvidiaReflex']
            })
          }
        ];
      }
      return [
        {
          kind: 'recommend',
          draft: draft({
            category: 'manual',
            priority: goal === 'competitive' ? 'medium' : 'low',
            title: 'Ativar o NVIDIA Reflex nos jogos compatíveis',
            component: name,
            what: 'Ativar a opção NVIDIA Reflex (Low Latency) nas configurações de vídeo de cada jogo que a ofereça.',
            why: 'Você escolheu priorizar a latência e esta GPU é compatível. Segundo a NVIDIA, o Reflex faz a CPU enviar trabalho à GPU "no momento certo" para renderização, o que reduz a latência do sistema; ele é ligado dentro de cada jogo, e o jogo precisa suportá-lo.',
            benefit: `Menor latência do sistema nos jogos compatíveis. O efeito varia por jogo e não foi medido neste computador. ${NOT_MEASURED}`,
            risks: 'É uma opção do próprio jogo e se desfaz no mesmo menu. O guia da NVIDIA só descreve ligar o "NVIDIA Reflex Low Latency Mode" em "On"; se o seu jogo oferecer outras variações, o Mago não tem fonte para descrevê-las.',
            restart: 'no',
            reversible: 'yes',
            revert: 'Desative a opção no menu do jogo.',
            evidence: [ev('GPU', gpu.name), ev('Versão do driver', gpu.driverVersion)],
            compat: [pass('GeForce GTX 900 ou mais nova', `${name}.`), unknown('O jogo suporta Reflex', 'Só o próprio jogo informa; a NVIDIA mantém a lista de jogos compatíveis.')],
            sources: ['nvidiaReflex'],
            measure: ['latência do sistema (analisador Reflex ou métrica do jogo)', 'FPS médio e 1% low'],
            manual: { summary: 'Ligar o Reflex no menu de vídeo de cada jogo compatível.', tutorialId: 'nvidia.reflex' }
          })
        }
      ];
    });
  }
};

/* ───────── AMD Radeon Anti-Lag ───────── */
export const gpuAntiLag: RuleDefinition = {
  id: 'gpu.antilag',
  title: 'AMD Radeon Anti-Lag',
  area: 'gpu',
  level: 'intermediate',
  goals: ['competitive', 'gaming-fps'],
  evaluate({ scan, goal }) {
    return eachGpu(scan, (gpu): RuleResult[] => {
      if (gpuVendorOf(gpu) !== 'AMD') return [];
      const name = gpuName(gpu);
      const series = radeonRxSeries(name);
      if (series === null) return [{ kind: 'insufficient', reason: `Não foi possível identificar a série de ${name} para confirmar a compatibilidade com o Anti-Lag.` }];
      if (series < 4) {
        return [
          {
            kind: 'recommend',
            draft: draft({
              category: 'not-recommended',
              priority: 'low',
              title: `AMD Radeon Anti-Lag em ${name}`,
              component: name,
              what: 'Não procurar o Anti-Lag no AMD Software: esta GPU é anterior à série Radeon RX 400.',
              why: 'A AMD informa compatibilidade com placas Radeon RX 400 e mais novas.',
              benefit: 'Não se aplica.',
              risks: 'Nenhum: nada é alterado.',
              restart: 'no',
              reversible: 'yes',
              revert: 'Não se aplica.',
              evidence: [ev('GPU', gpu.name)],
              compat: [fail('Radeon RX 400 ou mais nova', 'Requisito publicado pela AMD.')],
              sources: ['amdAntiLag']
            })
          }
        ];
      }
      const adrenalin = boolOf(scan.software.amdAdrenalin);
      const amdGpus = scan.gpus.filter((g) => gpuVendorOf(g) === 'AMD').length;
      return [
        {
          kind: 'recommend',
          draft: draft({
            category: 'manual',
            priority: goal === 'competitive' ? 'medium' : 'low',
            title: 'Ativar o AMD Radeon Anti-Lag',
            component: name,
            what: 'No AMD Software: Adrenalin Edition, ativar o Radeon Anti-Lag para os jogos desejados (e usar o Anti-Lag 2 nos jogos que o integram).',
            why: 'Você escolheu priorizar a latência e esta GPU é compatível. A AMD descreve o Anti-Lag como uma tecnologia para reduzir o atraso de entrada em jogos DirectX 9, 11 e 12; o Anti-Lag 2 exige integração do desenvolvedor do jogo.',
            benefit: `Menor atraso de entrada nos jogos compatíveis. O efeito varia por jogo e não foi medido neste computador. ${NOT_MEASURED}`,
            risks: 'Recursos que atuam no driver podem se comportar de forma diferente em cada jogo (inclusive os que têm anti-cheat). Teste em cada jogo e desative se notar problemas.',
            restart: 'no',
            reversible: 'yes',
            revert: 'Desative o Anti-Lag no AMD Software.',
            evidence: [ev('GPU', gpu.name), ev('Pacote AMD Software: Adrenalin', scan.software.amdAdrenalin)],
            compat: [
              pass('Radeon RX 400 ou mais nova', `${name}.`),
              adrenalin === true ? pass('AMD Software: Adrenalin Edition instalado', 'Encontrado na lista de programas.') : unknown('AMD Software: Adrenalin Edition instalado', 'O pacote não aparece na lista de programas; o Anti-Lag fica nele. Pode haver driver sem o aplicativo.'),
              amdGpus > 1 ? unknown('Sem várias GPUs AMD', 'A AMD informa que não há suporte a várias GPUs (mGPU); este computador tem mais de uma GPU AMD.') : pass('Sem várias GPUs AMD', 'Só uma GPU AMD detectada.')
            ],
            sources: ['amdAntiLag'],
            measure: ['latência de entrada percebida', 'FPS médio e 1% low'],
            manual: { summary: 'Ligar o Anti-Lag no AMD Software para os jogos desejados.', tutorialId: 'amd.anti-lag' }
          })
        }
      ];
    });
  }
};

/* ───────── NVIDIA: modo de gerenciamento de energia (avançado) ───────── */
export const gpuNvidiaPowerMode: RuleDefinition = {
  id: 'gpu.nvcp-power-mode',
  title: 'Modo de energia da GPU NVIDIA',
  area: 'gpu',
  level: 'advanced',
  goals: ['competitive', 'gaming-fps'],
  evaluate({ scan }) {
    if (boolOf(scan.platform.portable) === true) return []; // notebooks usam outro controle de modo de energia
    return eachGpu(scan, (gpu): RuleResult[] => {
      if (gpuVendorOf(gpu) !== 'NVIDIA') return [];
      const model = nvidiaModel(gpuName(gpu));
      if (!model || model.line === 'GT') return [];
      return [
        {
          kind: 'recommend',
          draft: draft({
            category: 'manual',
            priority: 'low',
            title: 'Preferir desempenho máximo no perfil dos jogos (NVIDIA)',
            component: gpuName(gpu),
            what: 'No Painel de Controle NVIDIA, em Gerenciar configurações 3D, definir "Modo de gerenciamento de energia" como "Preferir desempenho máximo", de preferência só no perfil do jogo (Configurações de programa) e não no perfil global.',
            why: 'Você escolheu priorizar a latência no nível Avançado. Segundo a NVIDIA, "Preferir desempenho máximo" mantém a GPU em desempenho total enquanto a maioria dos aplicativos 3D está em execução, enquanto o modo adaptável reduz o desempenho conforme a necessidade.',
            benefit: `Evita que a GPU reduza a frequência durante o jogo. O ganho é situacional e não foi medido neste computador. ${NOT_MEASURED}`,
            risks: 'Manter a GPU em desempenho máximo implica mais consumo, calor e possível ruído de ventoinhas. Por isso a recomendação é aplicar só ao perfil do jogo, e não globalmente.',
            restart: 'no',
            reversible: 'yes',
            revert: 'Voltar a opção para "Controlado pelo driver NVIDIA" ou "Adaptável".',
            evidence: [ev('GPU', gpu.name), ev('Equipamento portátil', scan.platform.portable)],
            compat: [
              pass('GeForce série 9 ou mais nova', `${gpuName(gpu)}; a NVIDIA informa que o controle existe a partir da GeForce 9.`),
              scan.platform.portable.confidence === 'estimated' ? unknown('Equipamento desktop', 'Dedução: sem bateria e com chassi de desktop. Em notebooks o controle de energia é outro.') : pass('Equipamento desktop', 'Sem bateria detectada.')
            ],
            sources: ['nvidiaPowerMode'],
            measure: ['frequência da GPU durante o jogo', 'consumo e temperatura da GPU', 'FPS médio e 1% low'],
            manual: { summary: 'Definir o modo de energia no perfil do jogo no Painel de Controle NVIDIA.', tutorialId: 'nvidia.power-mode' }
          })
        }
      ];
    });
  }
};
