import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPlan } from '../../src/main/engine/engine';
import { GAME_FACTS, buildGameCompatibility, gameChecks, platformRequired } from '../../src/main/engine/games';
import { RULES } from '../../src/main/engine/rules';
import { SOURCES } from '../../src/main/engine/sources';
import { activeGoals, GAMES, GAME_BY_ID, GAME_IDS, gamingGoals, profileLabel, purposeOf, PURPOSE_GOAL, PURPOSES, type GameId } from '../../src/shared/games';
import { NOW, runFixtureScan, type Raw } from './helpers/scan-fixtures';
import { checkedIds, gpus, hw, NO_NVIDIA, planFor, rec, recs, sys } from './helpers/engine-fixtures';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const tripwires = JSON.parse(readFileSync(path.join(ROOT, 'src', 'main', 'engine', 'source-tripwires.json'), 'utf8')) as Record<string, unknown>;
const present = (id: string): string[] => {
  const spec = tripwires[id];
  return Array.isArray(spec) ? (spec as string[]) : ((spec as { present?: string[] } | undefined)?.present ?? []);
};
const absent = (id: string): string[] => {
  const spec = tripwires[id];
  return Array.isArray(spec) ? [] : ((spec as { absent?: string[] } | undefined)?.absent ?? []);
};

/* ───────── Mutações de cenário sobre o computador de referência (Windows 11, 32 GB, RTX 5060 8 GB, TPM 2.0, Secure Boot) ───────── */
const windows10 = (raw: Raw) => {
  raw['os'].caption = 'Microsoft Windows 10 Pro';
  raw['os'].buildNumber = '19045';
};
const secureBootOff = (raw: Raw) => void (raw['board'].secureBoot = 0);
const legacyBios = (raw: Raw) => {
  raw['board'].firmwareType = 1;
  raw['board'].secureBoot = null;
};
const mbrSystemDisk = (raw: Raw) => {
  for (const d of raw['storage'].disks) if (d.isSystem) d.partitionStyle = 'MBR';
};
const tpm = (value: Raw | null) => (raw: Raw) => void (raw['security'].tpm = value);
const ramGB = (gb: number) => (raw: Raw) => {
  raw['memory'].modules = [{ ...raw['memory'].modules[0], capacityBytes: gb * 1024 ** 3 }];
};
const freeGB = (gb: number) => (raw: Raw) => {
  for (const v of raw['storage'].volumes) v.freeBytes = gb * 1024 ** 3;
};

describe('dados dos jogos: cada fato tem fonte e é conferível', () => {
  it('há fatos para todos os jogos da lista, e só para eles', () => {
    expect(Object.keys(GAME_FACTS).sort()).toEqual([...GAME_IDS].sort());
    expect(GAMES.map((g) => g.id).sort()).toEqual([...GAME_IDS].sort());
    expect(new Set(GAMES.map((g) => g.badge.mark)).size).toBe(GAMES.length); // emblemas distintos
  });

  it('toda fonte citada existe no catálogo, é de domínio oficial e tem data de conferência', () => {
    const ids = new Set<string>();
    for (const f of Object.values(GAME_FACTS)) {
      for (const r of [f.ramGB, f.vramGB, f.freeStorageGB]) if (r) ids.add(r.source);
      for (const x of [f.storage, f.windows, ...f.listed, ...f.facts]) if (x) ids.add(x.source);
      if (f.platform) [f.platform.source, ...(f.platform.more ?? [])].forEach((s) => ids.add(s));
    }
    expect(ids.size).toBeGreaterThan(8);
    for (const id of ids) {
      const s = (SOURCES as Record<string, { url: string; verifiedAt: string }>)[id];
      expect(s, `fonte inexistente: ${id}`).toBeDefined();
      expect(s!.url).toMatch(/^https:\/\//);
      expect(s!.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('números coerentes: o mínimo nunca passa do recomendado, e não há valores absurdos', () => {
    for (const f of Object.values(GAME_FACTS)) {
      for (const r of [f.ramGB, f.vramGB, f.freeStorageGB]) {
        if (!r) continue;
        if (r.min !== undefined && r.rec !== undefined) expect(r.min, f.id).toBeLessThanOrEqual(r.rec);
        for (const v of [r.min, r.rec]) if (v !== undefined) expect(v, f.id).toBeGreaterThan(0);
      }
      expect(f.ramGB?.min ?? 1, f.id).toBeLessThanOrEqual(64);
    }
  });

  it('cada afirmação sobre o NVIDIA Reflex tem uma frase-testemunho que o verificador relê na página da NVIDIA', () => {
    const phrase: Record<GameId, string | null> = { valorant: 'Valorant', cs2: 'Counter-Strike 2', fortnite: 'Fortnite', warzone: 'Call of Duty: Warzone', 'gta-fivem': 'Grand Theft Auto V', 'arc-raiders': 'ARC Raiders', 'single-player': null };
    for (const id of GAME_IDS) {
      const listed = GAME_FACTS[id].reflex.listed;
      if (listed === null) continue;
      expect(phrase[id], id).not.toBeNull();
      if (listed) expect(present('nvidiaReflexGames'), `${id} consta na lista`).toContain(phrase[id]);
      else expect(absent('nvidiaReflexGames'), `${id} NÃO consta na lista`).toContain(phrase[id]);
    }
  });

  it('o Anti-Lag 2 só é afirmado onde a página da AMD o cita (Counter-Strike 2), e o verificador confere', () => {
    const listed = GAME_IDS.filter((id) => GAME_FACTS[id].antiLag2.listed === true);
    expect(listed).toEqual(['cs2']);
    expect(present('amdAntiLag')).toContain('Counter-Strike 2');
  });

  it('as exigências de TPM e Secure Boot têm frases-testemunho nas páginas legíveis, e as ilegíveis estão declaradas', () => {
    expect(present('riotValorantSpecs').some((p) => /TPM 2\.0/.test(p) && /Secure Boot/.test(p))).toBe(true);
    expect(present('activisionTpm').some((p) => /TPM 2\.0 and Secure Boot are required/.test(p))).toBe(true);
    // as páginas da Epic só abrem num navegador: o catálogo diz isso em vez de fingir que o verificador as relê
    const blocked = tripwires['_bloqueiaRobo'] as string[];
    for (const id of ['epicFortniteSpecs', 'epicFortniteTpm', 'fortniteAntiCheat']) expect(blocked).toContain(id);
    // a página de requisitos é legível hoje e tem frases-testemunho; as de TPM e anti-cheat não têm (só abrem em navegador)
    expect(present('epicFortniteSpecs').length).toBeGreaterThan(2);
    expect(present('epicFortniteTpm')).toEqual([]);
    expect(present('fortniteAntiCheat')).toEqual([]);
    expect(GAME_FACTS.fortnite.limits.join(' ')).toMatch(/só carregam em um navegador/);
  });

  it('nenhum logotipo oficial é usado: o emblema é um monograma do Mago e o código não referencia imagens externas', () => {
    for (const g of GAMES) expect(g.badge.mark.length, g.id).toBeLessThanOrEqual(3);
    const shared = readFileSync(path.join(ROOT, 'src', 'shared', 'games.ts'), 'utf8');
    expect(shared).not.toMatch(/https?:\/\/|\.png|\.svg|\.ico|\.jpg/i);
    expect(shared).toMatch(/logotipos oficiais são marcas registradas/);
  });

  it('os textos dos jogos não prometem ganho nem garantem resultado', () => {
    const PROMISE = /(?<!não é )\bgarant(e|ido|imos)\b|\d+\s?%\s*(mais|de)\s*(FPS|desempenho)|\bmais\s+rápid[oa]\b/i;
    for (const g of GAMES) expect(`${g.summary} ${g.kind}`, g.id).not.toMatch(PROMISE);
    for (const f of Object.values(GAME_FACTS)) for (const t of [...f.facts.map((x) => x.text), ...f.limits, f.platform?.text ?? '']) expect(t, f.id).not.toMatch(PROMISE);
  });
});

describe('perfil: finalidade, jogo e objetivos ativos', () => {
  it('as finalidades traduzem para os objetivos que as regras entendem', () => {
    expect(PURPOSES.map((p) => p.id)).toEqual(['work', 'gaming', 'general']);
    expect(PURPOSE_GOAL).toEqual({ work: 'work', gaming: 'gaming-fps', general: 'general' });
    for (const [purpose, goal] of Object.entries(PURPOSE_GOAL)) expect(purposeOf(goal as never)).toBe(purpose);
  });

  it('Trabalho e Uso geral valem só para si; Jogos vale pelo conjunto do jogo (latência só em jogos de latência)', () => {
    expect(activeGoals('work', 'valorant')).toEqual(['work']);
    expect(activeGoals('general', 'cs2')).toEqual(['general']);
    expect(activeGoals('gaming-fps', 'valorant')).toContain('competitive');
    expect(activeGoals('gaming-fps', 'cs2')).toContain('competitive');
    for (const id of ['fortnite', 'warzone', 'arc-raiders', 'gta-fivem', 'single-player'] as const) expect(activeGoals('gaming-fps', id), id).not.toContain('competitive');
    // sem jogo escolhido, mantém o que a pessoa tinha (versões anteriores)
    expect(activeGoals('competitive', null)).toEqual(expect.arrayContaining(['competitive', 'gaming-fps', 'stutter']));
    expect(gamingGoals(null)).toEqual(['gaming-fps', 'stutter']);
  });

  it('o rótulo do perfil nomeia o jogo, e avisa quando falta escolhê-lo', () => {
    expect(profileLabel('work', 'valorant')).toBe('Trabalho');
    expect(profileLabel('general', null)).toBe('Uso geral');
    expect(profileLabel('gaming-fps', 'warzone')).toBe('Jogos: Call of Duty: Warzone');
    expect(profileLabel('gaming-fps', null)).toMatch(/nenhum jogo escolhido/);
  });
});

describe('o plano muda com o perfil e com o jogo', () => {
  it('o jogo só vale no perfil Jogos: nos outros ele fica guardado, mas o plano o ignora', async () => {
    const work = (await planFor({}, 'work', 'advanced', 'valorant')).plan;
    expect(work.game).toBeNull();
    expect(work.profile).toMatchObject({ purpose: 'work', game: null, needsGame: false });
    const general = (await planFor({}, 'general', 'advanced', 'valorant')).plan;
    expect(general.game).toBeNull();
    expect(general.profile.game).toBeNull();
    const gaming = (await planFor({}, 'gaming-fps', 'advanced', 'valorant')).plan;
    expect(gaming.game?.gameId).toBe('valorant');
    expect(gaming.profile).toMatchObject({ purpose: 'gaming', game: { id: 'valorant' }, needsGame: false });
  });

  it('Jogos sem jogo escolhido avisa (needsGame) e não inventa compatibilidade', async () => {
    const { plan } = await planFor({}, 'gaming-fps', 'basic', null);
    expect(plan.profile.needsGame).toBe(true);
    expect(plan.game).toBeNull();
    expect(plan.profile.label).toMatch(/nenhum jogo escolhido/);
  });

  it('no Trabalho nenhuma regra de jogo, de GPU para jogos ou de latência aparece, em nenhum nível', async () => {
    for (const level of ['basic', 'intermediate', 'advanced'] as const) {
      const { plan } = await planFor({}, 'work', level, 'valorant');
      const ids = [...plan.recommendations.map((r) => r.ruleId), ...checkedIds(plan), ...plan.hiddenByLevel.map((h) => h.id.split(':')[0]!)];
      for (const gaming of ['gpu.reflex', 'gpu.antilag', 'gpu.nvcp-power-mode', 'gpu.rebar', 'win.gamemode', 'game.requirements', 'game.platform-security', 'norec.hvci']) {
        expect(ids, `${level}: ${gaming}`).not.toContain(gaming);
      }
    }
  });

  it('cada jogo traz a sua própria comparação, com as fontes oficiais dele', async () => {
    const { scan } = await runFixtureScan();
    for (const id of GAME_IDS) {
      const compat = buildGameCompatibility(scan, id);
      expect(compat.gameId).toBe(id);
      expect(compat.name).toBe(GAME_BY_ID[id].name);
      for (const c of compat.checks) expect(c.source.url, `${id}/${c.id}`).toMatch(/^https:\/\//);
    }
    const ids = (g: GameId) => buildGameCompatibility(scan, g).checks.map((c) => c.id);
    expect(ids('warzone')).toEqual(expect.arrayContaining(['ram', 'vram', 'storage-free', 'storage-kind', 'windows', 'tpm', 'secure-boot']));
    expect(ids('arc-raiders')).toEqual(['ram', 'windows']);
    expect(ids('single-player')).toEqual([]);
    expect(buildGameCompatibility(scan, 'single-player').limits.join(' ')).toMatch(/não existe uma fonte oficial/);
  });

  it('computador de referência (32 GB, RTX 5060 de 8 GB, Windows 11, TPM 2.0, Secure Boot): nenhum jogo fica abaixo do mínimo', async () => {
    for (const id of GAME_IDS) {
      const { plan } = await planFor({}, 'gaming-fps', 'advanced', id);
      const below = plan.game!.checks.filter((c) => c.status === 'below-minimum' || c.status === 'below-recommended');
      expect(below.map((c) => `${id}/${c.id}`), id).toEqual([]);
      expect(recs(plan, 'game.requirements'), id).toEqual([]);
      expect(rec(plan, 'game.platform-security'), id).toBeUndefined();
    }
  });
});

describe('Reflex e Anti-Lag por jogo (listas oficiais)', () => {
  it('Valorant, CS2, Fortnite, Warzone e GTA V: a recomendação do Reflex aparece com a nota e a fonte da NVIDIA', async () => {
    for (const id of ['valorant', 'cs2', 'fortnite', 'warzone', 'gta-fivem'] as const) {
      const { plan } = await planFor({}, 'gaming-fps', 'advanced', id);
      const r = rec(plan, 'gpu.reflex');
      expect(r, id).toBeDefined();
      expect(r!.gameNote?.text, id).toMatch(/consta na lista oficial da NVIDIA/);
      expect(r!.gameNote?.source?.id, id).toBe('nvidiaReflexGames');
    }
    // o FiveM não é o GTA V: a nota diz que a lista cita só o GTA V
    expect((await planFor({}, 'gaming-fps', 'advanced', 'gta-fivem')).plan.recommendations.find((x) => x.ruleId === 'gpu.reflex')!.gameNote?.text).toMatch(/não menciona o FiveM/);
  });

  it('ARC Raiders não consta na lista: o Reflex sai da lista de recomendações, com o motivo e a fonte, e nada some em silêncio', async () => {
    const { plan } = await planFor({}, 'gaming-fps', 'advanced', 'arc-raiders');
    expect(rec(plan, 'gpu.reflex')).toBeUndefined();
    const n = plan.notApplicable.find((x) => x.ruleId === 'gpu.reflex');
    expect(n?.reason).toMatch(/não consta na lista oficial da NVIDIA/);
    expect(n?.source?.id).toBe('nvidiaReflexGames');
  });

  it('jogos de história: ajustes de latência (Reflex e Anti-Lag) não entram, e o motivo aparece', async () => {
    const { plan } = await planFor({ mutations: hw(gpus({ name: 'NVIDIA GeForce RTX 5060', vendorId: '10DE' })) }, 'gaming-fps', 'advanced', 'single-player');
    expect(rec(plan, 'gpu.reflex')).toBeUndefined();
    expect(plan.notApplicable.find((x) => x.ruleId === 'gpu.reflex')?.reason).toMatch(/qualidade visual e estabilidade/);
    // o que não é de latência continua valendo
    expect(plan.recommendations.length + plan.checked.length).toBeGreaterThan(3);
  });

  it('sem jogo escolhido nada é retirado nem anotado', async () => {
    const { plan } = await planFor({}, 'gaming-fps', 'advanced', null);
    expect(plan.notApplicable).toEqual([]);
    expect(rec(plan, 'gpu.reflex')?.gameNote).toBeNull();
  });
});

describe('TPM 2.0 e Secure Boot exigidos pelo anti-cheat', () => {
  it('Warzone: Secure Boot desligado vira recomendação manual de prioridade alta, com os riscos que a Activision descreve', async () => {
    const { plan } = await planFor({ mutations: hw(secureBootOff) }, 'gaming-fps', 'intermediate', 'warzone');
    const r = rec(plan, 'game.platform-security')!;
    expect(r).toBeDefined();
    expect(r.category).toBe('manual');
    expect(r.priority).toBe('high');
    expect(r.title).toMatch(/Secure Boot/);
    expect(r.title).not.toMatch(/TPM/); // o TPM 2.0 está presente: só falta o Secure Boot
    expect(r.risks).toMatch(/falha de inicialização/);
    expect(r.risks).toMatch(/BitLocker/);
    expect(r.sources.map((s) => s.id)).toContain('activisionTpm');
    expect(r.restart).toBe('yes');
    expect(r.action).toBeNull(); // o Mago nunca mexe na BIOS
    // verificações de compatibilidade honestas: o que o Mago não lê aparece como "não confirmado"
    expect(r.compat.find((c) => /BitLocker/.test(c.description))?.result).toBe('unknown');
    expect(r.compat.find((c) => /dual boot/i.test(c.description))?.result).toBe('unknown');
  });

  it('TPM ausente ou antigo também é detectado, e os dois juntos aparecem no mesmo aviso', async () => {
    const old = (await planFor({ mutations: sys(tpm({ present: true, enabled: true, specVersion: '1.2, 0, 1.59' })) }, 'gaming-fps', 'intermediate', 'warzone')).plan;
    expect(rec(old, 'game.platform-security')?.title).toMatch(/TPM 2\.0/);
    const both = (await planFor({ mutations: { 'collect-hardware.ps1': secureBootOff, 'collect-system.ps1': tpm({ present: true, enabled: true, specVersion: '1.2, 0, 1.59' }) } }, 'gaming-fps', 'intermediate', 'warzone')).plan;
    expect(rec(both, 'game.platform-security')?.title).toMatch(/TPM 2\.0 e Secure Boot/);
  });

  it('VALORANT: só exige no Windows 11. No Windows 10 o Mago diz que não é exigido, em vez de alarmar', async () => {
    const w11 = (await planFor({ mutations: hw(secureBootOff) }, 'gaming-fps', 'intermediate', 'valorant')).plan;
    expect(rec(w11, 'game.platform-security')?.priority).toBe('high');
    const w10 = (await planFor({ mutations: { 'collect-hardware.ps1': secureBootOff, 'collect-system.ps1': windows10 } }, 'gaming-fps', 'intermediate', 'valorant')).plan;
    expect(rec(w10, 'game.platform-security')).toBeUndefined();
    expect(w10.checked.find((c) => c.ruleId === 'game.platform-security')?.detail).toMatch(/Windows 10.*só exige.*Windows 11/);
  });

  it('Fortnite: só nos torneios, então a recomendação é de prioridade baixa e diz isso', async () => {
    const { plan } = await planFor({ mutations: hw(secureBootOff) }, 'gaming-fps', 'intermediate', 'fortnite');
    const r = rec(plan, 'game.platform-security')!;
    expect(r.priority).toBe('low');
    expect(r.title).toMatch(/torneios/);
    expect(r.benefit).toMatch(/Fora dos torneios, não muda nada/);
    expect(r.sources.map((s) => s.id)).toEqual(expect.arrayContaining(['fortniteAntiCheat', 'epicFortniteTpm']));
    expect(r.caveats.join(' ')).toMatch(/IOMMU/); // o que o Mago não lê é dito
  });

  it('BIOS legada ou disco MBR: NÃO recomenda ligar o Secure Boot (o Windows atual não suporta e poderia não iniciar)', async () => {
    for (const mutation of [legacyBios, mbrSystemDisk]) {
      const { plan } = await planFor({ mutations: hw(mutation) }, 'gaming-fps', 'intermediate', 'warzone');
      const r = rec(plan, 'game.platform-security');
      // com o disco em MBR o Secure Boot do fixture continua "ligado": só o caso legado/MBR com Secure Boot desligado é bloqueado
      if (mutation === legacyBios) {
        expect(r?.category, 'bios legada').toBe('not-recommended');
        expect(r?.title).toMatch(/Não ative o Secure Boot ainda/);
        expect(r?.compat.find((c) => /UEFI/.test(c.description))?.result).toBe('fail');
      } else {
        expect(r, 'disco MBR com Secure Boot já ligado').toBeUndefined();
      }
    }
    const mbrOff = (await planFor({ mutations: hw((raw) => { mbrSystemDisk(raw); secureBootOff(raw); }) }, 'gaming-fps', 'intermediate', 'warzone')).plan;
    expect(rec(mbrOff, 'game.platform-security')?.category).toBe('not-recommended');
    expect(rec(mbrOff, 'game.platform-security')?.compat.find((c) => /GPT/.test(c.description))?.result).toBe('fail');
  });

  it('TPM ilegível (sem administrador) vira "não foi possível avaliar", nunca um alarme', async () => {
    const { plan } = await planFor({ mutations: sys(tpm(null)) }, 'gaming-fps', 'intermediate', 'warzone');
    expect(rec(plan, 'game.platform-security')).toBeUndefined();
    expect(plan.limitations.some((l) => l.ruleId === 'game.platform-security')).toBe(true);
  });

  it('jogos sem exigência documentada não geram aviso de plataforma (ARC Raiders, CS2, GTA V/FiveM, história)', async () => {
    for (const id of ['arc-raiders', 'cs2', 'gta-fivem', 'single-player'] as const) {
      const { plan } = await planFor({ mutations: hw(secureBootOff) }, 'gaming-fps', 'advanced', id);
      expect(rec(plan, 'game.platform-security'), id).toBeUndefined();
      expect(plan.checked.some((c) => c.ruleId === 'game.platform-security'), id).toBe(false);
    }
  });

  it('platformRequired respeita o tipo de exigência', async () => {
    const { scan } = await runFixtureScan();
    expect(platformRequired(GAME_FACTS.warzone, scan)).toBe(true);
    expect(platformRequired(GAME_FACTS.valorant, scan)).toBe(true); // o fixture é Windows 11
    expect(platformRequired(GAME_FACTS.fortnite, scan)).toBe(false);
    expect(platformRequired(GAME_FACTS.cs2, scan)).toBe(false);
  });
});

describe('requisitos oficiais: o Mago só compara o que a fonte publica', () => {
  it('RAM abaixo do mínimo vira aviso de prioridade alta, sem prometer ajuste de software', async () => {
    const { plan } = await planFor({ mutations: hw(ramGB(8)) }, 'gaming-fps', 'basic', 'arc-raiders');
    const r = rec(plan, 'game.requirements')!;
    expect(r.title).toBe('Memória RAM abaixo do mínimo oficial de ARC Raiders');
    expect(r.priority).toBe('high');
    expect(r.what).toMatch(/Nenhum ajuste de software resolve/);
    expect(r.action).toBeNull();
    expect(r.why).toMatch(/12 GB/);
    expect(r.sources.map((s) => s.id)).toEqual(['steamArcRaiders']);
  });

  it('entre o mínimo e o recomendado não é alarme: fica como informação no que foi verificado', async () => {
    const { plan } = await planFor({ mutations: hw(ramGB(12)) }, 'gaming-fps', 'basic', 'fortnite');
    expect(recs(plan, 'game.requirements')).toEqual([]);
    expect(plan.checked.find((c) => c.ruleId === 'game.requirements')?.detail).toMatch(/Abaixo do recomendado: Memória RAM/);
    expect(plan.game!.checks.find((c) => c.id === 'ram')?.status).toBe('below-recommended');
  });

  it('FiveM: o mínimo é o do FiveM (8 GB), e o espaço em disco é dito como soma do Mago', async () => {
    const { plan } = await planFor({ mutations: hw(ramGB(6)) }, 'gaming-fps', 'basic', 'gta-fivem');
    const ram = plan.game!.checks.find((c) => c.id === 'ram')!;
    expect(ram.status).toBe('below-minimum');
    expect(ram.official).toMatch(/mínimo 8 GB/);
    expect(ram.note).toMatch(/GTA V sozinho pede 4 GB/);
    expect(plan.game!.limits.join(' ')).toMatch(/soma do Mago/);
  });

  it('espaço livre insuficiente leva ao tutorial do Sensor de Armazenamento; Warzone exige SSD', async () => {
    const { plan } = await planFor({ mutations: hw(freeGB(50)) }, 'gaming-fps', 'basic', 'warzone');
    const r = recs(plan, 'game.requirements').find((x) => x.id.endsWith('storage-free'))!;
    expect(r.manual?.tutorialId).toBe('windows.free-space');
    expect(r.why).toMatch(/116/);
    const hdd = (await planFor({ mutations: hw((raw) => { for (const d of raw['storage'].disks) d.mediaType = 'HDD'; }) }, 'gaming-fps', 'basic', 'warzone')).plan;
    expect(hdd.game!.checks.find((c) => c.id === 'storage-kind')?.status).toBe('below-minimum');
  });

  it('VRAM: compara só placa dedicada; sem placa dedicada diz que não compara a memória compartilhada', async () => {
    const small = (await planFor({ mutations: hw(gpus({ name: 'NVIDIA GeForce GT 1030', vendorId: '10DE', vramBytes: 2 * 1024 ** 3 })), result: NO_NVIDIA }, 'gaming-fps', 'basic', 'warzone')).plan;
    expect(small.game!.checks.find((c) => c.id === 'vram')?.status).toBe('below-minimum'); // 2 GB < 3 GB
    const integrated = (await planFor({ mutations: hw(gpus({ name: 'AMD Radeon(TM) Graphics', vendorId: '1002' })), result: NO_NVIDIA }, 'gaming-fps', 'basic', 'warzone')).plan;
    const vram = integrated.game!.checks.find((c) => c.id === 'vram')!;
    expect(vram.status).toBe('unknown');
    expect(vram.note).toMatch(/memória de vídeo é compartilhada/);
    // uma placa "de 8 GB" que o driver informa como ~7,96 GB atende o requisito de 8 GB (os fabricantes arredondam)
    const eight = (await planFor({ mutations: hw(gpus({ name: 'NVIDIA GeForce RTX 3070', vendorId: '10DE', vramBytes: Math.round(7.96 * 1024 ** 3) })), result: NO_NVIDIA }, 'gaming-fps', 'basic', 'warzone')).plan;
    expect(eight.game!.checks.find((c) => c.id === 'vram')?.status).toBe('pass');
  });

  it('Windows abaixo do aceito pela fonte vira aviso com o caminho de atualização', async () => {
    const { plan } = await planFor({ mutations: sys((raw) => { raw['os'].caption = 'Microsoft Windows 10 Pro'; raw['os'].buildNumber = '19044'; }) }, 'gaming-fps', 'basic', 'warzone');
    const r = recs(plan, 'game.requirements').find((x) => x.id.endsWith('windows'))!;
    expect(r.what).toMatch(/Windows Update/);
    expect(r.title).toMatch(/Windows abaixo do mínimo oficial de Call of Duty: Warzone/);
  });

  it('o Mago nunca compara modelos de processador e placa de vídeo: mostra a lista oficial e diz que não compara', async () => {
    const { scan } = await runFixtureScan();
    for (const id of ['valorant', 'fortnite', 'warzone', 'arc-raiders', 'gta-fivem'] as const) {
      const compat = buildGameCompatibility(scan, id);
      expect(compat.listedHardware.length, id).toBeGreaterThan(0);
      expect(compat.checks.map((c) => c.id), id).not.toContain('cpu');
      expect(compat.checks.map((c) => c.id), id).not.toContain('gpu');
    }
    // dado ilegível nunca vira "atende"
    const unreadable = (await runFixtureScan({ mutations: hw((raw) => void (raw['memory'].modules = [])) })).scan;
    const checks = gameChecks({ ...unreadable, memory: { ...unreadable.memory, totalGB: { value: null, confidence: 'unavailable', source: 'x' } } }, GAME_FACTS.warzone);
    expect(checks.find((c) => c.id === 'ram')?.status).toBe('unknown');
  });
});

describe('estabilidade do motor com os perfis', () => {
  it('o plano é determinístico para o mesmo perfil e jogo', async () => {
    const { scan } = await runFixtureScan();
    for (const id of GAME_IDS) {
      const a = buildPlan(scan, { goal: 'gaming-fps', level: 'advanced', game: id }, RULES, NOW);
      const b = buildPlan(scan, { goal: 'gaming-fps', level: 'advanced', game: id }, RULES, NOW);
      expect(b).toEqual(a);
    }
  });

  it('cada recomendação de jogo cita fonte oficial, tem as informações exigidas e nunca traz ação executável', async () => {
    const PROMISE = /(?<!não é )\bgarant(e|ido|imos)\b|\d+\s?%\s*(mais|de)\s*(FPS|desempenho|velocidade|fps)|\bmais\s+rápid[oa]\b/i;
    const scenarios = [{}, { mutations: hw(secureBootOff) }, { mutations: hw(ramGB(4)) }, { mutations: hw(legacyBios) }];
    for (const variant of scenarios) {
      for (const id of GAME_IDS) {
        const { plan } = await planFor(variant, 'gaming-fps', 'advanced', id);
        for (const r of plan.recommendations.filter((x) => x.ruleId.startsWith('game.'))) {
          const where = `${id} ${r.id}`;
          expect(r.sources.length, where).toBeGreaterThan(0);
          expect(r.evidence.length, where).toBeGreaterThan(0);
          for (const f of [r.what, r.why, r.benefit, r.risks, r.revert]) expect(f.length, where).toBeGreaterThan(10);
          expect(`${r.title} ${r.what} ${r.why} ${r.benefit}`, where).not.toMatch(PROMISE);
          expect(r.action, where).toBeNull();
          expect(r.category === 'automatic', where).toBe(false);
        }
      }
    }
  });
});
