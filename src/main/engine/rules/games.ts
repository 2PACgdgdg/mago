/**
 * Regras que dependem do JOGO escolhido (Fase 7). Cada fato vem de uma página oficial (ver games.ts) e o que o Mago não
 * consegue conferir fica dito como limite. Nada aqui altera o Windows: são avisos sobre requisitos e uma recomendação manual
 * (BIOS/UEFI) com os riscos que a própria fonte descreve.
 */
import { GAME_BY_ID } from '@shared/games';
import type { CompatCheck, RecommendationItem } from '@shared/recommendations';
import { GAME_FACTS, gameChecks, hasTpm2, legacyFirmware as isLegacyFirmware, platformRequired, secureBootOn } from '../games';
import { ev, fail, pass, stringOf, unknown } from '../helpers';
import type { SourceId } from '../sources';
import type { RuleDefinition, RuleResult } from '../types';
import { draft } from './draft';

const GAMING = ['gaming-fps', 'stutter', 'competitive'] as const;

/** Itens "seu PC × requisitos oficiais" que o Mago consegue comparar com segurança. */
export const gameRequirements: RuleDefinition = {
  id: 'game.requirements',
  title: 'Requisitos oficiais do jogo',
  area: 'sistema',
  level: 'basic',
  goals: GAMING,
  evaluate({ scan, game }) {
    if (!game) return [];
    const facts = GAME_FACTS[game];
    const name = GAME_BY_ID[game].name;
    // TPM e Secure Boot têm regra própria (recomendação, riscos e verificações de compatibilidade)
    const checks = gameChecks(scan, facts).filter((c) => c.id !== 'tpm' && c.id !== 'secure-boot');
    if (checks.length === 0) return [];

    const results: RuleResult[] = [];
    for (const c of checks.filter((x) => x.status === 'below-minimum')) {
      const windows = c.id === 'windows';
      const storage = c.id === 'storage-free';
      results.push({
        kind: 'recommend',
        key: c.id,
        draft: draft({
          category: 'manual',
          priority: 'high',
          title: `${c.label} abaixo do mínimo oficial de ${name}`,
          component: c.label,
          what: windows
            ? 'Atualizar o Windows para uma versão que a fonte oficial do jogo aceita (Configurações > Windows Update).'
            : storage
              ? 'Liberar espaço em disco (por exemplo, com o Sensor de Armazenamento) ou instalar o jogo em um disco com mais espaço livre.'
              : 'Nenhum ajuste de software resolve este item: o requisito é de hardware. O Mago só avisa; nada é alterado.',
          why: `Seu computador tem ${c.yours}, e a fonte oficial publica ${c.official}. Abaixo do mínimo, o jogo pode não abrir ou ficar instável, e nenhuma otimização compensa isso.`,
          benefit: 'Saber antes de gastar tempo tentando ajustar o que só o hardware (ou a versão do Windows) resolve.',
          risks: 'Nenhuma alteração é feita pelo Mago neste item.',
          restart: 'no',
          reversible: 'yes',
          revert: 'Não há alteração a reverter.',
          evidence: [{ label: c.label, value: c.yours, confidence: c.confidence, source: 'Análise do Mago' }],
          compat: [fail(`${c.label} atende o mínimo oficial`, `${c.yours} contra ${c.official}.`)],
          sources: [c.source.id as SourceId],
          caveats: c.note ? [c.note] : [],
          manual: {
            summary: windows ? 'Atualizar o Windows.' : storage ? 'Liberar espaço em disco.' : 'Requisito de hardware: só o Mago avisa.',
            tutorialId: storage ? 'windows.free-space' : null
          }
        })
      });
    }

    if (results.length > 0) return results;

    const lower = checks.filter((c) => c.status === 'below-recommended').map((c) => `${c.label} (${c.yours}; ${c.official})`);
    const unread = checks.filter((c) => c.status === 'unknown').map((c) => c.label);
    return [
      {
        kind: 'ok',
        detail:
          `Nos itens que o Mago consegue comparar (${checks.map((c) => c.label).join(', ')}), seu PC atende o mínimo publicado para ${name}.` +
          (lower.length > 0 ? ` Abaixo do recomendado: ${lower.join('; ')}.` : '') +
          (unread.length > 0 ? ` Não foi possível comparar: ${unread.join(', ')}.` : '')
      }
    ];
  }
};

/** TPM 2.0 e Secure Boot exigidos pelo anti-cheat do jogo. */
export const gamePlatformSecurity: RuleDefinition = {
  id: 'game.platform-security',
  title: 'TPM 2.0 e Secure Boot exigidos pelo jogo',
  area: 'placa-mae',
  level: 'intermediate',
  goals: GAMING,
  evaluate({ scan, game }) {
    if (!game) return [];
    const facts = GAME_FACTS[game];
    const platform = facts.platform;
    if (!platform) return [];
    const name = GAME_BY_ID[game].name;
    const required = platformRequired(facts, scan);
    const tournaments = platform.kind === 'tournaments';

    if (platform.kind === 'required-windows11' && required === null) {
      return [{ kind: 'insufficient', reason: `Não foi possível ler a versão do Windows, então não dá para saber se ${name} exige TPM 2.0 e Secure Boot neste computador.` }];
    }
    const tpm = hasTpm2(scan);
    const sb = secureBootOn(scan);
    if (required === false && !tournaments) {
      return [{ kind: 'ok', detail: `Você está no Windows 10, e a Riot só exige TPM 2.0 e Secure Boot no Windows 11 (hoje: Secure Boot ${sb === null ? 'não lido' : sb ? 'ativado' : 'desativado'}).` }];
    }
    if (tpm === null || sb === null) {
      return [{ kind: 'insufficient', reason: 'Não foi possível ler o TPM e/ou o Secure Boot (o TPM só é lido com permissão de administrador).' }];
    }
    if (tpm && sb) {
      return [{ kind: 'ok', detail: `TPM 2.0 presente e Secure Boot ativado, como a fonte oficial exige para ${name}${tournaments ? ' (nos torneios)' : ''}.` }];
    }

    const missing = [!tpm ? 'TPM 2.0' : null, !sb ? 'Secure Boot' : null].filter((x): x is string => x !== null);
    const legacyFirmware = isLegacyFirmware(scan);
    const systemDisk = scan.storage.disks.find((d) => d.isSystemDisk.value === true);
    const mbr = systemDisk !== undefined && stringOf(systemDisk.partitionStyle) === 'MBR';

    const compat: CompatCheck[] = [
      legacyFirmware
        ? fail('Modo de boot UEFI (não legado)', 'O Windows informa BIOS legado. A Activision pede UEFI, e o Secure Boot só existe em UEFI.')
        : stringOf(scan.board.firmware) === 'UEFI'
          ? pass('Modo de boot UEFI (não legado)', 'O Windows informa que o computador iniciou em UEFI.')
          : unknown('Modo de boot UEFI (não legado)', 'O tipo de firmware não foi lido com certeza.'),
      mbr
        ? fail('Disco do sistema em GPT', 'O disco do sistema usa MBR; a Activision pede GPT (ou converter antes).')
        : systemDisk
          ? pass('Disco do sistema em GPT', `O disco do sistema usa ${stringOf(systemDisk.partitionStyle) ?? 'um estilo não lido'}.`)
          : unknown('Disco do sistema em GPT', 'Não foi possível identificar o disco do sistema.'),
      unknown('BitLocker desligado', 'O Mago não lê o estado do BitLocker. A Activision pede que a criptografia esteja desligada antes de alterar essas configurações.'),
      unknown('Sem dual boot', 'O Mago não detecta dual boot. A Activision pede que ele não esteja em uso ao mudar essas configurações.')
    ];

    const evidence = [ev('Secure Boot', scan.board.secureBoot), ev('TPM', scan.security.tpm), ev('Modo de firmware', scan.board.firmware)];
    const sources: SourceId[] = [platform.source, ...(platform.more ?? [])];

    // Secure Boot desligado por causa do modo legado ou de disco MBR: ligar a opção na BIOS não resolve e pode deixar o PC sem iniciar
    if (!sb && (legacyFirmware || mbr)) {
      return [
        {
          kind: 'recommend',
          draft: draft({
            category: 'not-recommended',
            priority: 'medium',
            title: `Não ative o Secure Boot ainda: o Windows está instalado no modo ${legacyFirmware ? 'legado (BIOS)' : 'MBR'}`,
            component: 'Secure Boot e modo de boot',
            what: 'Não mexer no Secure Boot antes de o Windows estar em UEFI com disco GPT. Converter o disco é um procedimento próprio e arriscado, que o Mago não executa.',
            why: `${name} exige ${missing.join(' e ')}${tournaments ? ' nos torneios' : ''}, mas o Secure Boot só existe em computadores que iniciam em UEFI com disco GPT, e este computador não está assim. A Activision descreve que o modo de boot precisa ser UEFI (não Legacy/CSM) e o disco GPT (não MBR) antes de ligar o Secure Boot.`,
            benefit: 'Evita deixar o computador sem iniciar por ligar uma opção que o Windows atual não suporta.',
            risks: 'Ligar o Secure Boot (ou converter o disco) sem preparo pode impedir o Windows de iniciar. A Activision avisa que mudar a BIOS/UEFI de forma incorreta pode causar falha de inicialização.',
            restart: 'no',
            reversible: 'yes',
            revert: 'Nenhuma alteração é feita pelo Mago.',
            evidence,
            compat,
            sources,
            caveats: [`${platform.text}`, 'Se você precisa do jogo, procure a orientação oficial de conversão (a Activision descreve o caso de MBR) e faça backup antes.']
          })
        }
      ];
    }

    const items: RecommendationItem[] = missing.map((m) => ({ label: m, detail: 'Não está ativo neste computador.', protected: false }));
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'manual',
          priority: tournaments ? 'low' : 'high',
          title: tournaments ? `Ativar ${missing.join(' e ')} para os torneios do ${name}` : `Ativar ${missing.join(' e ')} para jogar ${name}`,
          component: 'BIOS/UEFI (TPM e Secure Boot)',
          what: `Ativar ${missing.join(' e ')} na BIOS/UEFI do computador. O TPM costuma aparecer como Intel PTT ou AMD fTPM. Os nomes e o caminho dos menus variam por placa e versão de BIOS: use o manual da sua placa (o Mago só traz o passo a passo de BIOS da ASUS, e não há um para este item).`,
          why: `${platform.text} Neste computador: ${evidence.map((e) => `${e.label} = ${e.value}`).join('; ')}.`,
          benefit: tournaments
            ? 'Permite participar dos torneios que exigem esses recursos. Fora dos torneios, não muda nada no jogo.'
            : `Permite jogar ${name} sem restrições por causa dessa exigência. Não é uma melhoria de desempenho.`,
          risks:
            'Mudar configurações da BIOS/UEFI de forma incorreta pode causar problemas no sistema, inclusive falha de inicialização (aviso da Activision). A criptografia (BitLocker) precisa estar desligada antes, e dual boot não é suportado durante a mudança; confirme que o computador usa UEFI e disco GPT.',
          restart: 'yes',
          reversible: 'yes',
          revert: 'Desative a opção de novo na BIOS/UEFI, no mesmo lugar em que a ativou.',
          evidence,
          compat,
          sources,
          items,
          caveats: [
            ...facts.limits,
            'Se o computador tiver o TPM desativado e uma placa-mãe com firmware antigo, a Activision informa que a placa pode precisar de uma atualização de BIOS.'
          ],
          measure: ['o jogo deixa de recusar a plataforma ao iniciar'],
          manual: { summary: `Ativar ${missing.join(' e ')} na BIOS/UEFI, seguindo o manual da sua placa e a página oficial do jogo.`, tutorialId: null }
        })
      }
    ];
  }
};

/** Ids das regras que dependem do jogo (os testes conferem que só elas e as sobreposições mudam com o jogo). */
export const GAME_RULE_IDS = ['game.requirements', 'game.platform-security'] as const;
