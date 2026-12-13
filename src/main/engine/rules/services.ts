import { servicesOf, type ManagedServiceDef, type ServiceGroupId } from '@shared/managed-services';
import type { ActionId } from '@shared/optimization';
import type { CompatCheck, EvidenceItem, Goal, RecommendationItem } from '@shared/recommendations';
import type { ManagedServiceState, ScanResult } from '@shared/scan';
import { pass, unknown } from '../helpers';
import type { RuleDefinition } from '../types';
import { draft, NOT_MEASURED } from './draft';

/**
 * Serviços do Windows (ampliação da otimização, etapa 1). Três regras, uma por grupo da lista fixa de shared/managed-services.ts.
 * Só aparecem no Avançado, nunca no perfil Trabalho (que promete não mexer em serviços) e só quando o serviço está de fato ativo
 * (início Automático ou em execução): desativar um serviço manual e parado não mudaria nada, e o Mago diz isso em vez de propor.
 * SysMain e Remote Registry NÃO entram: a Microsoft os classifica como "Don't disable".
 */

const SERVICES_GOALS: readonly Goal[] = ['gaming-fps', 'stutter', 'competitive', 'general'];
const SOURCE = 'Windows (Win32_Service)';

const START_LABEL: Record<string, string> = {
  Auto: 'Automático',
  AutoDelayed: 'Automático (atrasado)',
  Manual: 'Manual',
  Disabled: 'Desativado',
  Boot: 'Do sistema (Boot)',
  System: 'Do sistema',
  Unknown: 'Desconhecido'
};
const STATE_LABEL: Record<string, string> = { Running: 'em execução', Stopped: 'parado', Paused: 'pausado' };

interface Row {
  def: ManagedServiceDef;
  entry: ManagedServiceState | null;
}

const rowsOf = (scan: ScanResult, group: ServiceGroupId): Row[] =>
  servicesOf(group).map((def) => ({ def, entry: scan.services.managed.find((m) => m.name === def.name) ?? null }));

const describe = (entry: ManagedServiceState): string => `Início ${(START_LABEL[entry.startType] ?? entry.startType).toLowerCase()}, ${STATE_LABEL[entry.state] ?? entry.state.toLowerCase()}`;

/** Ativo de verdade: início Automático, ou início Manual com o serviço rodando agora. Só nesse caso o Mago propõe desativar. */
const active = (r: Row): boolean => r.entry !== null && (r.entry.startType === 'Auto' || (r.entry.startType === 'Manual' && r.entry.state === 'Running'));

interface Spec {
  group: ServiceGroupId;
  ruleId: string;
  title: string;
  actionId: ActionId;
  priority: 'high' | 'medium' | 'low';
  what: string;
  why: string;
  benefit: string;
  risks: string;
  extraCompat?: CompatCheck[];
  extraCaveats?: string[];
}

function serviceRule(spec: Spec): RuleDefinition {
  return {
    id: spec.ruleId,
    title: spec.title.replace(/^Desativar /, ''),
    area: 'sistema',
    level: 'advanced',
    goals: SERVICES_GOALS,
    evaluate({ scan }) {
      if (scan.services.total.confidence === 'unavailable') {
        return [{ kind: 'insufficient', reason: 'A análise não conseguiu ler a lista de serviços do Windows.' }];
      }
      const rows = rowsOf(scan, spec.group);
      const present = rows.filter((r) => r.entry !== null);
      if (present.length === 0) return []; // este Windows não tem o serviço: silencioso
      const names = present.map((r) => r.def.name).join(', ');
      if (present.every((r) => r.entry!.startType === 'Disabled')) return [{ kind: 'ok', detail: `${names}: já ${present.length === 1 ? 'está desativado' : 'estão desativados'}.` }];
      const todo = present.filter(active);
      if (todo.length === 0) {
        const eligibleButIdle = present.filter((r) => r.entry!.startType === 'Manual' || r.entry!.startType === 'Auto');
        return [
          {
            kind: 'ok',
            detail:
              eligibleButIdle.length > 0
                ? `${names}: início manual e ${present.length === 1 ? 'parado' : 'parados'}. Desativar não mudaria nada agora, então o Mago não propõe.`
                : `${names}: o tipo de início não é Automático nem Manual, e o Mago não o altera.`
          }
        ];
      }

      const evidence: EvidenceItem[] = present.map((r) => ({ label: `${r.def.name} (${r.def.display})`, value: describe(r.entry!), confidence: scan.services.total.confidence, source: SOURCE }));
      const items: RecommendationItem[] = present.map((r) => ({ label: `${r.def.display} (${r.def.name})`, detail: `${r.def.does} Agora: ${describe(r.entry!).toLowerCase()}.`, protected: false }));
      return [
        {
          kind: 'recommend',
          draft: draft({
            category: 'automatic',
            priority: spec.priority,
            title: spec.title,
            component: present.length === 1 ? `Serviço ${present[0]!.def.display} (${present[0]!.def.name})` : `${present.length} serviços do Windows`,
            what: spec.what,
            why: spec.why,
            benefit: `${spec.benefit} ${NOT_MEASURED}`,
            risks: spec.risks,
            restart: 'no',
            reversible: 'yes',
            revert:
              'O Mago guarda o tipo de início de cada serviço e se ele estava rodando. O botão Desfazer devolve o tipo de início (Set-Service) e inicia de novo o que estava rodando (Start-Service).',
            requiresAdmin: true,
            evidence,
            items,
            compat: [
              pass('Só serviços da lista fixa do Mago', 'SysMain, Registro Remoto e os serviços de segurança, atualização, rede, áudio e impressão ficam de fora (a Microsoft marca SysMain e Registro Remoto como "Don\'t disable").'),
              pass('O estado foi lido agora', 'O Mago lê o tipo de início e o estado reais antes de executar e se recusa a alterar se algo mudou desde a leitura.'),
              ...(spec.extraCompat ?? [])
            ],
            sources: ['msIotServices', 'msSetService', 'msStopService'],
            caveats: [
              'A tabela de serviços da Microsoft é do Windows IoT Enterprise (dispositivos de função fixa); o Windows 11 comum pode ter serviços e padrões diferentes, por isso o Mago lê o estado real de cada serviço.',
              ...(spec.extraCaveats ?? [])
            ],
            measure: ['tipo de início e estado do serviço'],
            action: { id: spec.actionId, executable: false }
          })
        }
      ];
    }
  };
}

export const servicesTelemetry = serviceRule({
  group: 'telemetry',
  ruleId: 'services.telemetry',
  title: 'Desativar a telemetria do Windows (DiagTrack)',
  actionId: 'services.disable-telemetry',
  priority: 'low',
  what: 'Mudar o início do serviço DiagTrack para Desativado (Set-Service -Name DiagTrack -StartupType Disabled) e pará-lo agora (Stop-Service -Name DiagTrack -Force). Nenhum arquivo é apagado e nenhum outro serviço é alterado.',
  why: 'O DiagTrack (Connected User Experiences and Telemetry) coleta e envia à Microsoft dados de diagnóstico e de uso do Windows. No guia de serviços da Microsoft ele consta como "OK to disable": útil para alguns, dispensável para quem não o usa.',
  benefit: 'Menos dados de diagnóstico enviados e um serviço a menos em execução. O serviço é leve, então o ganho de desempenho tende a ser pequeno.',
  risks: 'Baixo. O Windows deixa de enviar diagnóstico por esse serviço, e recursos que dependem desses dados podem deixar de funcionar. Nada é apagado, e o Desfazer devolve o estado anterior.'
});

export const servicesFax = serviceRule({
  group: 'fax',
  ruleId: 'services.fax',
  title: 'Desativar o serviço de Fax',
  actionId: 'services.disable-fax',
  priority: 'low',
  what: 'Mudar o início do serviço Fax para Desativado (Set-Service -Name Fax -StartupType Disabled) e pará-lo agora, se estiver rodando. Nenhum arquivo é apagado e nenhum outro serviço é alterado.',
  why: 'O serviço de Fax só serve para enviar e receber faxes pelo computador, com um modem ou um servidor de fax. No guia de serviços da Microsoft ele consta como "OK to disable".',
  benefit: 'Um serviço a menos. O Fax costuma ficar parado, então o ganho tende a ser nenhum.',
  risks: 'Baixo: só impede enviar e receber fax pelo Windows. Nada é apagado, e o Desfazer devolve o estado anterior.'
});

export const servicesXbox = serviceRule({
  group: 'xbox',
  ruleId: 'services.xbox',
  title: 'Desativar os serviços do Xbox',
  actionId: 'services.disable-xbox',
  priority: 'low',
  what: 'Mudar o início dos serviços do Xbox listados abaixo para Desativado (Set-Service ... -StartupType Disabled) e parar os que estiverem rodando (Stop-Service ... -Force). Só os que estão com início Automático ou Manual entram; nada é apagado.',
  why: 'Os quatro serviços dão suporte ao Xbox Live (login, jogos salvos na nuvem, rede) e a acessórios Xbox. No guia de serviços da Microsoft eles constam como "Should be disabled", mas isso vale para sistemas empresariais bem geridos, não para quem joga.',
  benefit: 'Menos serviços em segundo plano. Eles costumam ficar parados, então o ganho tende a ser pequeno.',
  risks:
    'Médio para quem usa o Xbox. Aplicativos que usam o Xbox Live podem deixar de funcionar direito, os jogos salvos na nuvem do Xbox não sincronizam e acessórios Xbox conectados podem não ser gerenciados. Por isso o Mago só executa depois que você marca que não usa essas coisas. Nada é apagado, e o Desfazer devolve o estado anterior.',
  extraCompat: [unknown('Você não usa o Xbox', 'O Mago não tem como saber; por isso pede a sua confirmação antes de executar.')]
});
