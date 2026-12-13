import { beforeAll, describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';
import { HistoryRepo } from '../../src/main/actions/history-repo';
import { ExecutionService } from '../../src/main/actions/service';
import { openDatabase } from '../../src/main/db/database';
import type { RunRecord, StartExecutionInput } from '../../src/shared/optimization';
import type { RecommendationPlan } from '../../src/shared/recommendations';
import { ok } from '../../src/shared/result';
import { both, checkedIds, limitedIds, planFor, rec } from './helpers/engine-fixtures';
import { BALANCED, FakeWindows, HIGH, SAVER, SCHEME } from './helpers/fake-windows';
import type { Raw } from './helpers/scan-fixtures';

const highPlan = ACTION_CATALOG['power.set-high-performance-plan'];
const gameMode = ACTION_CATALOG['gaming.enable-game-mode'];
const recycle = ACTION_CATALOG['storage.empty-recycle-bin'];

const HIGH_STATE = { activeGuid: BALANCED, activeName: 'Equilibrado', saverGuid: SAVER, balancedGuid: BALANCED, highGuid: HIGH, highExists: true };

describe('ação: plano de energia Alto desempenho', () => {
  it('só é aplicável com o plano Equilibrado ativo e o Alto desempenho existindo; outros planos nunca são trocados', () => {
    expect(highPlan.interpret(HIGH_STATE).applicable).toBe(true);
    expect(highPlan.interpret({ ...HIGH_STATE, activeGuid: HIGH, activeName: 'Alto desempenho' })).toMatchObject({ applicable: false, reason: expect.stringMatching(/já está ativo/) });
    expect(highPlan.interpret({ ...HIGH_STATE, activeGuid: SAVER })).toMatchObject({ applicable: false, reason: expect.stringMatching(/não troca outros planos/) });
    expect(highPlan.interpret({ ...HIGH_STATE, activeGuid: SCHEME })).toMatchObject({ applicable: false, reason: expect.stringMatching(/não troca outros planos/) });
    expect(highPlan.interpret({ ...HIGH_STATE, highExists: false })).toMatchObject({ applicable: false, reason: expect.stringMatching(/não existe neste Windows/) });
    expect(highPlan.interpret({ ...HIGH_STATE, highGuid: null }).applicable).toBe(false);
    expect(highPlan.interpret({}).applicable).toBe(false);
  });

  it('só monta o pedido de aplicar a partir de um estado seguro, e guarda o plano anterior para desfazer', () => {
    expect(highPlan.applyArgs(HIGH_STATE)).toEqual(['-Mode', 'apply', '-ExpectedGuid', BALANCED]);
    expect(highPlan.undoData(HIGH_STATE)).toEqual({ previousGuid: BALANCED, leftGuid: HIGH });
    expect(highPlan.revertArgs({ previousGuid: BALANCED, leftGuid: HIGH })).toEqual(['-Mode', 'revert', '-PreviousGuid', BALANCED]);
    for (const odd of [{ ...HIGH_STATE, highExists: false }, { ...HIGH_STATE, activeGuid: SAVER }, { ...HIGH_STATE, activeGuid: 'x; calc' }, { ...HIGH_STATE, activeGuid: HIGH }]) {
      expect(highPlan.applyArgs(odd), JSON.stringify(odd)).toBeNull();
    }
    expect(highPlan.revertArgs({ previousGuid: 'x; calc' })).toBeNull();
    expect(highPlan.revertArgs({})).toBeNull();
  });

  it('a conferência é a nova leitura do Windows, e desfazer não sobrescreve uma escolha posterior', () => {
    expect(highPlan.verifyApply(HIGH_STATE, { ...HIGH_STATE, activeGuid: HIGH }).ok).toBe(true);
    expect(highPlan.verifyApply(HIGH_STATE, HIGH_STATE).ok).toBe(false);
    expect(highPlan.verifyRevert({ previousGuid: BALANCED }, HIGH_STATE).ok).toBe(true);
    expect(highPlan.verifyRevert({ previousGuid: BALANCED }, { ...HIGH_STATE, activeGuid: HIGH }).ok).toBe(false);
    expect(highPlan.stillAsLeft({ previousGuid: BALANCED, leftGuid: HIGH }, { ...HIGH_STATE, activeGuid: HIGH })).toBe(true);
    expect(highPlan.stillAsLeft({ previousGuid: BALANCED, leftGuid: HIGH }, { ...HIGH_STATE, activeGuid: SCHEME })).toBe(false);
  });

  it('é reversível, pede administrador e o comando é o documentado (alias SCHEME_MIN)', () => {
    expect(highPlan).toMatchObject({ requiresAdmin: true, irreversible: false, commands: ['powercfg.exe /setactive SCHEME_MIN'] });
    expect(highPlan.summarize(HIGH_STATE, { ...HIGH_STATE, activeGuid: HIGH }, null)).toMatch(/passou de "Equilibrado" para o Alto desempenho/);
  });
});

describe('ação: Modo de Jogo', () => {
  it('só é aplicável com o valor registrado e desligado (0); sem valor, ligado ou estranho nunca gera um pedido', () => {
    expect(gameMode.interpret({ exists: true, autoGameModeEnabled: 0 }).applicable).toBe(true);
    expect(gameMode.interpret({ exists: true, autoGameModeEnabled: 1 })).toMatchObject({ applicable: false, reason: expect.stringMatching(/já está ativado/) });
    expect(gameMode.interpret({ exists: false, autoGameModeEnabled: null })).toMatchObject({ applicable: false, reason: expect.stringMatching(/padrão do Windows/) });
    for (const odd of [2, -1, 'x', undefined]) {
      const state = { exists: true, autoGameModeEnabled: odd };
      expect(gameMode.interpret(state).applicable, String(odd)).toBe(false);
      expect(gameMode.applyArgs(state), String(odd)).toBeNull();
      expect(gameMode.undoData(state), String(odd)).toBeNull();
    }
    expect(gameMode.applyArgs({ exists: true, autoGameModeEnabled: 0 })).toEqual(['-Mode', 'apply', '-ExpectedValue', '0']);
    expect(gameMode.applyArgs({ exists: false, autoGameModeEnabled: null })).toBeNull();
  });

  it('guarda o valor anterior, confere pela nova leitura e só desfaz o que o Mago deixou', () => {
    expect(gameMode.undoData({ exists: true, autoGameModeEnabled: 0 })).toEqual({ previousValue: 0, leftValue: 1 });
    expect(gameMode.revertArgs({ previousValue: 0, leftValue: 1 })).toEqual(['-Mode', 'revert', '-PreviousValue', '0']);
    expect(gameMode.revertArgs({ previousValue: 1 })).toBeNull();
    expect(gameMode.verifyApply({}, { autoGameModeEnabled: 1 }).ok).toBe(true);
    expect(gameMode.verifyApply({}, { autoGameModeEnabled: 0 }).ok).toBe(false);
    expect(gameMode.verifyRevert({ previousValue: 0 }, { autoGameModeEnabled: 0 }).ok).toBe(true);
    expect(gameMode.verifyRevert({ previousValue: 0 }, { autoGameModeEnabled: 1 }).ok).toBe(false);
    expect(gameMode.stillAsLeft({ previousValue: 0, leftValue: 1 }, { autoGameModeEnabled: 1 })).toBe(true);
    expect(gameMode.stillAsLeft({ previousValue: 0, leftValue: 1 }, { autoGameModeEnabled: 0 })).toBe(false);
  });

  it('não pede administrador, é reversível e não promete ganho', () => {
    expect(gameMode).toMatchObject({ requiresAdmin: false, irreversible: false });
    expect(gameMode.summarize({}, {}, null)).toMatch(/O Mago não mede o efeito nos jogos/);
    expect(gameMode.notMeasured.join(' ')).toMatch(/FPS/);
  });
});

describe('ação: esvaziar a Lixeira', () => {
  it('só é aplicável com itens na Lixeira; vazia ou ilegível nunca gera um pedido', () => {
    expect(recycle.interpret({ available: true, items: 12, bytes: 3 * 1024 ** 2 })).toMatchObject({ applicable: true, reason: expect.stringMatching(/12 itens/) });
    expect(recycle.interpret({ available: true, items: 1, bytes: 0 }).reason).toMatch(/1 item na Lixeira/);
    expect(recycle.interpret({ available: true, items: 0, bytes: 0 })).toMatchObject({ applicable: false, reason: expect.stringMatching(/vazia/) });
    expect(recycle.interpret({ available: false, items: 0, bytes: 0 }).applicable).toBe(false);
    expect(recycle.interpret({}).applicable).toBe(false);
    expect(recycle.applyArgs({ available: true, items: 12 })).toEqual(['-Mode', 'apply', '-ExpectedItems', '12']);
    for (const odd of [{ available: true, items: 0 }, { available: false, items: 5 }, { available: true, items: -3 }, { available: true, items: 'x' }]) {
      expect(recycle.applyArgs(odd), JSON.stringify(odd)).toBeNull();
    }
  });

  it('é irreversível, não tem como desfazer e a conferência exige que a quantidade tenha diminuído', () => {
    expect(recycle).toMatchObject({ requiresAdmin: false, irreversible: true, commands: ['Clear-RecycleBin -Force'] });
    expect(recycle.undoData({ available: true, items: 12 })).toBeNull();
    expect(recycle.revertArgs({})).toBeNull();
    expect(recycle.verifyApply({ items: 12 }, { available: true, items: 0 }).ok).toBe(true);
    expect(recycle.verifyApply({ items: 12 }, { available: true, items: 12 }).ok).toBe(false);
    expect(recycle.verifyApply({ items: 12 }, { available: false, items: 0 }).ok).toBe(false);
    expect(recycle.verifyRevert({}, {}).ok).toBe(false);
    expect(recycle.summarize({ items: 12 }, { items: 0 }, null)).toBe('Apagou 12 itens da Lixeira.');
    expect(recycle.summarize({ items: 12 }, { items: 2 }, null)).toMatch(/Apagou 10 itens da Lixeira; 2 ficaram/);
  });

  it('o tamanho que o Windows informa é apresentado como aproximado', () => {
    const items = recycle.interpret({ available: true, items: 3, bytes: 5 * 1024 ** 2 }).items;
    expect(items.map((i) => i.label)).toEqual(['Itens na Lixeira', 'Tamanho informado pelo Windows (aproximado)']);
    expect(recycle.notMeasured.join(' ')).toMatch(/aproximada/);
  });
});

/* ───────── As regras novas ───────── */

const GAMING_VARIANT = {
  mutations: both(
    (raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }),
    (raw: Raw) => {
      raw['power']['planGuid'] = BALANCED;
      raw['power']['planName'] = 'Equilibrado';
      raw['power']['gameMode'] = 0;
      raw['temp']['recycleBin'] = { available: true, items: 12, bytes: 3 * 1024 ** 2 };
    }
  )
};

describe('regras novas (plano Alto desempenho, Modo de Jogo e Lixeira)', () => {
  let gaming: RecommendationPlan;
  beforeAll(async () => {
    ({ plan: gaming } = await planFor(GAMING_VARIANT, 'gaming-fps', 'intermediate'));
  });

  it('num desktop com plano Equilibrado, Modo de Jogo desligado e itens na Lixeira, as três viram ações automáticas executáveis', () => {
    for (const [ruleId, actionId] of [
      ['power.high-performance', 'power.set-high-performance-plan'],
      ['win.gamemode', 'gaming.enable-game-mode'],
      ['storage.recycle-bin', 'storage.empty-recycle-bin']
    ] as const) {
      const r = rec(gaming, ruleId);
      expect(r?.category, ruleId).toBe('automatic');
      expect(r?.action, ruleId).toEqual({ id: actionId, executable: true });
    }
  });

  it('o que a recomendação declara coincide com o catálogo (privilégio, reversibilidade) e cita fontes oficiais', () => {
    const high = rec(gaming, 'power.high-performance')!;
    expect(high).toMatchObject({ requiresAdmin: true, reversible: 'yes', restart: 'no', level: 'intermediate' });
    expect(high.sources.map((s) => s.id)).toEqual(['msPowerPlans', 'msPowercfg', 'msPerfTips']);
    expect(high.risks).toMatch(/mais calor e ruído/);
    expect(high.benefit).toMatch(/não a mediu|não foi medido/);

    const mode = rec(gaming, 'win.gamemode')!;
    expect(mode).toMatchObject({ requiresAdmin: false, reversible: 'yes', level: 'intermediate' });
    expect(mode.sources.map((s) => s.id)).toEqual(['msGameMode', 'msSettingsRefWin11']);
    expect(mode.what).toMatch(/AutoGameModeEnabled = 1 em HKCU\\Software\\Microsoft\\GameBar/);
    expect(mode.what).toMatch(/Configurações > Jogos > Modo de Jogo/);
    expect(mode.manual).toMatchObject({ tutorialId: 'windows.game-mode', settingsPage: 'game-mode' });

    const bin = rec(gaming, 'storage.recycle-bin')!;
    expect(bin).toMatchObject({ requiresAdmin: false, reversible: 'no', level: 'basic', priority: 'low' });
    expect(bin.title).toBe('Esvaziar a Lixeira (12 itens)');
    expect(bin.risks).toMatch(/confirmação específica/);
    expect(bin.sources.map((s) => s.id)).toEqual(['msClearRecycleBin', 'msShellSpecialFolders', 'msStorageSense']);
  });

  it('plano Alto desempenho: notebook, Economia de energia, plano personalizado e perfis fora dos jogos não recebem a recomendação', async () => {
    const laptop = await planFor({ mutations: both((raw: Raw) => void (raw['platform'] = { chassisTypes: [10], batteryCount: 1 }), (raw: Raw) => void ((raw['power']['planGuid'] = BALANCED), (raw['power']['planName'] = 'Equilibrado'))) }, 'gaming-fps', 'intermediate');
    expect(rec(laptop.plan, 'power.high-performance')).toBeUndefined();
    const saver = await planFor({ mutations: both((raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }), (raw: Raw) => void ((raw['power']['planGuid'] = SAVER), (raw['power']['planName'] = 'Economia de energia'))) }, 'gaming-fps', 'intermediate');
    expect(rec(saver.plan, 'power.high-performance')).toBeUndefined();
    expect(rec(saver.plan, 'power.saver-plan')?.category).toBe('automatic'); // essa é a recomendação da Economia de energia
    const custom = await planFor({}, 'gaming-fps', 'intermediate'); // o computador de referência usa um plano personalizado
    expect(rec(custom.plan, 'power.high-performance')).toBeUndefined();
    const general = await planFor(GAMING_VARIANT, 'general', 'intermediate');
    expect(rec(general.plan, 'power.high-performance')).toBeUndefined();
    const work = await planFor(GAMING_VARIANT, 'work', 'intermediate');
    expect(rec(work.plan, 'power.high-performance')).toBeUndefined();
    expect(rec(work.plan, 'win.gamemode')).toBeUndefined();
    const basic = await planFor(GAMING_VARIANT, 'gaming-fps', 'basic');
    expect(rec(basic.plan, 'power.high-performance')).toBeUndefined();
    expect(basic.plan.hiddenByLevel.map((h) => h.id)).toEqual(expect.arrayContaining(['power.high-performance', 'win.gamemode']));
  });

  it('plano Alto desempenho já ativo é "verificado"; plano ilegível é limitação declarada', async () => {
    const already = await planFor({ mutations: both((raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }), (raw: Raw) => void ((raw['power']['planGuid'] = HIGH), (raw['power']['planName'] = 'Alto desempenho'))) }, 'gaming-fps', 'intermediate');
    expect(rec(already.plan, 'power.high-performance')).toBeUndefined();
    expect(checkedIds(already.plan)).toContain('power.high-performance');
  });

  it('Lixeira vazia é "verificada"; sem leitura da Lixeira vira limitação, nunca um palpite', async () => {
    const empty = await planFor({}, 'general', 'basic');
    expect(rec(empty.plan, 'storage.recycle-bin')).toBeUndefined();
    expect(checkedIds(empty.plan)).toContain('storage.recycle-bin');
    const blind = await planFor({ mutations: both(() => undefined, (raw: Raw) => void (raw['temp']['recycleBin'] = { available: false, items: 0, bytes: 0 })) }, 'general', 'basic');
    expect(rec(blind.plan, 'storage.recycle-bin')).toBeUndefined();
    expect(limitedIds(blind.plan)).toContain('storage.recycle-bin');
  });

  it('o Modo de Jogo ligado ou sem escolha registrada não gera recomendação (vale o padrão do Windows)', async () => {
    for (const gameModeValue of [1, null]) {
      const r = await planFor({ mutations: both(() => undefined, (raw: Raw) => void (raw['power']['gameMode'] = gameModeValue)) }, 'gaming-fps', 'intermediate');
      expect(rec(r.plan, 'win.gamemode'), String(gameModeValue)).toBeUndefined();
      expect(checkedIds(r.plan)).toContain('win.gamemode');
    }
  });
});

/* ───────── A execução inteira, no Windows simulado ───────── */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (recommendationId: string, confirmIrreversible = false, confirmCaution = false) => ({ recommendationId, confirmIrreversible, confirmCaution });
const request = (items: ReturnType<typeof item>[], over: Partial<StartExecutionInput> = {}): StartExecutionInput => ({ items, restorePoint: false, dryRun: false, ...over });

function setup(forPlan: RecommendationPlan) {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('user-a', 'a@exemplo.com', 'Ana', 'h', 'r', 1);
  const fake = new FakeWindows();
  fake.plan.active = BALANCED; // o ponto de partida destas ações: desktop com o plano Equilibrado
  let tick = 0;
  let ids = 0;
  const service = new ExecutionService({
    steps: fake,
    repo: new HistoryRepo(db),
    plan: () => ok(forPlan),
    scriptsDir: 'C:\\inexistente',
    isScanBusy: () => false,
    emit: () => undefined,
    now: () => fake.clock + ++tick,
    newId: () => uuid(++ids)
  });
  const run = async (input: StartExecutionInput): Promise<RunRecord> => {
    const result = await service.start('user-a', input);
    if (!result.ok) throw new Error(result.error.message);
    return result.data;
  };
  return { fake, service, run };
}

describe('executar as ações novas (Windows simulado)', () => {
  let gaming: RecommendationPlan;
  beforeAll(async () => {
    ({ plan: gaming } = await planFor(GAMING_VARIANT, 'gaming-fps', 'intermediate'));
  });

  it('plano Alto desempenho: lê, aplica com administrador, confere, guarda o plano anterior e desfaz', async () => {
    const s = setup(gaming);
    const result = await s.run(request([item('power.high-performance')]));
    const change = result.changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.undo).toEqual({ previousGuid: BALANCED, leftGuid: HIGH });
    expect(change.before?.[0]?.value).toBe('Equilibrado');
    expect(change.after?.[0]?.value).toBe('Alto desempenho');
    expect(s.fake.plan.active).toBe(HIGH);
    expect(s.fake.changeCalls('action-power-high-performance.ps1')[0]).toMatchObject({ elevate: true, args: ['-Mode', 'apply', '-ExpectedGuid', BALANCED] });

    const reverted = await s.service.revert('user-a', result.id, change.id);
    expect(reverted.ok).toBe(true);
    expect(s.fake.plan.active).toBe(BALANCED);
    expect(s.service.get('user-a', result.id)!.changes[0]!.status).toBe('reverted');
  });

  it('plano Alto desempenho: se o plano mudou ou o Alto desempenho não existe mais, nada é alterado; efeito nulo não conta como aplicado', async () => {
    const changed = setup(gaming);
    changed.fake.plan.active = SCHEME;
    expect((await changed.run(request([item('power.high-performance')]))).changes[0]?.status).toBe('skipped');
    expect(changed.fake.changeCalls()).toHaveLength(0);

    const hidden = setup(gaming);
    hidden.fake.highExists = false;
    const skipped = (await hidden.run(request([item('power.high-performance')]))).changes[0]!;
    expect(skipped.status).toBe('skipped');
    expect(skipped.summary).toMatch(/não existe neste Windows/);

    const noEffect = setup(gaming);
    noEffect.fake.quirks.add('high-no-effect');
    const failed = (await noEffect.run(request([item('power.high-performance')]))).changes[0]!;
    expect(failed.status).toBe('failed');
    expect(failed.summary).toMatch(/não informa o plano Alto desempenho como ativo/);
  });

  it('plano Alto desempenho: desfazer não sobrescreve uma escolha posterior', async () => {
    const s = setup(gaming);
    const applied = await s.run(request([item('power.high-performance')]));
    s.fake.plan.active = SCHEME;
    s.fake.calls = [];
    await s.service.revert('user-a', applied.id, applied.changes[0]!.id);
    const stored = s.service.get('user-a', applied.id)!.changes[0]!;
    expect(stored.status).toBe('applied');
    expect(stored.log.at(-1)?.message).toMatch(/não sobrescreve uma escolha/);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('Modo de Jogo: aplica SEM pedir administrador, confere o valor, guarda o anterior e desfaz', async () => {
    const s = setup(gaming);
    const result = await s.run(request([item('win.gamemode')]));
    const change = result.changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.requiresAdmin).toBe(false);
    expect(change.undo).toEqual({ previousValue: 0, leftValue: 1 });
    expect(change.before?.[0]?.value).toMatch(/Desativado/);
    expect(change.after?.[0]?.value).toMatch(/Ativado/);
    expect(s.fake.gameMode).toBe(1);
    const calls = s.fake.changeCalls('action-game-mode.ps1');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ elevate: false, args: ['-Mode', 'apply', '-ExpectedValue', '0'] });

    await s.service.revert('user-a', result.id, change.id);
    expect(s.fake.gameMode).toBe(0);
    expect(s.service.get('user-a', result.id)!.changes[0]!.status).toBe('reverted');
  });

  it('Modo de Jogo: já ligado ou sem valor registrado, nada é alterado; efeito nulo não conta como aplicado', async () => {
    for (const value of [1, null]) {
      const s = setup(gaming);
      s.fake.gameMode = value;
      const change = (await s.run(request([item('win.gamemode')]))).changes[0]!;
      expect(change.status, String(value)).toBe('skipped');
      expect(s.fake.changeCalls()).toHaveLength(0);
    }
    const s = setup(gaming);
    s.fake.quirks.add('gamemode-no-effect');
    const failed = (await s.run(request([item('win.gamemode')]))).changes[0]!;
    expect(failed.status).toBe('failed');
    expect(failed.summary).toMatch(/não informa o Modo de Jogo como ativado/);
    expect(s.fake.gameMode).toBe(0);
  });

  it('Modo de Jogo: se a pessoa já desligou de novo por conta própria, desfazer não grava nada (já estava no valor anterior)', async () => {
    const s = setup(gaming);
    const applied = await s.run(request([item('win.gamemode')]));
    s.fake.gameMode = 0; // a pessoa mexeu depois
    s.fake.calls = [];
    await s.service.revert('user-a', applied.id, applied.changes[0]!.id);
    const stored = s.service.get('user-a', applied.id)!.changes[0]!;
    expect(stored.status).toBe('reverted');
    expect(stored.log.at(-1)?.message).toMatch(/[Jj]á estava no valor anterior/);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('Lixeira: exige a confirmação específica, apaga, confere pela nova leitura e não pode ser desfeita', async () => {
    const s = setup(gaming);
    const refused = await s.service.start('user-a', request([item('storage.recycle-bin')]));
    expect(refused).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(s.fake.bin.items).toBe(12);

    const result = await s.run(request([item('storage.recycle-bin', true)]));
    const change = result.changes[0]!;
    expect(change).toMatchObject({ status: 'applied', canRevert: false, irreversible: true, requiresAdmin: false });
    expect(change.summary).toBe('Apagou 12 itens da Lixeira.');
    expect(s.fake.bin.items).toBe(0);
    expect(s.fake.changeCalls('action-empty-recycle-bin.ps1')[0]).toMatchObject({ elevate: false, args: ['-Mode', 'apply', '-ExpectedItems', '12'] });
    expect(result.restorePoint.status).toBe('not-requested');
    const undo = await s.service.revert('user-a', result.id, change.id);
    expect(undo).toMatchObject({ ok: false });
  });

  it('Lixeira: se o conteúdo mudou desde a leitura, nada é apagado; vazia é pulada; efeito nulo não conta; simulação não apaga', async () => {
    const changed = setup(gaming);
    changed.fake.hook = (call) => {
      if (call.kind === 'change') changed.fake.bin.items = 13; // alguém jogou mais um arquivo na Lixeira entre a leitura e o apagar
    };
    const failed = (await changed.run(request([item('storage.recycle-bin', true)]))).changes[0]!;
    expect(failed.status).toBe('failed');
    expect(failed.summary).toMatch(/conteudo da Lixeira mudou|conteúdo da Lixeira mudou/);
    expect(changed.fake.bin.items).toBe(13);

    const empty = setup(gaming);
    empty.fake.bin.items = 0;
    expect((await empty.run(request([item('storage.recycle-bin', true)]))).changes[0]?.status).toBe('skipped');
    expect(empty.fake.changeCalls()).toHaveLength(0);

    const none = setup(gaming);
    none.fake.quirks.add('bin-no-effect');
    const noEffect = (await none.run(request([item('storage.recycle-bin', true)]))).changes[0]!;
    expect(noEffect.status).toBe('failed');
    expect(noEffect.summary).toMatch(/não diminuiu/);

    const dry = setup(gaming);
    const simulated = (await dry.run(request([item('storage.recycle-bin')], { dryRun: true }))).changes[0]!;
    expect(simulated.status).toBe('simulated');
    expect(simulated.log.map((l) => l.message)).toContain('Executaria: Clear-RecycleBin -Force');
    expect(dry.fake.bin.items).toBe(12);
    expect(dry.fake.changeCalls()).toHaveLength(0);
  });

  it('as três juntas, num único ▶: cada uma é aplicada e conferida em separado, e o ponto de restauração vale para as reversíveis', async () => {
    const s = setup(gaming);
    const result = await s.run(request([item('power.high-performance'), item('win.gamemode'), item('storage.recycle-bin', true)], { restorePoint: true }));
    expect(result.status).toBe('completed');
    expect(result.restorePoint.status).toBe('created');
    expect(result.changes.map((c) => c.status)).toEqual(['applied', 'applied', 'applied']);
    expect(s.fake.plan.active).toBe(HIGH);
    expect(s.fake.gameMode).toBe(1);
    expect(s.fake.bin.items).toBe(0);
    const order = s.fake.changeCalls().map((c) => c.script);
    expect(order).toEqual(['action-restore-point.ps1', 'action-power-high-performance.ps1', 'action-game-mode.ps1', 'action-empty-recycle-bin.ps1']);
  });
});
