import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';
import { buildPlan, PlanError } from '../../src/main/engine/engine';
import { RULES } from '../../src/main/engine/rules';
import { GOALS, LEVELS, type Goal, type Level } from '../../src/shared/recommendations';
import { NOW, runFixtureScan, type Raw } from './helpers/scan-fixtures';
import {
  amdAm4,
  bar1,
  both,
  checkedIds,
  gpus,
  hw,
  intelRaptorDesktop,
  limitedIds,
  memory,
  NO_NVIDIA,
  planFor,
  rec,
  recs,
  renameNvidia,
  sys
} from './helpers/engine-fixtures';

describe('computador de referência (Ryzen 9 7900X + RTX 5060, ASUS TUF B650M, Windows personalizado)', () => {
  it('uso geral, nível Básico: só o que há de real para dizer', async () => {
    const { plan } = await planFor({}, 'general', 'basic');
    // o papel de parede do Mago (automática, prioridade baixa) vem primeiro: as automáticas abrem a lista
    expect(plan.recommendations.map((r) => r.id)).toEqual(['personalize.mago-wallpaper', 'amd.chipset-driver', 'sec.uac-off', 'startup.review']);
    // de otimização, nada automático (TRIM ativo, temporários pequenos, discos saudáveis): a única automática é o papel de parede
    expect(plan.recommendations.filter((r) => r.category === 'automatic').map((r) => r.id)).toEqual(['personalize.mago-wallpaper']);
    expect(plan.recommendations.filter((r) => r.id !== 'personalize.mago-wallpaper').every((r) => r.category === 'manual')).toBe(true);
    expect(plan.limitations).toEqual([]);
  });

  it('mostra o que foi verificado e não exige ação', async () => {
    const { plan } = await planFor({}, 'general', 'basic');
    expect(checkedIds(plan)).toEqual(
      expect.arrayContaining(['win.eol', 'sec.antivirus', 'sec.firewall-off', 'storage.trim-off', 'storage.disk-health', 'storage.temp-cleanup', 'gpu.driver-old'])
    );
  });

  it('competitivo, nível Básico: o que existe em níveis maiores aparece como "oculto", sem sumir', async () => {
    const { plan } = await planFor({}, 'competitive', 'basic');
    // apps.background (etapa 3, Intermediário) aparece porque o PC de referência tem programas abertos pesando na memória
    expect(plan.hiddenByLevel.map((h) => `${h.id}:${h.level}`)).toEqual([
      'gpu.reflex:gpu1:intermediate',
      'apps.background:intermediate',
      'gpu.nvcp-power-mode:gpu1:advanced',
      'services.xbox:advanced',
      'input.hags:advanced',
      'input.fullscreen-optimizations:advanced'
    ]);
    expect(plan.recommendations.some((r) => r.ruleId === 'gpu.reflex')).toBe(false);
  });

  it('competitivo, nível Avançado: inclui Reflex e o modo de energia da NVIDIA, e já confere ReBAR e memória', async () => {
    const { plan } = await planFor({}, 'competitive', 'advanced');
    expect(plan.hiddenByLevel).toEqual([]);
    expect(rec(plan, 'gpu.reflex')?.category).toBe('manual');
    expect(rec(plan, 'gpu.nvcp-power-mode')?.level).toBe('advanced');
    expect(checkedIds(plan)).toEqual(expect.arrayContaining(['gpu.rebar', 'mem.profile', 'power.cpu-max-limited', 'win.gamemode']));
  });

  it('o perfil "Uso geral" não recebe ajustes de latência nem de desempenho em jogos', async () => {
    const { plan } = await planFor({}, 'general', 'advanced');
    const ids = plan.recommendations.map((r) => r.ruleId);
    for (const gaming of ['gpu.reflex', 'gpu.nvcp-power-mode', 'gpu.rebar', 'win.gamemode', 'gpu.antilag']) expect(ids).not.toContain(gaming);
    for (const gaming of ['gpu.rebar', 'win.gamemode']) expect(checkedIds(plan)).not.toContain(gaming);
  });

  it('o plano é determinístico: mesma análise, mesmo objetivo e nível, mesmo resultado', async () => {
    const { scan } = await runFixtureScan();
    const a = buildPlan(scan, { goal: 'competitive', level: 'advanced', game: null }, RULES, NOW);
    const b = buildPlan(scan, { goal: 'competitive', level: 'advanced', game: null }, RULES, NOW);
    expect(b).toEqual(a);
  });

  it('ordem: automáticas, depois manuais, depois não recomendadas; por prioridade dentro de cada grupo', async () => {
    const { plan } = await planFor({
      mutations: both(
        (raw: Raw) => void (raw['storage']['trimDisabled'] = 1),
        (raw: Raw) => {
          raw['temp'] = { user: { exists: true, bytes: 4 * 1024 ** 3, oldBytes: 3 * 1024 ** 3, files: 100, truncated: false }, windows: { exists: true, bytes: 1, oldBytes: 0, files: 1, truncated: false } };
        }
      )
    });
    const order = { automatic: 0, manual: 1, 'not-recommended': 2 } as const;
    const cats = plan.recommendations.map((r) => order[r.category]);
    expect(cats).toEqual([...cats].sort((x, y) => x - y));
    expect(plan.recommendations[0]?.category).toBe('automatic');
  });
});

describe('proteção contra análises inutilizáveis', () => {
  it('sem análise: erro claro, nada é inventado', () => {
    expect(() => buildPlan(null, { goal: 'general', level: 'basic', game: null })).toThrow(PlanError);
    try {
      buildPlan(null, { goal: 'general', level: 'basic', game: null });
    } catch (e) {
      expect((e as PlanError).kind).toBe('no-scan');
    }
  });

  it('análise de uma versão anterior (sem os dados novos) pede uma nova análise', async () => {
    const { scan } = await runFixtureScan();
    const old = { ...scan } as Record<string, unknown>;
    delete old['schema'];
    try {
      buildPlan(old as unknown as typeof scan, { goal: 'general', level: 'basic', game: null });
      throw new Error('deveria ter falhado');
    } catch (e) {
      expect(e).toBeInstanceOf(PlanError);
      expect((e as PlanError).kind).toBe('stale-scan');
    }
  });
});

describe('Windows e segurança', () => {
  it('Windows 10 após o fim do suporte: recomendação manual de prioridade alta, com 3 fontes e checagem de requisitos', async () => {
    const { plan } = await planFor({
      mutations: sys((raw: Raw) => {
        raw['os']['caption'] = 'Microsoft Windows 10 Pro';
        raw['os']['buildNumber'] = '19045';
        raw['os']['ubr'] = 5000;
      })
    });
    const r = rec(plan, 'win.eol');
    expect(r).toMatchObject({ category: 'manual', priority: 'high', level: 'basic' });
    expect(r?.sources.map((s) => s.id)).toEqual(['msWin10Eol', 'msWin10Esu', 'msWin11Requirements']);
    expect(r?.compat.map((c) => c.description)).toEqual(['TPM 2.0', 'UEFI com Secure Boot', 'Processador na lista de compatíveis']);
    expect(r?.benefit).toMatch(/Não é uma otimização de desempenho/);
    expect(r?.caveats[0]).toMatch(/PC Health Check/);
  });

  it('UAC desativado vira recomendação de segurança sem prometer desempenho', async () => {
    const { plan } = await planFor();
    const r = rec(plan, 'sec.uac-off');
    expect(r?.benefit).toMatch(/Não melhora desempenho/);
    expect(r?.restart).toBe('depends'); // a página da Microsoft não diz se precisa reiniciar
    expect(r?.sources.map((s) => s.id)).toEqual(['msUac', 'msUacSettings']);
    expect(r?.caveats[0]).toMatch(/de propósito/); // respeita instalações personalizadas
  });

  it('UAC ativado: verificado, sem recomendação', async () => {
    const { plan } = await planFor({ mutations: sys((raw: Raw) => void (raw['security']['uac'] = 1)) });
    expect(rec(plan, 'sec.uac-off')).toBeUndefined();
    expect(checkedIds(plan)).toContain('sec.uac-off');
  });

  it('firewall desativado em algum perfil: prioridade alta', async () => {
    const { plan } = await planFor({ mutations: sys((raw: Raw) => void (raw['security']['firewall'] = { allEnabled: false, profiles: 3 })) });
    expect(rec(plan, 'sec.firewall-off')).toMatchObject({ category: 'manual', priority: 'high' });
  });

  it('antivírus: o Defender "desligado" é normal com outro antivírus registrado, e sem dados não se acusa nada', async () => {
    const third = await planFor({
      mutations: sys((raw: Raw) => {
        raw['security']['antivirusProducts'] = ['Bitdefender Antivirus Free'];
        raw['security']['defender'] = { antivirusEnabled: false, realtime: false };
      })
    });
    expect(rec(third.plan, 'sec.antivirus')).toBeUndefined();
    expect(third.plan.checked.find((c) => c.ruleId === 'sec.antivirus')?.detail).toMatch(/Bitdefender/);

    const none = await planFor({
      mutations: sys((raw: Raw) => {
        raw['security']['antivirusProducts'] = [];
        raw['security']['defender'] = { antivirusEnabled: false, realtime: false };
      })
    });
    expect(rec(none.plan, 'sec.antivirus')).toMatchObject({ category: 'manual', priority: 'high' });

    const blind = await planFor({
      mutations: sys((raw: Raw) => {
        raw['security']['antivirusProducts'] = null;
        delete raw['security']['defender'];
      })
    });
    expect(rec(blind.plan, 'sec.antivirus')).toBeUndefined();
    expect(limitedIds(blind.plan)).toContain('sec.antivirus'); // limitação declarada, e não um palpite
  });

  it('Modo de Jogo: desativado → automática (o Mago grava a chave que a Microsoft documenta), com o caminho das Configurações e a alternativa manual; sem escolha registrada → ok', async () => {
    const off = await planFor({ mutations: sys((raw: Raw) => void (raw['power']['gameMode'] = 0)) }, 'gaming-fps');
    const r = rec(off.plan, 'win.gamemode');
    expect(r?.category).toBe('automatic');
    expect(r?.action).toEqual({ id: 'gaming.enable-game-mode', executable: true });
    expect(r?.manual?.tutorialId).toBe('windows.game-mode');
    expect(r?.what).toMatch(/Configurações > Jogos > Modo de Jogo/);
    expect(r?.sources[0]?.id).toBe('msGameMode');
    const unset = await planFor({}, 'gaming-fps');
    expect(rec(unset.plan, 'win.gamemode')).toBeUndefined();
    expect(unset.plan.checked.find((c) => c.ruleId === 'win.gamemode')?.detail).toMatch(/padrão do Windows/);
  });

  it('Integridade de memória ativa: o Mago diz explicitamente que NÃO recomenda desativar', async () => {
    const { plan } = await planFor({ mutations: sys((raw: Raw) => void (raw['security']['deviceGuard'] = { vbsStatus: 2, running: [2] })) }, 'competitive');
    const r = rec(plan, 'norec.hvci');
    expect(r).toMatchObject({ category: 'not-recommended', level: 'advanced' });
    expect(r?.benefit).toMatch(/Nenhum ganho é afirmado/);
    expect(r?.action).toBeNull();
  });
});

describe('armazenamento e inicialização', () => {
  it('TRIM desativado com SSD: ação AUTOMÁTICA, reversível, com o comando documentado e verificações de compatibilidade', async () => {
    const { plan } = await planFor({ mutations: hw((raw: Raw) => void (raw['storage']['trimDisabled'] = 1)) });
    const r = rec(plan, 'storage.trim-off');
    expect(r).toMatchObject({ category: 'automatic', reversible: 'yes', restart: 'no', requiresAdmin: true });
    expect(r?.action).toEqual({ id: 'storage.enable-trim', executable: true }); // o catálogo fixo da Fase 3 conhece a ação
    expect(r?.what).toContain('fsutil behavior set DisableDeleteNotify 0');
    expect(r?.compat.map((c) => c.result)).toEqual(['pass', 'pass', 'pass']); // há SSD, volumes em NTFS, sem Storage Spaces
    expect(r?.sources[0]?.id).toBe('msFsutil');
  });

  it('TRIM: um disco do Storage Spaces reprova a verificação de compatibilidade', async () => {
    const { plan } = await planFor({
      mutations: hw((raw: Raw) => {
        raw['storage']['trimDisabled'] = 1;
        raw['storage']['disks'][0]['busType'] = 'Spaces';
      })
    });
    expect(rec(plan, 'storage.trim-off')?.compat.find((c) => c.description === 'Sem Storage Spaces')?.result).toBe('fail');
  });

  it('TRIM desativado sem SSD instalado: não se aplica', async () => {
    const { plan } = await planFor({
      mutations: hw((raw: Raw) => {
        raw['storage']['trimDisabled'] = 1;
        for (const d of raw['storage']['disks']) d['mediaType'] = 'HDD';
      })
    });
    expect(rec(plan, 'storage.trim-off')).toBeUndefined();
    expect(checkedIds(plan)).not.toContain('storage.trim-off');
  });

  it('temporários grandes: automática, IRREVERSÍVEL e com confirmação específica explicada', async () => {
    const { plan } = await planFor({
      mutations: sys((raw: Raw) => {
        raw['temp'] = { user: { exists: true, bytes: 5 * 1024 ** 3, oldBytes: 4 * 1024 ** 3, files: 9000, truncated: false }, windows: { exists: true, bytes: 1024, oldBytes: 0, files: 2, truncated: false } };
      })
    });
    const r = rec(plan, 'storage.temp-cleanup');
    expect(r).toMatchObject({ category: 'automatic', reversible: 'no', priority: 'low', requiresAdmin: false });
    expect(r?.risks).toMatch(/confirmação específica/);
    expect(r?.revert).toMatch(/Não há como restaurar/);
    expect(r?.what).toMatch(/últimos 7 dias/);
    expect(r?.compat[0]?.description).toMatch(/próprio usuário/); // nunca toca a pasta do Windows
  });

  it('temporários que não puderam ser medidos: limitação, não palpite', async () => {
    const { plan } = await planFor({ mutations: sys((raw: Raw) => void delete raw['temp']) });
    expect(limitedIds(plan)).toContain('storage.temp-cleanup');
  });

  it('pouco espaço: lista os volumes afetados e é manual', async () => {
    const { plan } = await planFor({
      mutations: hw((raw: Raw) => {
        raw['storage']['volumes'] = [
          { letter: 'C', fileSystem: 'NTFS', sizeBytes: 500e9, freeBytes: 25e9, health: 'Healthy' },
          { letter: 'D', fileSystem: 'NTFS', sizeBytes: 16e9, freeBytes: 8e9, health: 'Healthy' }
        ];
      })
    });
    const r = rec(plan, 'storage.low-space');
    expect(r?.category).toBe('manual');
    expect(r?.items.map((i) => i.label)).toEqual(['Unidade C:']);
  });

  it('disco com saúde fora de "saudável": prioridade alta, sem alterar nada', async () => {
    const { plan } = await planFor({ mutations: hw((raw: Raw) => void (raw['storage']['disks'][1]['healthStatus'] = 'Unhealthy')) });
    const r = rec(plan, 'storage.disk-health');
    expect(r).toMatchObject({ priority: 'high', category: 'manual' });
    expect(r?.revert).toMatch(/não altera nada/);
  });

  it('inicialização: separa o que é opcional do que é de hardware/segurança, que nunca é proposto', async () => {
    const { plan } = await planFor();
    const r = rec(plan, 'startup.review');
    const optional = r?.items.filter((i) => !i.protected).map((i) => i.label);
    const protectedNames = r?.items.filter((i) => i.protected).map((i) => i.label);
    expect(optional).toEqual(expect.arrayContaining(['Mouse Utility', 'Voice Chat']));
    expect(protectedNames).toEqual(expect.arrayContaining(['Classic Shell Menu', 'Anti-Cheat Tray']));
    expect(optional).not.toContain('Anti-Cheat Tray');
    expect(r?.what).toMatch(/Configurações > Aplicativos > Inicialização/);
  });

  it('poucos programas opcionais: nada a revisar', async () => {
    const { plan } = await planFor({
      mutations: sys((raw: Raw) => {
        raw['startup'] = [{ name: 'TeamSpeak', exePath: 'C:\\Program Files\\TeamSpeak\\ts.exe', publisher: 'TeamSpeak Systems GmbH', location: 'HKCU\\x', enabled: true }];
      })
    });
    expect(rec(plan, 'startup.review')).toBeUndefined();
  });
});

describe('energia', () => {
  const limited = (portable: unknown) =>
    both(
      (raw: Raw) => void (raw['platform'] = portable),
      (raw: Raw) => void (raw['power']['cpuMaxPctAC'] = 80)
    );

  it('desktop com o processador limitado a 80% na tomada: automática e reversível', async () => {
    const { plan } = await planFor({ mutations: limited({ chassisTypes: [3], batteryCount: 0 }) });
    const r = rec(plan, 'power.cpu-max-limited');
    expect(r).toMatchObject({ category: 'automatic', reversible: 'yes', requiresAdmin: true });
    expect(r?.revert).toMatch(/80%/);
    expect(r?.sources[0]?.id).toBe('msMaxPerformance');
  });

  it('notebook: limitar o processador pode ser intencional, então não se recomenda mexer', async () => {
    const { plan } = await planFor({ mutations: limited({ chassisTypes: [10], batteryCount: 1 }) });
    expect(rec(plan, 'power.cpu-max-limited')).toBeUndefined();
    expect(limitedIds(plan)).not.toContain('power.cpu-max-limited');
  });

  it('sem saber se é notebook: limitação declarada', async () => {
    const { plan } = await planFor({ mutations: limited({ chassisTypes: [2], batteryCount: 0 }) });
    expect(rec(plan, 'power.cpu-max-limited')).toBeUndefined();
    expect(limitedIds(plan)).toContain('power.cpu-max-limited');
  });

  it('Intel híbrido: avisa que o efeito em núcleos P e E é relato de comunidade, não confirmado', async () => {
    const { plan } = await planFor({
      mutations: both(
        (raw: Raw) => {
          intelRaptorDesktop([0, 0, 0, 0, 0x2f, 1, 0, 0])(raw);
          raw['platform'] = { chassisTypes: [3], batteryCount: 0 };
        },
        (raw: Raw) => void (raw['power']['cpuMaxPctAC'] = 90)
      )
    });
    expect(rec(plan, 'power.cpu-max-limited')?.caveats.join(' ')).toMatch(/relatos de comunidade/);
  });
});

describe('plano de energia: Economia de energia em desktop', () => {
  const SAVER_GUID = 'a1841308-3541-4fab-bc81-f71556f20b4a';
  const saver = (platform: unknown, cpuMax = 70) =>
    both(
      (raw: Raw) => void (raw['platform'] = platform),
      (raw: Raw) => {
        raw['power']['planGuid'] = SAVER_GUID;
        raw['power']['planName'] = 'Economia de energia';
        raw['power']['cpuMaxPctAC'] = cpuMax;
      }
    );
  const desktop = { chassisTypes: [3], batteryCount: 0 };

  it('desktop: recomendação AUTOMÁTICA, reversível, com a fonte da Microsoft e a ação executável', async () => {
    const { plan } = await planFor({ mutations: saver(desktop) }, 'general', 'intermediate');
    const r = rec(plan, 'power.saver-plan');
    expect(r).toMatchObject({ category: 'automatic', level: 'intermediate', reversible: 'yes', restart: 'no', requiresAdmin: true });
    expect(r?.action).toEqual({ id: 'power.set-balanced-plan', executable: true });
    expect(r?.what).toContain('powercfg /setactive SCHEME_BALANCED');
    expect(r?.sources.map((s) => s.id)).toEqual(['msPowerPlans', 'msPowercfg']);
    expect(r?.evidence[0]?.confidence).toBe('verified');
    expect(r?.caveats.join(' ')).toMatch(/Windows Server/);
  });

  it('não repete a recomendação do limite do processador: o limite vem do próprio plano', async () => {
    const { plan } = await planFor({ mutations: saver(desktop, 70) }, 'general', 'intermediate');
    expect(rec(plan, 'power.cpu-max-limited')).toBeUndefined();
    expect(limitedIds(plan)).not.toContain('power.cpu-max-limited');
  });

  it('notebook: economizar energia pode ser intencional, então nada é recomendado', async () => {
    const { plan } = await planFor({ mutations: saver({ chassisTypes: [10], batteryCount: 1 }) }, 'general', 'intermediate');
    expect(rec(plan, 'power.saver-plan')).toBeUndefined();
    expect(limitedIds(plan)).not.toContain('power.saver-plan');
  });

  it('sem saber se é notebook: limitação declarada', async () => {
    const { plan } = await planFor({ mutations: saver({ chassisTypes: [2], batteryCount: 0 }) }, 'general', 'intermediate');
    expect(rec(plan, 'power.saver-plan')).toBeUndefined();
    expect(limitedIds(plan)).toContain('power.saver-plan');
  });

  it('plano personalizado (o do computador de referência): verificado e sem ação, e o Mago diz que não altera planos personalizados', async () => {
    const { plan } = await planFor({}, 'general', 'intermediate');
    expect(rec(plan, 'power.saver-plan')).toBeUndefined();
    expect(plan.checked.find((c) => c.ruleId === 'power.saver-plan')?.detail).toMatch(/não altera planos personalizados/);
  });


  it('no nível Básico ela aparece como "disponível em níveis mais altos"', async () => {
    const { plan } = await planFor({ mutations: saver(desktop) }, 'general', 'basic');
    expect(rec(plan, 'power.saver-plan')).toBeUndefined();
    expect(plan.hiddenByLevel.map((h) => h.id)).toContain('power.saver-plan');
  });
});

describe('AMD e Intel recebem recomendações DIFERENTES para o mesmo problema', () => {
  it('AMD sem o pacote de chipset: manual, com o componente de energia da AMD e as fontes da AMD', async () => {
    const { plan } = await planFor();
    const r = rec(plan, 'amd.chipset-driver');
    expect(r?.sources.map((s) => s.publisher)).toEqual(['AMD', 'AMD', 'AMD']);
    expect(r?.why).toMatch(/AMD Ryzen Power Plan/);
    expect(r?.caveats.join(' ')).toMatch(/não prova a ausência dos drivers/);
    expect(r?.caveats.join(' ')).toMatch(/plano de energia ativo/); // cruza CPU com plano de energia personalizado
  });

  it('pacote de chipset instalado: ok. Sem poder ler a lista: limitação', async () => {
    const installed = await planFor({ mutations: sys((raw: Raw) => void (raw['software']['amdChipset'] = true)) });
    expect(rec(installed.plan, 'amd.chipset-driver')).toBeUndefined();
    expect(checkedIds(installed.plan)).toContain('amd.chipset-driver');
    const blind = await planFor({ mutations: sys((raw: Raw) => void delete raw['software']) });
    expect(limitedIds(blind.plan)).toContain('amd.chipset-driver');
  });

  it('processador Intel nunca recebe a regra do chipset AMD', async () => {
    const { plan } = await planFor({ mutations: hw(intelRaptorDesktop([0, 0, 0, 0, 0x2f, 1, 0, 0])) });
    expect(rec(plan, 'amd.chipset-driver')).toBeUndefined();
    expect([...checkedIds(plan), ...limitedIds(plan)]).not.toContain('amd.chipset-driver');
  });

  it('Intel i9-13900K com microcódigo antigo: atualizar BIOS (0x12F ou mais novo), prioridade alta, fonte da Intel', async () => {
    const { plan } = await planFor({ mutations: hw(intelRaptorDesktop([0, 0, 0, 0, 0x25, 0x01, 0, 0])) });
    const r = rec(plan, 'intel.raptor-microcode');
    expect(r).toMatchObject({ category: 'manual', priority: 'high', level: 'intermediate', restart: 'yes', reversible: 'partial' });
    expect(r?.what).toMatch(/0x12F/);
    expect(r?.what).toMatch(/Intel Default Settings/);
    expect(r?.sources.map((s) => s.id)).toEqual(['intelVmin']);
    expect(r?.compat.some((c) => c.result === 'fail' && /0x12F/.test(c.description))).toBe(true);
    expect(r?.risks).toMatch(/falha de energia durante a gravação/);
    expect(r?.caveats[0]).toMatch(/estimativa/); // microcódigo vem de formato não documentado
    expect(r?.evidence.find((e) => e.label === 'Microcódigo atual')?.confidence).toBe('estimated');
  });

  it('Intel com microcódigo 0x12F: ok; sem conseguir ler o microcódigo: recomenda conferir, com a limitação', async () => {
    const good = await planFor({ mutations: hw(intelRaptorDesktop([0, 0, 0, 0, 0x2f, 0x01, 0, 0])) });
    expect(rec(good.plan, 'intel.raptor-microcode')).toBeUndefined();
    expect(checkedIds(good.plan)).toContain('intel.raptor-microcode');

    const blind = await planFor({ mutations: hw(intelRaptorDesktop(null)) });
    const r = rec(blind.plan, 'intel.raptor-microcode');
    expect(r?.compat.find((c) => c.description === 'Microcódigo atual')?.result).toBe('unknown');
  });

  it('só os Intel Core i5/i7/i9 de 13ª/14ª geração desktop entram na regra do microcódigo', async () => {
    const mobile = await planFor({
      mutations: hw((raw: Raw) => {
        intelRaptorDesktop([0, 0, 0, 0, 0x25, 1, 0, 0])(raw);
        raw['cpu']['description'] = 'Intel64 Family 6 Model 186 Stepping 2'; // 0xBA = Raptor Lake-P (móvel)
        raw['cpu']['name'] = '13th Gen Intel(R) Core(TM) i7-13700H';
      })
    });
    expect(rec(mobile.plan, 'intel.raptor-microcode')).toBeUndefined();
    const i3 = await planFor({
      mutations: hw((raw: Raw) => {
        intelRaptorDesktop([0, 0, 0, 0, 0x25, 1, 0, 0])(raw);
        raw['cpu']['name'] = '13th Gen Intel(R) Core(TM) i3-13100';
      })
    });
    expect(rec(i3.plan, 'intel.raptor-microcode')).toBeUndefined();
    const amd = await planFor();
    expect(rec(amd.plan, 'intel.raptor-microcode')).toBeUndefined();
  });
});

describe('perfil de memória: EXPO na AMD, XMP na Intel', () => {
  it('AMD AM5 com DDR5 abaixo da velocidade do módulo: EXPO, com fonte da AMD', async () => {
    const { plan } = await planFor({ mutations: hw(memory(6000, 4800)) });
    const r = rec(plan, 'mem.profile');
    expect(r?.title).toMatch(/EXPO/);
    expect(r?.title).not.toMatch(/XMP/);
    expect(r?.sources.map((s) => s.id)).toEqual(['amdExpo']);
    expect(r?.risks).toMatch(/instabilidade/);
    expect(r?.restart).toBe('yes');
    expect(r?.caveats[0]).toMatch(/JEDEC/);
  });

  it('Intel com chipset Z: XMP, com fonte da Intel', async () => {
    const { plan } = await planFor({ mutations: hw((raw: Raw) => { intelRaptorDesktop([0, 0, 0, 0, 0x2f, 1, 0, 0])(raw); memory(6000, 4800)(raw); }) });
    const r = rec(plan, 'mem.profile');
    expect(r?.title).toMatch(/XMP/);
    expect(r?.title).not.toMatch(/EXPO/);
    expect(r?.sources.map((s) => s.id)).toEqual(['intelXmp']);
    expect(r?.compat[0]).toMatchObject({ result: 'pass' });
  });

  it('Intel com chipset série H: NÃO recomendado, porque a Intel documenta o XMP em placas Z e B', async () => {
    const { plan } = await planFor({
      mutations: hw((raw: Raw) => {
        intelRaptorDesktop([0, 0, 0, 0, 0x2f, 1, 0, 0])(raw);
        raw['board']['product'] = 'PRIME H610M-K D4';
        memory(3200, 2666, 26)(raw);
      })
    });
    const r = rec(plan, 'mem.profile');
    expect(r?.category).toBe('not-recommended');
    expect(r?.compat[0]).toMatchObject({ result: 'fail' });
    expect(r?.action).toBeNull();
  });

  it('AMD AM4 (DDR4): sem fonte oficial catalogada para o nome do perfil, então é uma limitação, não um palpite', async () => {
    const { plan } = await planFor({ mutations: hw((raw: Raw) => { amdAm4()(raw); memory(3200, 2400, 26)(raw); }) });
    expect(rec(plan, 'mem.profile')).toBeUndefined();
    expect(plan.limitations.find((l) => l.ruleId === 'mem.profile')?.reason).toMatch(/AM4/);
  });

  it('velocidades iguais: indeterminado, o Windows não diz se há perfil mais rápido', async () => {
    const { plan } = await planFor({ mutations: hw(memory(4800, 4800)) });
    expect(rec(plan, 'mem.profile')).toBeUndefined();
    expect(limitedIds(plan)).toContain('mem.profile');
  });

  it('perfil já ativo: aparece só como verificado', async () => {
    const { plan } = await planFor();
    expect(checkedIds(plan)).toContain('mem.profile');
    expect(rec(plan, 'mem.profile')).toBeUndefined();
  });
});

describe('placas de vídeo: NVIDIA, Radeon e Intel têm recursos e menus diferentes', () => {
  const rtx3070 = gpus({ name: 'NVIDIA GeForce RTX 3070', vendorId: '10DE', deviceId: '2484' });

  it('Resizable BAR desativado na NVIDIA com plataforma AMD compatível: manual, com o risco de VBIOS que a NVIDIA descreve', async () => {
    const { plan } = await planFor({
      mutations: hw((raw: Raw) => { rtx3070(raw); amdAm4()(raw); }),
      mutateCsv: renameNvidia('NVIDIA GeForce RTX 3070'),
      mutateXml: bar1(8192, 256)
    }, 'gaming-fps');
    const r = rec(plan, 'gpu.rebar');
    expect(r).toMatchObject({ category: 'manual', restart: 'yes', reversible: 'yes' });
    expect(r?.risks).toMatch(/VBIOS/);
    expect(r?.what).toMatch(/Painel de Controle NVIDIA/);
    expect(r?.compat.filter((c) => c.result === 'pass').length).toBeGreaterThanOrEqual(3);
    expect(r?.sources.map((s) => s.id)).toEqual(['nvidiaRebar', 'amdSam']);
    expect(r?.benefit).toMatch(/em alguns títulos o desempenho cai/);
    expect(r?.caveats[0]).toMatch(/dedução/);
  });

  it('o mesmo caso numa placa série 400 da AMD (B450) vira NÃO recomendado, com o requisito da AMD como motivo', async () => {
    const { plan } = await planFor({
      mutations: hw((raw: Raw) => { rtx3070(raw); amdAm4('B450 TOMAHAWK')(raw); }),
      mutateCsv: renameNvidia('NVIDIA GeForce RTX 3070'),
      mutateXml: bar1(8192, 256)
    }, 'gaming-fps');
    const r = rec(plan, 'gpu.rebar');
    expect(r?.category).toBe('not-recommended');
    expect(r?.compat.some((c) => c.result === 'fail' && /série 500/.test(c.description))).toBe(true);
  });

  it('Ryzen anterior à série 3000 também é barrado', async () => {
    const { plan } = await planFor({
      mutations: hw((raw: Raw) => { rtx3070(raw); amdAm4('MAG B550 TOMAHAWK', 'AMD Ryzen 5 2600 Six-Core Processor', 'AMD64 Family 23 Model 8 Stepping 2')(raw); }),
      mutateCsv: renameNvidia('NVIDIA GeForce RTX 3070'),
      mutateXml: bar1(8192, 256)
    }, 'gaming-fps');
    expect(rec(plan, 'gpu.rebar')?.category).toBe('not-recommended');
  });

  it('plataforma Intel: recomenda, mas declara que a compatibilidade não pôde ser confirmada', async () => {
    const { plan } = await planFor({
      mutations: hw((raw: Raw) => { rtx3070(raw); intelRaptorDesktop([0, 0, 0, 0, 0x2f, 1, 0, 0])(raw); }),
      mutateCsv: renameNvidia('NVIDIA GeForce RTX 3070'),
      mutateXml: bar1(8192, 256)
    }, 'gaming-fps');
    const r = rec(plan, 'gpu.rebar');
    expect(r?.category).toBe('manual');
    expect(r?.compat.some((c) => c.result === 'unknown')).toBe(true);
    expect(r?.sources.map((s) => s.id)).toEqual(['nvidiaRebar']);
  });

  it('janela BAR1 parcial: não conclui; sem nvidia-smi: limitação', async () => {
    const partial = await planFor({ mutateXml: bar1(16376, 4096) }, 'gaming-fps');
    expect(rec(partial.plan, 'gpu.rebar')).toBeUndefined();
    expect(limitedIds(partial.plan)).toContain('gpu.rebar');
    const blind = await planFor({ result: NO_NVIDIA }, 'gaming-fps');
    expect(limitedIds(blind.plan)).toContain('gpu.rebar');
  });

  it('Radeon dedicada: o Mago admite que esta versão não lê o Resizable BAR/SAM, em vez de avaliar', async () => {
    const { plan } = await planFor({
      mutations: hw((raw: Raw) => gpus({ name: 'AMD Radeon RX 6800 XT', vendorId: '1002', deviceId: '73BF' })(raw)),
      result: NO_NVIDIA
    }, 'gaming-fps');
    expect(plan.limitations.find((l) => l.ruleId === 'gpu.rebar')?.reason).toMatch(/Radeon/);
    expect(rec(plan, 'gpu.rebar')).toBeUndefined();
  });

  it('NVIDIA recebe o Reflex e NÃO o Anti-Lag; Radeon recebe o Anti-Lag e NÃO o Reflex', async () => {
    const nvidia = await planFor({}, 'competitive');
    expect(recs(nvidia.plan, 'gpu.reflex')).toHaveLength(1);
    expect(recs(nvidia.plan, 'gpu.antilag')).toHaveLength(0);

    const radeon = await planFor({
      mutations: hw((raw: Raw) => gpus({ name: 'AMD Radeon RX 6800 XT', vendorId: '1002', deviceId: '73BF' })(raw)),
      result: NO_NVIDIA
    }, 'competitive');
    expect(recs(radeon.plan, 'gpu.antilag')).toHaveLength(1);
    expect(recs(radeon.plan, 'gpu.reflex')).toHaveLength(0);
    expect(recs(radeon.plan, 'gpu.nvcp-power-mode')).toHaveLength(0);
  });

  it('o texto de cada fabricante só cita as ferramentas do PRÓPRIO fabricante', async () => {
    const nvidia = rec((await planFor({}, 'competitive')).plan, 'gpu.reflex');
    const radeon = rec((await planFor({
      mutations: hw((raw: Raw) => gpus({ name: 'AMD Radeon RX 6800 XT', vendorId: '1002', deviceId: '73BF' })(raw)),
      result: NO_NVIDIA
    }, 'competitive')).plan, 'gpu.antilag');
    const nvText = JSON.stringify(nvidia);
    const amdText = JSON.stringify(radeon);
    expect(nvText).toMatch(/NVIDIA Reflex/);
    expect(nvText).not.toMatch(/Adrenalin|Anti-Lag|AMD Software/);
    expect(amdText).toMatch(/AMD Software: Adrenalin Edition/);
    expect(amdText).not.toMatch(/Painel de Controle NVIDIA|Reflex/);
    expect(nvidia?.sources.every((s) => s.publisher === 'NVIDIA')).toBe(true);
    expect(radeon?.sources.every((s) => s.publisher === 'AMD')).toBe(true);
  });

  it('Reflex: GTX 780 (anterior à GTX 900) é NÃO recomendado; GTX 1060 é recomendado', async () => {
    const old = await planFor({ mutations: hw((raw: Raw) => gpus({ name: 'NVIDIA GeForce GTX 780', vendorId: '10DE' })(raw)), mutateCsv: renameNvidia('NVIDIA GeForce GTX 780') }, 'competitive');
    expect(rec(old.plan, 'gpu.reflex')?.category).toBe('not-recommended');
    const gtx = await planFor({ mutations: hw((raw: Raw) => gpus({ name: 'NVIDIA GeForce GTX 1060 6GB', vendorId: '10DE' })(raw)), mutateCsv: renameNvidia('NVIDIA GeForce GTX 1060 6GB') }, 'competitive');
    expect(rec(gtx.plan, 'gpu.reflex')?.category).toBe('manual');
  });

  it('Anti-Lag: Radeon RX 580 é compatível (RX 400 ou mais nova); Radeon HD 7970 é NÃO recomendado; modelo ilegível vira limitação', async () => {
    const rx580 = await planFor({ mutations: hw((raw: Raw) => gpus({ name: 'AMD Radeon RX 580 Series', vendorId: '1002' })(raw)), result: NO_NVIDIA }, 'competitive');
    expect(rec(rx580.plan, 'gpu.antilag')?.category).toBe('manual');
    const hd = await planFor({ mutations: hw((raw: Raw) => gpus({ name: 'AMD Radeon RX 380', vendorId: '1002' })(raw)), result: NO_NVIDIA }, 'competitive');
    expect(rec(hd.plan, 'gpu.antilag')?.category).toBe('not-recommended');
    const odd = await planFor({ mutations: hw((raw: Raw) => gpus({ name: 'AMD Radeon PRO W7800', vendorId: '1002' })(raw)), result: NO_NVIDIA }, 'competitive');
    expect(limitedIds(odd.plan)).toContain('gpu.antilag');
  });

  it('Anti-Lag sem o pacote Adrenalin: segue recomendado, mas com a verificação marcada como não confirmada', async () => {
    const { plan } = await planFor({ mutations: hw((raw: Raw) => gpus({ name: 'AMD Radeon RX 6800 XT', vendorId: '1002' })(raw)), result: NO_NVIDIA }, 'competitive');
    expect(rec(plan, 'gpu.antilag')?.compat.find((c) => /Adrenalin/.test(c.description))?.result).toBe('unknown');
  });

  it('driver genérico do Windows: prioridade alta, com as fontes de todos os fabricantes quando o ID PCI não identifica', async () => {
    const { plan } = await planFor({ mutations: hw((raw: Raw) => gpus({ name: 'Microsoft Basic Display Adapter', vendorId: 'FFFF' })(raw)), result: NO_NVIDIA });
    const r = rec(plan, 'gpu.no-vendor-driver');
    expect(r).toMatchObject({ category: 'manual', priority: 'high' });
    expect(r?.sources.map((s) => s.publisher)).toEqual(['NVIDIA', 'AMD', 'Intel']);
  });

  it('driver de vídeo com mais de um ano: aviso de baixa prioridade que admite não saber se há versão mais nova', async () => {
    const { plan } = await planFor({ mutations: hw((raw: Raw) => gpus({ name: 'NVIDIA GeForce RTX 3070', vendorId: '10DE', driverDate: '2024-01-15T00:00:00Z' })(raw)), mutateCsv: renameNvidia('NVIDIA GeForce RTX 3070') });
    const r = rec(plan, 'gpu.driver-old');
    expect(r?.priority).toBe('low');
    expect(r?.why).toMatch(/não consulta a internet/);
    expect(r?.sources[0]?.publisher).toBe('NVIDIA');
  });

  it('modo de energia da NVIDIA: só no nível Avançado, só em desktop, e com o risco de consumo explicado', async () => {
    const basic = await planFor({}, 'competitive', 'intermediate');
    expect(rec(basic.plan, 'gpu.nvcp-power-mode')).toBeUndefined();
    expect(basic.plan.hiddenByLevel.some((h) => h.id.startsWith('gpu.nvcp-power-mode'))).toBe(true);
    const adv = rec((await planFor({}, 'competitive', 'advanced')).plan, 'gpu.nvcp-power-mode');
    expect(adv?.risks).toMatch(/mais consumo, calor/);
    expect(adv?.what).toMatch(/de preferência só no perfil do jogo/);
    const laptop = await planFor({ mutations: hw((raw: Raw) => void (raw['platform'] = { chassisTypes: [10], batteryCount: 1 })) }, 'competitive', 'advanced');
    expect(rec(laptop.plan, 'gpu.nvcp-power-mode')).toBeUndefined();
  });

  it('dois adaptadores (iGPU AMD + dGPU NVIDIA): cada regra olha só a GPU a que se refere', async () => {
    const { plan } = await planFor({}, 'competitive');
    expect(plan.recommendations.filter((r) => r.ruleId === 'gpu.reflex').map((r) => r.id)).toEqual(['gpu.reflex:gpu1']);
    expect(plan.recommendations.some((r) => r.ruleId === 'gpu.antilag')).toBe(false); // a Radeon é integrada
  });
});

describe('invariantes de qualidade: valem para TODA recomendação, em qualquer objetivo e nível', () => {
  const variants = [
    { name: 'computador de referência', variant: {} },
    { name: 'Windows 10 + TRIM off + temporários + disco ruim', variant: { mutations: both((raw: Raw) => { raw['storage']['trimDisabled'] = 1; raw['storage']['disks'][0]['healthStatus'] = 'Warning'; raw['storage']['volumes'] = [{ letter: 'C', fileSystem: 'NTFS', sizeBytes: 500e9, freeBytes: 20e9, health: 'Healthy' }]; }, (raw: Raw) => { raw['os']['caption'] = 'Microsoft Windows 10 Pro'; raw['os']['buildNumber'] = '19045'; raw['security']['uac'] = 1; raw['security']['firewall'] = { allEnabled: false, profiles: 3 }; raw['security']['antivirusProducts'] = []; raw['security']['defender'] = { antivirusEnabled: false, realtime: false }; raw['security']['deviceGuard'] = { vbsStatus: 2, running: [2] }; raw['power']['gameMode'] = 0; raw['power']['cpuMaxPctAC'] = 70; raw['temp'] = { user: { exists: true, bytes: 5 * 1024 ** 3, oldBytes: 4 * 1024 ** 3, files: 1, truncated: false }, windows: { exists: false, bytes: 0, oldBytes: 0, files: 0, truncated: false } }; }) } },
    { name: 'desktop com o plano de Economia de energia', variant: { mutations: both((raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }), (raw: Raw) => { raw['power']['planGuid'] = 'a1841308-3541-4fab-bc81-f71556f20b4a'; raw['power']['planName'] = 'Economia de energia'; }) } },
    { name: 'Intel Raptor + memória abaixo do perfil', variant: { mutations: hw((raw: Raw) => { intelRaptorDesktop([0, 0, 0, 0, 0x25, 1, 0, 0])(raw); memory(6000, 4800)(raw); }) } },
    { name: 'AM4 + RTX 3070 sem ReBAR', variant: { mutations: hw((raw: Raw) => { gpus({ name: 'NVIDIA GeForce RTX 3070', vendorId: '10DE' })(raw); amdAm4()(raw); }), mutateCsv: renameNvidia('NVIDIA GeForce RTX 3070'), mutateXml: bar1(8192, 256) } },
    { name: 'Radeon RX 6800 XT', variant: { mutations: hw((raw: Raw) => gpus({ name: 'AMD Radeon RX 6800 XT', vendorId: '1002' })(raw)), result: NO_NVIDIA } },
    { name: 'driver genérico', variant: { mutations: hw((raw: Raw) => gpus({ name: 'Microsoft Basic Display Adapter', vendorId: 'FFFF' })(raw)), result: NO_NVIDIA } },
    { name: 'GTX 780', variant: { mutations: hw((raw: Raw) => gpus({ name: 'NVIDIA GeForce GTX 780', vendorId: '10DE' })(raw)), mutateCsv: renameNvidia('NVIDIA GeForce GTX 780') } }
  ];

  const PROMISE = /(?<!não é )\bgarant(e|ido|imos)\b|\d+\s?%\s*(mais|de)\s*(FPS|desempenho|velocidade|fps)|\bmais\s+rápid[oa]\b/i;
  /** Caminhos de menu só entram quando a fonte oficial citada os descreve. */
  const MENU_PATH_ALLOWED = new Set(['win.gamemode', 'startup.review']);

  it.each(variants)('$name', async ({ variant }) => {
    for (const goal of GOALS.map((g) => g.id) as Goal[]) {
      for (const level of LEVELS.map((l) => l.id) as Level[]) {
        const { plan } = await planFor(variant, goal, level);
        const ids = plan.recommendations.map((r) => r.id);
        expect(new Set(ids).size, 'ids repetidos').toBe(ids.length);

        for (const r of plan.recommendations) {
          const where = `${r.id} [${goal}/${level}]`;
          // as sete informações exigidas antes de qualquer alteração
          for (const field of ['title', 'what', 'why', 'benefit', 'risks', 'revert'] as const) {
            expect(r[field].trim().length, `${where}: "${field}" vazio`).toBeGreaterThan(10);
          }
          expect(['yes', 'no', 'depends']).toContain(r.restart);
          expect(['yes', 'partial', 'no']).toContain(r.reversible);
          // fontes oficiais, evidências e data de verificação
          expect(r.sources.length, `${where}: sem fonte`).toBeGreaterThan(0);
          for (const s of r.sources) {
            expect(s.url, where).toMatch(/^https:\/\//);
            expect(s.verifiedAt, where).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          }
          expect(r.evidence.length, `${where}: sem evidência`).toBeGreaterThan(0);
          // ligada ao componente que a motivou
          expect(r.component.length).toBeGreaterThan(3);
          // categoria coerente com a ação
          if (r.category === 'automatic') {
            expect(r.action, where).not.toBeNull();
            expect(r.action?.executable, `${where}: ação automática precisa existir no catálogo fixo de execução`).toBe(true);
            expect(Object.keys(ACTION_CATALOG), where).toContain(r.action?.id);
            // uma automática pode trazer a alternativa manual (tutorial e/ou página das Configurações), nunca um texto solto
            if (r.manual) expect(r.manual.tutorialId !== null || r.manual.settingsPage !== undefined, where).toBe(true);
            expect(r.evidence[0]?.confidence, `${where}: automática exige evidência principal verificada`).toBe('verified');
            if (r.reversible === 'no') expect(r.risks, where).toMatch(/confirmação específica/);
          }
          if (r.category === 'manual') {
            expect(r.manual, where).not.toBeNull();
            expect(r.action).toBeNull();
          }
          if (r.category === 'not-recommended') {
            expect(r.action).toBeNull();
            expect(r.manual).toBeNull();
          }
          // sem promessas de ganho
          expect(r.benefit, `${where}: promessa de ganho`).not.toMatch(PROMISE);
          expect(`${r.why} ${r.what}`, `${where}: promessa de ganho`).not.toMatch(PROMISE);
          // sem menus inventados
          if (!MENU_PATH_ALLOWED.has(r.ruleId)) expect(r.what, `${where}: caminho de menu sem fonte`).not.toMatch(/ > /);
          // quando é dedução, a recomendação diz isso
          const usesEstimate = r.evidence.some((e) => e.confidence === 'estimated');
          if (usesEstimate && r.category === 'manual') {
            const disclosed = r.caveats.length > 0 || r.compat.some((c) => c.result === 'unknown') || /dedu|estimativa/i.test(`${r.why} ${r.compat.map((c) => c.basis).join(' ')}`);
            expect(disclosed, `${where}: evidência estimada sem ressalva`).toBe(true);
          }
        }
        for (const l of plan.limitations) expect(l.reason.length, `${l.ruleId}: limitação sem motivo`).toBeGreaterThan(10);
        for (const c of plan.checked) expect(c.detail.length).toBeGreaterThan(10);
      }
    }
  }, 60_000);

  it('toda regra do catálogo tem id único e título', () => {
    const ruleIds = RULES.map((r) => r.id);
    expect(new Set(ruleIds).size).toBe(ruleIds.length);
    expect(RULES.every((r) => r.title.length > 3)).toBe(true);
  });

  it('o catálogo cobre os três níveis e as três categorias', async () => {
    expect(new Set(RULES.map((r) => r.level))).toEqual(new Set(['basic', 'intermediate', 'advanced']));
    const seen = new Set<string>();
    for (const { variant } of variants) {
      const { plan } = await planFor(variant, 'competitive', 'advanced');
      plan.recommendations.forEach((r) => seen.add(r.category));
    }
    expect(seen).toEqual(new Set(['automatic', 'manual', 'not-recommended']));
  });
});
