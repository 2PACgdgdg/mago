import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';
import { RULES } from '../../src/main/engine/rules';
import { isProtectedProcess, WORK_THRESHOLDS } from '../../src/main/engine/rules/work';
import { getTutorial } from '../../src/main/tutorials/catalog';
import { ACTION_IDS } from '../../src/shared/optimization';
import { GAME_IDS, WORK_GUARANTEES } from '../../src/shared/games';
import { LEVELS, type Level } from '../../src/shared/recommendations';
import { gpus, hw, planFor, rec, sys } from './helpers/engine-fixtures';
import type { Raw } from './helpers/scan-fixtures';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const ramGB = (gb: number) => (raw: Raw) => {
  raw['memory'].modules = [{ ...raw['memory'].modules[0], capacityBytes: gb * 1024 ** 3 }];
};
const processes = (list: Array<{ name: string; instances?: number; memoryMB: number }>) => (raw: Raw) => {
  raw['processes'] = { count: 180, topMemory: list.map((p) => ({ instances: 1, ...p })) };
};
const bootedDaysAgo = (days: number) => (raw: Raw) => {
  raw['os'].lastBoot = new Date(Date.parse('2026-10-11T22:00:00Z') - days * 86_400_000).toISOString();
};

/** Ações que o modo Trabalho pode propor. Acrescentar uma ação ao catálogo obriga a decidir se ela pode chegar até aqui. */
/**
 * O papel de parede do Mago (personalize.mago-wallpaper) também vale no Trabalho: não toca em segurança, serviços, atualizações nem
 * programas de trabalho, é explicado, aprovado por você, registrado e tem desfazer (garantia 6). Revisado em 2026-11-29.
 */
const WORK_ALLOWED_ACTIONS = ['storage.enable-trim', 'storage.clean-user-temp', 'storage.empty-recycle-bin', 'power.set-max-processor-state', 'power.set-balanced-plan', 'personalize.mago-wallpaper'];
/** Ações de jogos: as regras delas só valem nos perfis de jogos, então nunca chegam ao modo Trabalho (a verificação está abaixo). */
const GAMING_ONLY_ACTIONS = ['power.set-high-performance-plan', 'gaming.enable-game-mode', 'input.disable-mouse-acceleration', 'input.disable-usb-selective-suspend'];
/** Ações de serviços do Windows: só nos perfis de jogos e Uso geral (e no nível Avançado), NUNCA no Trabalho, que promete não mexer em serviços. */
const NOT_FOR_WORK_ACTIONS = ['services.disable-telemetry', 'services.disable-fax', 'services.disable-xbox'];
/** Etapa 3: efeitos visuais valem para jogos e Uso geral, nunca para o Trabalho (a interface do dia a dia é a ferramenta de quem trabalha). */
const GENERAL_NOT_WORK_ACTIONS = ['visual.reduce-effects'];
const ALL_REVIEWED_ACTIONS = [...WORK_ALLOWED_ACTIONS, ...GAMING_ONLY_ACTIONS, ...NOT_FOR_WORK_ACTIONS, ...GENERAL_NOT_WORK_ACTIONS];
/** O único script de ação que pode mexer em serviços (lista fixa, conferida em actions-scripts.test.ts). */
const SERVICES_SCRIPT = 'action-services.ps1';

/** Cenários de computador: tudo o que o modo Trabalho vê nos testes. */
const SCENARIOS: Array<{ name: string; variant: Parameters<typeof planFor>[0] }> = [
  { name: 'referência', variant: {} },
  { name: 'pouca RAM e programas pesados', variant: { mutations: { 'collect-hardware.ps1': ramGB(8), 'collect-system.ps1': processes([{ name: 'Photoshop', memoryMB: 4000 }, { name: 'chrome', instances: 20, memoryMB: 2500 }]) } } },
  { name: 'ligado há muitos dias', variant: { mutations: sys(bootedDaysAgo(15)) } },
  {
    name: 'segurança desligada',
    variant: {
      mutations: sys((raw) => {
        raw['security'].uac = 0;
        raw['security'].firewall = { allEnabled: false, profiles: 3 };
        raw['security'].antivirusProducts = [];
      })
    }
  },
  { name: 'Windows 10', variant: { mutations: sys((raw) => { raw['os'].caption = 'Microsoft Windows 10 Pro'; raw['os'].buildNumber = '19045'; }) } }
];

describe('o que o modo Trabalho garante (cada linha da tela é conferida aqui)', () => {
  it('a tela lista as garantias, e são as mesmas que os testes abaixo protegem', () => {
    expect(WORK_GUARANTEES.length).toBe(6);
    const text = WORK_GUARANTEES.join(' ');
    for (const topic of [/atualizações do Windows/, /Defender.*firewall.*UAC/, /serviços do Windows/, /Não fecha programas/, /navegadores/, /aprovado por você/]) expect(text).toMatch(topic);
  });

  it('garantia 3 e 1: nenhuma ação do catálogo mexe em serviços, atualizações, Defender, firewall ou UAC (e o catálogo só tem as ações revisadas)', () => {
    expect([...ACTION_IDS].sort()).toEqual([...ALL_REVIEWED_ACTIONS].sort());
    expect(Object.keys(ACTION_CATALOG).sort()).toEqual([...ALL_REVIEWED_ACTIONS].sort());
    const FORBIDDEN = /Stop-Service|Set-Service|Disable-Service|\bsc(\.exe)?\s+(stop|config)|wuauserv|UsoSvc|Set-MpPreference|DisableRealtimeMonitoring|DisableAntiSpyware|EnableLUA|advfirewall\s+set|Set-NetFirewallProfile|NetFirewallRule|NoAutoUpdate|WindowsUpdate\\AU|Remove-Item\s+-Path\s+['"]?HKLM/i;
    const dir = path.join(ROOT, 'resources', 'scripts');
    const actionScripts = readdirSync(dir).filter((f) => f.startsWith('action-'));
    expect(actionScripts.length).toBeGreaterThanOrEqual(8);
    // só as ações de serviços usam o script de serviços, e esse script é o ÚNICO liberado a mexer neles (o resto segue sem nenhum comando de serviço)
    for (const spec of Object.values(ACTION_CATALOG)) expect(spec.script === SERVICES_SCRIPT, spec.id).toBe(NOT_FOR_WORK_ACTIONS.includes(spec.id));
    for (const f of actionScripts.filter((x) => x !== SERVICES_SCRIPT)) {
      // os comentários explicam o que o script NÃO faz: confere só o código
      const code = readFileSync(path.join(dir, f), 'utf8')
        .split('\n')
        .filter((l) => !/^\s*#/.test(l))
        .join('\n');
      expect(code, f).not.toMatch(FORBIDDEN);
    }
  });

  it('garantias 1, 2 e 3: em nenhum nível e cenário o plano de Trabalho propõe ação fora da lista revisada nem automática em segurança', async () => {
    for (const scenario of SCENARIOS) {
      for (const level of LEVELS.map((l) => l.id) as Level[]) {
        const { plan } = await planFor(scenario.variant, 'work', level, 'valorant');
        const where = `${scenario.name}/${level}`;
        for (const r of plan.recommendations) {
          if (r.action) expect(WORK_ALLOWED_ACTIONS, `${where}: ${r.id}`).toContain(r.action.id);
          if (r.area === 'seguranca') expect(r.category, `${where}: ${r.id} (segurança nunca é automática)`).not.toBe('automatic');
        }
      }
    }
  });

  it('garantia 2: o Mago só manda LIGAR a proteção, nunca desligá-la (nenhum texto do plano de Trabalho instrui a desativar Defender, firewall, UAC ou atualizações)', async () => {
    const DISABLE = /\b(desativ|desabilit|desligu|desligar|parar)\w*\s+(o |a |as |os )?(microsoft defender|windows defender|defender|firewall|uac|controle de conta|windows update|atualizações)/i;
    for (const scenario of SCENARIOS) {
      const { plan } = await planFor(scenario.variant, 'work', 'advanced');
      for (const r of plan.recommendations) {
        expect(`${r.title} ${r.what}`, `${scenario.name}: ${r.id}`).not.toMatch(DISABLE);
      }
    }
    // e, com a segurança desligada, o plano manda religar
    const { plan } = await planFor(SCENARIOS[3]!.variant, 'work', 'basic');
    expect(rec(plan, 'sec.uac-off')?.title).toMatch(/Reativar|ativar|ligar/i);
    expect(rec(plan, 'sec.firewall-off')).toBeDefined();
  });

  it('garantia 4: o Mago não fecha nada, e processos do Windows, de segurança e de driver nunca viram candidatos', async () => {
    for (const name of ['svchost', 'System', 'dwm', 'MsMpEng', 'explorer', 'csrss', 'lsass', 'NVDisplay.Container', 'SecurityHealthService', 'audiodg']) expect(isProtectedProcess(name), name).toBe(true);
    for (const name of ['chrome', 'brave', 'Photoshop', 'Teams', 'Slack', 'Code']) expect(isProtectedProcess(name), name).toBe(false);
    const { plan } = await planFor({ mutations: sys(processes([{ name: 'svchost', instances: 60, memoryMB: 9000 }, { name: 'Photoshop', memoryMB: 3000 }, { name: 'MsMpEng', memoryMB: 1200 }])) }, 'work', 'basic');
    const r = rec(plan, 'work.heavy-processes')!;
    expect(r.category).toBe('manual');
    expect(r.action).toBeNull();
    expect(r.title).toMatch(/Photoshop/);
    for (const item of r.items) expect(item.protected, item.label).toBe(['svchost', 'MsMpEng'].includes(item.label));
    expect(r.items.find((i) => i.label === 'svchost')?.detail).toMatch(/não proposto/);
    expect(r.risks).toMatch(/não fecha nada sozinho/);
  });

  it('garantia 5: o modo Trabalho não toca em programas de terceiros (só orienta; nada executável é de terceiros)', async () => {
    for (const scenario of SCENARIOS) {
      const { plan } = await planFor(scenario.variant, 'work', 'advanced');
      for (const r of plan.recommendations.filter((x) => x.ruleId.startsWith('work.'))) {
        expect(r.category, r.id).toBe('manual');
        expect(r.action, r.id).toBeNull();
      }
    }
  });

  it('garantia 6: toda recomendação de Trabalho tem as informações exigidas, fonte oficial e como desfazer', async () => {
    for (const scenario of SCENARIOS) {
      const { plan } = await planFor(scenario.variant, 'work', 'advanced');
      for (const r of plan.recommendations) {
        const where = `${scenario.name}: ${r.id}`;
        expect(r.sources.length, where).toBeGreaterThan(0);
        for (const f of [r.what, r.why, r.benefit, r.risks, r.revert]) expect(f.length, where).toBeGreaterThan(10);
        expect(['yes', 'partial', 'no']).toContain(r.reversible);
      }
    }
  });
});

describe('regras do perfil Trabalho', () => {
  it('só valem no Trabalho: nenhum outro perfil as vê', async () => {
    expect(RULES.filter((r) => r.id.startsWith('work.')).every((r) => Array.isArray(r.goals) && r.goals.length === 1 && r.goals[0] === 'work')).toBe(true);
    const variant = { mutations: { 'collect-hardware.ps1': ramGB(8), 'collect-system.ps1': (raw: Raw) => { processes([{ name: 'Photoshop', memoryMB: 6000 }])(raw); bootedDaysAgo(20)(raw); } } };
    for (const goal of ['general', 'gaming-fps', 'competitive', 'stutter'] as const) {
      const { plan } = await planFor(variant, goal, 'advanced', 'valorant');
      expect(plan.recommendations.filter((r) => r.ruleId.startsWith('work.')), goal).toEqual([]);
      expect(plan.checked.filter((c) => c.ruleId.startsWith('work.')), goal).toEqual([]);
    }
    const work = (await planFor(variant, 'work', 'basic')).plan;
    expect(work.recommendations.some((r) => r.ruleId === 'work.heavy-processes')).toBe(true);
    expect(work.recommendations.some((r) => r.ruleId === 'work.restart')).toBe(true);
  });

  it('programas pesados: abaixo dos limites é "verificado", acima vira recomendação manual com a prioridade certa', async () => {
    const calm = (await planFor({ mutations: { 'collect-hardware.ps1': ramGB(16), 'collect-system.ps1': processes([{ name: 'chrome', instances: 10, memoryMB: 1500 }, { name: 'svchost', instances: 30, memoryMB: 900 }]) } }, 'work', 'basic')).plan;
    expect(rec(calm, 'work.heavy-processes')).toBeUndefined();
    expect(calm.checked.find((c) => c.ruleId === 'work.heavy-processes')?.detail).toMatch(/sem sinal de pressão/);

    const big = (await planFor({ mutations: { 'collect-hardware.ps1': ramGB(16), 'collect-system.ps1': processes([{ name: 'Photoshop', memoryMB: 3000 }]) } }, 'work', 'basic')).plan;
    const bigRec = rec(big, 'work.heavy-processes')!;
    expect(bigRec.priority).toBe('low');
    expect(bigRec.title).toBe('Revisar o que mais usa memória: Photoshop (2,9 GB)');

    const pressure = (await planFor({ mutations: { 'collect-hardware.ps1': ramGB(16), 'collect-system.ps1': processes([{ name: 'a', memoryMB: 6000 }, { name: 'b', memoryMB: 4000 }, { name: 'c', memoryMB: 3300 }]) } }, 'work', 'basic')).plan;
    expect(rec(pressure, 'work.heavy-processes')?.priority).toBe('medium');

    // só processos do sistema pesados: nada a recomendar (o Mago não manda mexer neles)
    const system = (await planFor({ mutations: { 'collect-hardware.ps1': ramGB(16), 'collect-system.ps1': processes([{ name: 'svchost', instances: 60, memoryMB: 9000 }]) } }, 'work', 'basic')).plan;
    expect(rec(system, 'work.heavy-processes')).toBeUndefined();
  });

  it('os limites são do Mago e a recomendação diz isso; a fonte é a página oficial da Microsoft', async () => {
    const { plan } = await planFor({ mutations: { 'collect-hardware.ps1': ramGB(8), 'collect-system.ps1': processes([{ name: 'Photoshop', memoryMB: 5000 }]) } }, 'work', 'basic');
    const r = rec(plan, 'work.heavy-processes')!;
    expect(r.sources.map((s) => s.id)).toEqual(['msPerfTips']);
    expect(r.caveats.join(' ')).toMatch(/critério do Mago, não da Microsoft/);
    expect(r.caveats.join(' ')).toMatch(/retrato do momento da análise/);
    expect(WORK_THRESHOLDS.appsShareOfRam).toBe(0.5);
  });

  it('reiniciar: só depois de 7 dias, em dias inteiros, dizendo que o limite é do Mago', async () => {
    const recent = (await planFor({ mutations: sys(bootedDaysAgo(2)) }, 'work', 'basic')).plan;
    expect(rec(recent, 'work.restart')).toBeUndefined();
    expect(recent.checked.find((c) => c.ruleId === 'work.restart')?.detail).toMatch(/menos de 7/);
    const old = (await planFor({ mutations: sys(bootedDaysAgo(15)) }, 'work', 'basic')).plan;
    const r = rec(old, 'work.restart')!;
    expect(r.title).toMatch(/ligado há 1[45] dias/);
    expect(r.title).not.toMatch(/\d\.\d/);
    expect(r.caveats.join(' ')).toMatch(/critério do Mago/);
    expect(r.restart).toBe('yes');
  });

  it('o tutorial das recomendações existe, usa a fonte da Microsoft e tem os dois métodos oficiais', () => {
    const t = getTutorial('windows.heavy-processes')!;
    expect(t.mode).toBe('alternatives');
    expect(t.variants.map((v) => v.id)).toEqual(['task-manager', 'background-permissions']);
    for (const v of t.variants) for (const s of v.steps) expect(s.source, v.id).toBe('msPerfTips');
    const bg = t.variants[1]!.steps.flatMap((s) => s.ui ?? []);
    expect(bg).toEqual(expect.arrayContaining(['Background app permissions', 'Let this app run in the background', 'Never']));
  });

  it('o computador do usuário nunca vaza para as recomendações: só nomes de programas e valores, sem caminhos', async () => {
    const { plan } = await planFor({ mutations: sys(processes([{ name: 'Photoshop', memoryMB: 5000 }])) }, 'work', 'basic');
    expect(JSON.stringify(plan.recommendations.filter((r) => r.ruleId.startsWith('work.')))).not.toMatch(/[A-Z]:\\\\/);
  });
});

describe('Trabalho x jogos: o perfil escolhido define a finalidade, o nível a intensidade', () => {
  it('o nível controla o alcance dentro do Trabalho (mais níveis mostram mais, nunca outra finalidade)', async () => {
    const counts: number[] = [];
    for (const level of ['basic', 'intermediate', 'advanced'] as const) {
      const { plan } = await planFor(SCENARIOS[1]!.variant, 'work', level);
      counts.push(plan.recommendations.length + plan.hiddenByLevel.length);
      expect(plan.hiddenByLevel.length === 0 || level !== 'advanced').toBe(true);
    }
    // o conjunto total (visíveis + ocultas por nível) é o mesmo em qualquer nível: o nível só muda o que aparece
    expect(new Set(counts).size).toBe(1);
  });

  it('em Jogos, trocar de jogo muda o plano; em Trabalho, o jogo guardado não muda nada', async () => {
    const a = (await planFor({}, 'work', 'advanced', 'valorant')).plan;
    const b = (await planFor({}, 'work', 'advanced', 'warzone')).plan;
    expect(b.recommendations.map((r) => r.id)).toEqual(a.recommendations.map((r) => r.id));
    expect(b.checked).toEqual(a.checked);
    const tpmOff = { mutations: hw((raw: Raw) => void (raw['board'].secureBoot = 0)) };
    const g1 = (await planFor(tpmOff, 'gaming-fps', 'advanced', 'warzone')).plan;
    const g2 = (await planFor(tpmOff, 'gaming-fps', 'advanced', 'arc-raiders')).plan;
    expect(g1.recommendations.map((r) => r.id)).not.toEqual(g2.recommendations.map((r) => r.id));
    void gpus;
    expect(GAME_IDS.length).toBe(7);
  });
});
