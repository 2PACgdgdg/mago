/**
 * Regras do perfil TRABALHO (Fase 7): responsividade com segurança em primeiro lugar. Todas apoiadas no guia oficial da
 * Microsoft para melhorar o desempenho do PC (msPerfTips) e todas MANUAIS: o Mago nunca fecha um programa nem desliga um serviço
 * por conta própria. Os limites numéricos abaixo são critério do próprio Mago, e cada recomendação diz isso.
 *
 * O que o modo Trabalho NUNCA propõe (um teste confere): desativar atualizações, o Defender, o firewall, o UAC ou serviços do
 * Windows; encerrar processos do sistema ou de segurança.
 */
import type { RecommendationItem } from '@shared/recommendations';
import type { ScanResult } from '@shared/scan';
import { ev, numberOf, pass } from '../helpers';
import type { RuleDefinition, RuleResult } from '../types';
import { draft, NOT_MEASURED } from './draft';

/** Processos do Windows, de segurança e de drivers: nunca entram como candidatos a fechar. */
const PROTECTED_PROCESS =
  /^(system|registry|svchost|dwm|csrss|lsass|services|wininit|winlogon|smss|fontdrvhost|sihost|ctfmon|audiodg|memory compression|msmpeng|nissrv|securityhealthservice|explorer|runtimebroker|searchhost|searchindexer|shellexperiencehost|startmenuexperiencehost|textinputhost|taskhostw|spoolsv|nvdisplay\.container|nvcontainer|wudfhost|dllhost|conhost|vmmem)$/i;

export const isProtectedProcess = (name: string): boolean => PROTECTED_PROCESS.test(name);

/** Critérios do Mago (não da Microsoft) para destacar o uso de memória. */
export const WORK_THRESHOLDS = { appsShareOfRam: 0.5, singleAppMB: 2048, restartAfterDays: 7 } as const;

const gb = (mb: number) => `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(mb / 1024)} GB`;

/**
 * O que mais usa memória no momento da análise (fora o que é do sistema), com o roteiro oficial para fechar e limitar o segundo plano.
 * Serve ao perfil Trabalho (regra work.heavy-processes) e aos perfis de jogos e Uso geral (regra apps.background): o texto muda só no
 * título (o de jogos não nomeia o maior programa, que pode ser o próprio jogo) e em uma ressalva.
 */
function heavyProcesses(scan: ScanResult, kind: 'work' | 'general'): RuleResult[] {
  const groups = scan.processes.topMemory;
  const totalGB = numberOf(scan.memory.totalGB);
  if (groups.length === 0 || totalGB === null) {
    return [{ kind: 'insufficient', reason: 'Não foi possível ler quanta memória os programas em execução estavam usando.' }];
  }
  const apps = groups.filter((g) => !isProtectedProcess(g.name));
  const appMB = apps.reduce((sum, g) => sum + g.memoryMB, 0);
  const biggest = apps.reduce((max, g) => Math.max(max, g.memoryMB), 0);
  const share = appMB / (totalGB * 1024);
  const pct = `${Math.round(share * 100)}%`;

  if (share < WORK_THRESHOLDS.appsShareOfRam && biggest < WORK_THRESHOLDS.singleAppMB) {
    return [
      {
        kind: 'ok',
        detail: `Na análise, os ${apps.length} programas que mais usavam memória (fora os do sistema) somavam ${gb(appMB)}, ${pct} dos ${totalGB} GB de RAM: sem sinal de pressão de memória.`
      }
    ];
  }

  const top = [...apps].sort((a, b) => b.memoryMB - a.memoryMB);
  const items: RecommendationItem[] = [
    ...top.map((g) => ({
      label: g.name,
      detail: `${gb(g.memoryMB)} em ${g.instances} processo${g.instances === 1 ? '' : 's'}`,
      protected: false
    })),
    ...groups
      .filter((g) => isProtectedProcess(g.name))
      .map((g) => ({ label: g.name, detail: 'Componente do Windows, de segurança ou de driver: não proposto', protected: true }))
  ];
  return [
    {
      kind: 'recommend',
      draft: draft({
        category: 'manual',
        priority: share >= 0.75 ? 'medium' : 'low',
        title:
          kind === 'work'
            ? `Revisar o que mais usa memória: ${top[0]?.name ?? 'programas abertos'} (${gb(top[0]?.memoryMB ?? 0)})`
            : `Rever o que está aberto e o que roda em segundo plano (os programas usavam ${pct} da RAM)`,
        component: 'Programas em execução',
        what: 'Abrir o Gerenciador de Tarefas, ver quais programas e abas usam mais recursos e fechar o que você não está usando; se não melhorar, reiniciar o computador. Também é possível limitar a execução em segundo plano dos aplicativos que não precisam ficar ativos (Configurações do Windows).',
        why: `Na análise, os ${apps.length} programas que mais usavam memória (fora os do sistema) somavam ${gb(appMB)}, ${pct} dos ${totalGB} GB de RAM. Os maiores: ${top.slice(0, 3).map((g) => `${g.name} (${gb(g.memoryMB)})`).join(', ')}. A Microsoft indica fechar o que não está em uso e rever o que roda em segundo plano para melhorar o desempenho.`,
        benefit: `Libera memória e processamento para o que você está usando agora. O efeito depende do que for fechado. ${NOT_MEASURED}`,
        risks: 'Fechar um programa descarta o que não foi salvo nele. O Mago não fecha nada sozinho e não propõe encerrar processos do sistema nem de segurança (eles aparecem marcados como protegidos). Desligar a execução em segundo plano de um aplicativo pode fazê-lo deixar de avisar ou sincronizar enquanto está fechado.',
        restart: 'no',
        reversible: 'yes',
        revert: 'Abra os programas de novo; as permissões de segundo plano voltam no mesmo lugar em que foram alteradas.',
        evidence: [
          ev('Memória RAM instalada', scan.memory.totalGB, 'GB'),
          ev('Processos em execução', scan.processes.count),
          { label: 'Memória dos programas listados (fora os do sistema)', value: `${gb(appMB)} (${pct} da RAM)`, confidence: 'verified', source: 'Windows (processos em execução, no momento da análise)' }
        ],
        compat: [pass('Processos do sistema e de segurança ficam de fora', 'A lista marca como "não proposto" o que é do Windows, de segurança ou de driver.')],
        sources: ['msPerfTips'],
        items,
        caveats: [
          `Os limites de ${Math.round(WORK_THRESHOLDS.appsShareOfRam * 100)}% da RAM (soma dos programas) e de ${gb(WORK_THRESHOLDS.singleAppMB)} para um único programa são critério do Mago, não da Microsoft.`,
          'A lista é um retrato do momento da análise: o uso muda o tempo todo, e um programa grande pode estar grande por um bom motivo (por exemplo, o navegador com várias abas).',
          ...(kind === 'general'
            ? ['O jogo que você estava jogando na hora da análise, ou outro programa grande que você usa de propósito, também entra na soma. O Mago só orienta e nunca propõe fechar o que você está usando.']
            : [])
        ],
        measure: ['memória em uso depois de fechar o que você não usa'],
        manual: { summary: 'Fechar o que não está em uso e limitar o segundo plano.', tutorialId: 'windows.heavy-processes' }
      })
    }
  ];
}

export const workHeavyProcesses: RuleDefinition = {
  id: 'work.heavy-processes',
  title: 'Programas que mais usam memória',
  area: 'memoria',
  level: 'basic',
  goals: ['work'],
  evaluate: ({ scan }) => heavyProcesses(scan, 'work')
};

/** Apps em segundo plano e programas abertos, só orientação, nos perfis de jogos e Uso geral (o Trabalho tem a regra acima). */
export const appsBackground: RuleDefinition = {
  id: 'apps.background',
  title: 'Programas abertos e apps em segundo plano',
  area: 'memoria',
  level: 'intermediate',
  goals: ['gaming-fps', 'stutter', 'competitive', 'general'],
  evaluate: ({ scan }) => heavyProcesses(scan, 'general')
};

/** Computador ligado há muitos dias sem reiniciar. */
export const workRestart: RuleDefinition = {
  id: 'work.restart',
  title: 'Tempo desde o último reinício',
  area: 'sistema',
  level: 'basic',
  goals: ['work'],
  evaluate({ scan }) {
    const days = numberOf(scan.os.uptimeDays);
    if (days === null) return [{ kind: 'insufficient', reason: 'Não foi possível ler há quanto tempo o computador está ligado.' }];
    const whole = Math.floor(days);
    if (days < WORK_THRESHOLDS.restartAfterDays) {
      return [{ kind: 'ok', detail: `O computador está ligado há ${whole} dia${whole === 1 ? '' : 's'} (menos de ${WORK_THRESHOLDS.restartAfterDays}): reiniciar não é necessário por este motivo.` }];
    }
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: 'low',
          title: `Reiniciar o computador (ligado há ${whole} dias)`,
          component: 'Sessão do Windows',
          what: 'Reiniciar pelo menu Iniciar (Iniciar > Energia > Reiniciar) e, depois, abrir só os programas que for usar.',
          why: `O computador está ligado há ${whole} dias sem reiniciar. A Microsoft indica fechar o que não precisa e, se o desempenho não melhorar, reiniciar; depois, abrir só o que for usar e fechar quando terminar.`,
          benefit: `Encerra processos acumulados e conclui atualizações que dependem de reinício. O efeito varia. ${NOT_MEASURED}`,
          risks: 'O reinício fecha todos os programas: salve seu trabalho antes.',
          restart: 'yes',
          reversible: 'yes',
          revert: 'Não há o que reverter; abra seus programas de novo.',
          evidence: [ev('Tempo ligado', scan.os.uptimeDays, 'dias'), ev('Inicialização rápida', scan.os.fastStartup)],
          compat: [pass('Nada é alterado no Windows', 'É só um reinício normal, feito por você.')],
          sources: ['msPerfTips'],
          caveats: [
            `O limite de ${WORK_THRESHOLDS.restartAfterDays} dias é critério do Mago, não da Microsoft.`,
            'Observação do Mago: com a inicialização rápida ligada, "Desligar" pode não zerar o tempo ligado; use "Reiniciar".'
          ],
          measure: ['tempo desde o último reinício', 'memória em uso logo depois de reiniciar'],
          manual: { summary: 'Reiniciar o computador pelo menu Iniciar.', tutorialId: null }
        })
      }
    ];
  }
};
