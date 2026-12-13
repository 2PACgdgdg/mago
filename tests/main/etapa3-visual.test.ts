import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';
import { HistoryRepo } from '../../src/main/actions/history-repo';
import { parseScriptResult } from '../../src/main/actions/script-result';
import { ExecutionService } from '../../src/main/actions/service';
import { openDatabase } from '../../src/main/db/database';
import { RULES } from '../../src/main/engine/rules';
import { flag } from '../../src/main/scan/raw';
import { powershellPath } from '../../src/main/scan/runner';
import { TUTORIALS } from '../../src/main/tutorials/catalog';
import type { RunRecord, StartExecutionInput } from '../../src/shared/optimization';
import type { Goal, Level, RecommendationPlan } from '../../src/shared/recommendations';
import { ok } from '../../src/shared/result';
import { VISUAL_EFFECT_IDS, VISUAL_LIST_PATTERN } from '../../src/shared/visual-effects';
import { checkedIds, limitedIds, planFor, rec, sys } from './helpers/engine-fixtures';
import { FakeWindows } from './helpers/fake-windows';
import type { Raw } from './helpers/scan-fixtures';

/*
 * Etapa 3 da ampliação: efeitos visuais (ação com desfazer), Game DVR (só orientação) e apps em segundo plano (só orientação).
 * Nada aqui altera o computador: os scripts reais rodam só em "check" e em simulação (-DryRun).
 */

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');
const read = (file: string) => readFileSync(path.join(scriptsDir, file), 'utf8');
const code = (file: string) =>
  read(file)
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');

const VISUAL = 'visual.reduce-effects';
const visual = ACTION_CATALOG[VISUAL];
const ALL_ON = 'minimizeRestore,menu,tooltip,comboBox,listBox,selectionFade';
const effectsState = (on: Partial<Record<string, boolean | null>>): Raw => ({ effects: VISUAL_EFFECT_IDS.map((id) => ({ id, enabled: on[id] ?? false })) });
const allOn = () => effectsState(Object.fromEntries(VISUAL_EFFECT_IDS.map((id) => [id, true])));

/** Efeitos ligados como a análise os recebe: a animação de minimizar vem do registro (texto "1"), as outras do .NET (booleanos). */
const EFFECTS_ON = { mutations: sys((raw: Raw) => void (raw['power']['effects'] = { minimizeRestore: '1', menu: true, tooltip: true, comboBox: true, listBox: true, selectionFade: true })) };
const ONLY_MINIMIZE_ON = { mutations: sys((raw: Raw) => void (raw['power']['effects'] = { minimizeRestore: '1', menu: false, tooltip: false, comboBox: false, listBox: false, selectionFade: false })) };

describe('etapa 3: o script dos efeitos visuais (política estática)', () => {
  it('as duas declarações fixas de SystemParametersInfo são o único código nativo, num único Add-Type', () => {
    const text = code('action-visual-effects.ps1');
    expect([...text.matchAll(/Add-Type/g)]).toHaveLength(1);
    expect([...text.matchAll(/DllImport/g)]).toHaveLength(2);
    expect(text).toContain('public static extern bool SystemParametersInfo(uint uiAction, uint uiParam, int[] pvParam, uint fWinIni);');
    expect(text).toContain('[DllImport("user32.dll", EntryPoint = "SystemParametersInfo", SetLastError = true)]');
    expect(text).toContain('public static extern bool SystemParametersInfoValue(uint uiAction, uint uiParam, IntPtr pvParam, uint fWinIni);');
    expect(text).toMatch(/Add-Type -MemberDefinition \$signature -Name 'MagoEffects' -Namespace 'MagoNative'/);
    expect(text).toContain('$SPIF_UPDATEINIFILE_AND_SENDCHANGE = 0x0003');
  });

  it('só os pares de leitura e gravação documentados de cada efeito, e nada de registro, programas externos ou arquivos', () => {
    const text = code('action-visual-effects.ps1');
    const pairs = [...text.matchAll(/get = (0x[0-9A-F]{4}); set = (0x[0-9A-F]{4})/g)].map((m) => `${m[1]}/${m[2]}`);
    // SPI_GETANIMATION/SET, MENUANIMATION, TOOLTIPANIMATION, COMBOBOXANIMATION, LISTBOXSMOOTHSCROLLING, SELECTIONFADE
    expect(pairs).toEqual(['0x0048/0x0049', '0x1002/0x1003', '0x1016/0x1017', '0x1004/0x1005', '0x1006/0x1007', '0x1014/0x1015']);
    expect(text).not.toMatch(/\bHK(LM|CU|CR|U|CC)\b|Registry::|\b(Set|New|Remove)-ItemProperty\b|\.exe\b|Start-Process|Out-File|Set-Content|Add-Content/i);
  });

  it('a lista de efeitos é validada pelo PowerShell com o mesmo padrão do app', () => {
    const raw = read('action-visual-effects.ps1');
    const patterns = [...raw.matchAll(/\[ValidatePattern\('([^']+)'\)\]\[string\]\$(Disable|Restore)/g)];
    expect(patterns.map((m) => m[2])).toEqual(['Disable', 'Restore']);
    for (const m of patterns) expect(m[1]).toBe(VISUAL_LIST_PATTERN.source);
  });

  it('a análise lê a animação de minimizar do registro (MinAnimate) e não pela propriedade do .NET que respondia errado', () => {
    const text = code('collect-system.ps1');
    expect(text).toContain("minimizeRestore = Get-RegValue 'HKCU:\\Control Panel\\Desktop\\WindowMetrics' 'MinAnimate'");
    expect(text).not.toMatch(/IsMinimizeRestoreAnimationEnabled/);
    for (const prop of ['IsMenuAnimationEnabled', 'IsToolTipAnimationEnabled', 'IsComboBoxAnimationEnabled', 'IsListBoxSmoothScrollingEnabled', 'IsSelectionFadeEnabled']) expect(text).toContain(prop);
  });
});

describe.skipIf(process.platform !== 'win32')('etapa 3: os scripts reais, neste computador (só leitura e simulação: nada é alterado)', () => {
  const ps = (args: string[]) => execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...args], { encoding: 'utf8', windowsHide: true });
  const run = (args: string[]) => {
    const out = ps(['-File', path.join(scriptsDir, 'action-visual-effects.ps1'), ...args]);
    const parsed = parseScriptResult(JSON.parse(out));
    if (!parsed) throw new Error('formato inesperado: ' + out.slice(0, 200));
    return parsed;
  };
  const enabledOf = (state: Raw) => Object.fromEntries((state['effects'] as Array<{ id: string; enabled: boolean | null }>).map((e) => [e.id, e.enabled]));

  it('check lê os seis efeitos, sem nenhum comando, e o catálogo os interpreta', () => {
    const r = run(['-Mode', 'check']);
    expect(r.ok).toBe(true);
    expect(r.commands).toEqual([]);
    const state = r.state as Raw;
    expect((state['effects'] as Array<{ id: string }>).map((e) => e.id)).toEqual([...VISUAL_EFFECT_IDS]);
    for (const [id, v] of Object.entries(enabledOf(state))) expect(typeof v, id).toBe('boolean');
    expect(visual.interpret(state).items).toHaveLength(6);
  });

  it('a leitura da análise (MinAnimate, no registro) bate com a leitura viva da ação (SPI_GETANIMATION)', () => {
    const live = enabledOf(run(['-Mode', 'check']).state as Raw)['minimizeRestore'];
    const stored = ps(['-Command', "(Get-ItemProperty -LiteralPath 'HKCU:\\Control Panel\\Desktop\\WindowMetrics' -Name MinAnimate -ErrorAction SilentlyContinue).MinAnimate"]).trim();
    expect(flag(stored)).toBe(live);
  });

  it('a simulação só registra as chamadas dos efeitos pedidos e recusa efeito que não está ligado (nada é gravado)', () => {
    const before = run(['-Mode', 'check']).state as Raw;
    const on = Object.entries(enabledOf(before)).filter(([, v]) => v === true).map(([id]) => id);
    const off = Object.entries(enabledOf(before)).filter(([, v]) => v === false).map(([id]) => id);
    if (on.length > 0) {
      const dry = run(['-Mode', 'apply', '-Disable', on.join(','), '-DryRun']);
      expect(dry).toMatchObject({ ok: true, dryRun: true });
      expect(dry.commands).toEqual(visual.commands.filter((_c, i) => on.includes(VISUAL_EFFECT_IDS[i]!)));
    }
    if (off.length > 0) expect(run(['-Mode', 'apply', '-Disable', off[0]!, '-DryRun'])).toMatchObject({ ok: false, kind: 'state-changed', commands: [] });
    // religar (simulado) registra a chamada com TRUE
    const back = run(['-Mode', 'revert', '-Restore', 'menu', '-DryRun']);
    expect(back.ok).toBe(true);
    expect(back.commands).toEqual(['SystemParametersInfo(SPI_SETMENUANIMATION, 0, TRUE, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)']);
    expect(run(['-Mode', 'apply', '-DryRun'])).toMatchObject({ ok: false, kind: 'missing-list' });
    expect(run(['-Mode', 'check']).state).toEqual(before);
  });

  it('uma lista fora do padrão (efeito desconhecido ou texto extra) é recusada pelo próprio PowerShell', () => {
    expect(() => run(['-Mode', 'apply', '-Disable', 'menu;calc', '-DryRun'])).toThrow();
    expect(() => run(['-Mode', 'apply', '-Disable', 'cursorShadow', '-DryRun'])).toThrow();
  });
});

describe('etapa 3: a ação dos efeitos visuais no catálogo', () => {
  it('sem administrador, reversível e com ponto de restauração opcional; recusas do script não disparam desfazer', () => {
    expect(visual).toMatchObject({ script: 'action-visual-effects.ps1', requiresAdmin: false, irreversible: false });
    expect(visual.restorePointRequired).toBeUndefined();
    expect(visual.refusalKinds).toEqual(['state-changed', 'missing-list', 'native-unavailable']);
    expect(visual.commands).toHaveLength(6);
    expect(visual.commands[0]).toBe('SystemParametersInfo(SPI_SETANIMATION, 8, { 8, 0 }, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)');
  });

  it('só é aplicável com algum efeito ligado; ilegível nunca vira pedido', () => {
    expect(visual.interpret(allOn())).toMatchObject({ applicable: true, reason: '6 dos seis efeitos estão ligados.' });
    expect(visual.interpret(effectsState({ menu: true })).preview).toEqual(['Desligaria: Animação dos menus (SystemParametersInfo(SPI_SETMENUANIMATION, 0, FALSE, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE))']);
    expect(visual.interpret(effectsState({})).applicable).toBe(false);
    expect(visual.interpret({}).applicable).toBe(false);
    expect(visual.applyArgs(effectsState({}))).toBeNull();
    expect(visual.applyArgs(effectsState({ menu: true, tooltip: null }))).toEqual(['-Mode', 'apply', '-Disable', 'menu']);
  });

  it('o desfazer guarda só o que estava ligado, e um registro adulterado nunca vira argumento', () => {
    const undo = visual.undoData(effectsState({ minimizeRestore: true, listBox: true }))!;
    expect(undo).toEqual({ restore: 'minimizeRestore,listBox' });
    expect(visual.revertArgs(undo)).toEqual(['-Mode', 'revert', '-Restore', 'minimizeRestore,listBox']);
    for (const bad of ['menu;calc', 'menu,menu', 'cursorShadow', '', 42, null]) expect(visual.revertArgs({ restore: bad }), String(bad)).toBeNull();
    expect(visual.undoData(effectsState({}))).toBeNull();
  });

  it('a conferência é a nova leitura, e o desfazer só age se o Mago ainda é o último a ter mexido', () => {
    const before = effectsState({ menu: true, tooltip: true });
    expect(visual.verifyApply(before, effectsState({})).ok).toBe(true);
    expect(visual.verifyApply(before, effectsState({ tooltip: true })).ok).toBe(false);
    const undo = visual.undoData(before)!;
    expect(visual.stillAsLeft(undo, effectsState({}))).toBe(true);
    expect(visual.stillAsLeft(undo, effectsState({ menu: true }))).toBe(false);
    expect(visual.verifyRevert(undo, effectsState({ menu: true, tooltip: true })).ok).toBe(true);
    expect(visual.verifyRevert(undo, effectsState({ menu: true })).ok).toBe(false);
  });
});

describe('etapa 3: as regras', () => {
  it('efeitos ligados: recomendação automática do Intermediário, com o número certo (a animação de minimizar lida do registro conta)', async () => {
    const { plan, scan } = await planFor(EFFECTS_ON, 'general', 'intermediate');
    const v = rec(plan, 'visual.effects')!;
    expect(v).toMatchObject({ category: 'automatic', level: 'intermediate', area: 'sistema', requiresAdmin: false, reversible: 'yes', restart: 'no', action: { id: VISUAL, executable: true } });
    expect(v.title).toBe('Desligar efeitos visuais do Windows (6 de 6 ligados)');
    expect(v.sources.map((s) => s.id)).toEqual(['msSystemParametersInfo', 'msAnimationInfo', 'msSystemInformation', 'msPerfTips']);
    expect(v.benefit).toMatch(/a Microsoft não o quantifica/);
    expect(v.caveats.join(' ')).toMatch(/MinAnimate/);
    // a origem de cada dado aparece na tela: minimizar vem do registro, os outros do .NET
    expect(scan.power.effects.minimizeRestore.source).toMatch(/MinAnimate/);
    for (const id of VISUAL_EFFECT_IDS.filter((x) => x !== 'minimizeRestore')) expect(scan.power.effects[id].source, id).toMatch(/SystemInformation/);
  });

  it('só a animação de minimizar ligada já basta para a regra aparecer (o defeito da leitura pelo .NET escondia este caso)', async () => {
    const { plan } = await planFor(ONLY_MINIMIZE_ON, 'general', 'intermediate');
    expect(rec(plan, 'visual.effects')?.title).toBe('Desligar efeitos visuais do Windows (1 de 6 ligados)');
  });

  it('tudo desligado é verificado sem ação; sem leitura é limitação, nunca palpite', async () => {
    const off = await planFor({}, 'general', 'intermediate');
    expect(rec(off.plan, 'visual.effects')).toBeUndefined();
    expect(off.plan.checked.find((c) => c.ruleId === 'visual.effects')?.detail).toMatch(/seis efeitos visuais .* já estão desligados/);
    const blind = await planFor({ mutations: sys((raw: Raw) => void (raw['power']['effects'] = null)) }, 'general', 'intermediate');
    expect(limitedIds(blind.plan)).toContain('visual.effects');
  });

  it('efeitos visuais: jogos e Uso geral a partir do Intermediário; nunca no Trabalho, em nenhum nível', async () => {
    for (const goal of ['general', 'gaming-fps', 'stutter', 'competitive'] as Goal[]) {
      expect(rec((await planFor(EFFECTS_ON, goal, 'intermediate')).plan, 'visual.effects'), goal).toBeDefined();
      const basic = (await planFor(EFFECTS_ON, goal, 'basic')).plan;
      expect(rec(basic, 'visual.effects'), `${goal}/basic`).toBeUndefined();
      expect(basic.hiddenByLevel.map((h) => h.id), `${goal}/basic`).toContain('visual.effects');
    }
    for (const level of ['basic', 'intermediate', 'advanced'] as Level[]) {
      const { plan } = await planFor(EFFECTS_ON, 'work', level);
      expect(plan.recommendations.some((r) => r.ruleId === 'visual.effects' || r.action?.id === VISUAL), `work/${level}`).toBe(false);
    }
  });

  it('Game DVR: só orientação, com a página das Configurações e o tutorial; desligado é verificado; sem valor é limitação', async () => {
    const on = await planFor({ mutations: sys((raw: Raw) => void (raw['power']['gameDvr'] = 1)) }, 'gaming-fps', 'intermediate');
    const g = rec(on.plan, 'gaming.game-dvr')!;
    expect(g).toMatchObject({ category: 'manual', level: 'intermediate', action: null });
    expect(g.manual).toMatchObject({ tutorialId: 'windows.game-dvr', settingsPage: 'game-dvr' });
    expect(g.sources.map((s) => s.id)).toEqual(['msLaunchSettings', 'msAllowGameDVR']);
    expect(g.caveats.join(' ')).toMatch(/não está documentado/);
    const off = await planFor({}, 'gaming-fps', 'intermediate');
    expect(checkedIds(off.plan)).toContain('gaming.game-dvr');
    const blind = await planFor({ mutations: sys((raw: Raw) => void delete raw['power']['gameDvr']) }, 'gaming-fps', 'intermediate');
    expect(limitedIds(blind.plan)).toContain('gaming.game-dvr');
    // fora dos perfis de jogos não aparece
    for (const goal of ['general', 'work'] as Goal[]) expect(rec((await planFor({ mutations: sys((raw: Raw) => void (raw['power']['gameDvr'] = 1)) }, goal, 'advanced')).plan, 'gaming.game-dvr'), goal).toBeUndefined();
  });

  it('apps em segundo plano: só orientação nos jogos e no Uso geral (o Trabalho tem a regra própria)', async () => {
    const general = await planFor({}, 'general', 'intermediate');
    const a = rec(general.plan, 'apps.background')!;
    expect(a).toMatchObject({ category: 'manual', level: 'intermediate', area: 'memoria', action: null });
    expect(a.manual?.tutorialId).toBe('windows.heavy-processes');
    const work = await planFor({}, 'work', 'advanced');
    expect(rec(work.plan, 'apps.background')).toBeUndefined();
    expect(rec(work.plan, 'work.heavy-processes')).toBeDefined();
  });

  it('as três regras estão registradas, e os dois tutoriais novos existem com passos citando fontes', () => {
    const ids = RULES.map((r) => r.id);
    for (const id of ['visual.effects', 'gaming.game-dvr', 'apps.background']) expect(ids, id).toContain(id);
    for (const id of ['windows.visual-effects', 'windows.game-dvr']) {
      const t = TUTORIALS.find((x) => x.id === id);
      expect(t, id).toBeDefined();
      expect(t!.variants.length, id).toBeGreaterThan(0);
      for (const v of t!.variants) for (const st of v.steps) expect(st.source, `${id}: passo sem fonte`).toMatch(/^ms/);
    }
  });
});

/* ───────── A execução inteira, no Windows simulado ───────── */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (recommendationId: string) => ({ recommendationId, confirmIrreversible: false, confirmCaution: false });
const request = (ids: string[], over: Partial<StartExecutionInput> = {}): StartExecutionInput => ({ items: ids.map(item), restorePoint: false, dryRun: false, ...over });

function setup(forPlan: RecommendationPlan) {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('user-a', 'a@exemplo.com', 'Ana', 'h', 'r', 1);
  const fake = new FakeWindows();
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

describe('etapa 3: executar os efeitos visuais (Windows simulado)', () => {
  let plan: RecommendationPlan;
  let id: string;
  beforeAll(async () => {
    ({ plan } = await planFor(EFFECTS_ON, 'general', 'intermediate'));
    id = rec(plan, 'visual.effects')!.id;
  });

  it('a prévia lê o valor vivo, sem administrador e sem exigir ponto de restauração, e não altera nada', async () => {
    const s = setup(plan);
    const preview = await s.service.preview('user-a');
    expect(preview.ok).toBe(true);
    const entry = preview.ok ? preview.data.items.find((i) => i.recommendation.ruleId === 'visual.effects') : undefined;
    expect(entry?.action).toMatchObject({ requiresAdmin: false, restorePointRequired: false });
    expect(entry?.check?.applicable).toBe(true);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('aplica sem administrador, confere pela nova leitura, guarda o que estava ligado e o Desfazer religa', async () => {
    const s = setup(plan);
    const result = await s.run(request([id]));
    const change = result.changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.requiresAdmin).toBe(false);
    expect(change.undo).toEqual({ restore: ALL_ON });
    expect(Object.values(s.fake.effects).every((v) => v === false)).toBe(true);
    expect(s.fake.changeCalls('action-visual-effects.ps1')[0]).toMatchObject({ elevate: false, args: ['-Mode', 'apply', '-Disable', ALL_ON] });

    await s.service.revert('user-a', result.id, change.id);
    expect(Object.values(s.fake.effects).every((v) => v === true)).toBe(true);
    expect(s.service.get('user-a', result.id)!.changes[0]!.status).toBe('reverted');
  });

  it('só desliga o que está ligado na hora: um efeito já desligado não entra no pedido nem no desfazer', async () => {
    const s = setup(plan);
    s.fake.effects.menu = false;
    const change = (await s.run(request([id]))).changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.undo).toEqual({ restore: 'minimizeRestore,tooltip,comboBox,listBox,selectionFade' });
  });

  it('se um efeito mudou entre a leitura e a aplicação, o script recusa e o Mago NÃO "desfaz" por cima da escolha da pessoa', async () => {
    const s = setup(plan);
    s.fake.hook = (call) => {
      if (call.kind === 'change' && call.script === 'action-visual-effects.ps1') s.fake.effects.tooltip = false;
    };
    const change = (await s.run(request([id]))).changes[0]!;
    expect(change.status).toBe('failed');
    expect(change.summary).toMatch(/Nada foi alterado/);
    expect(change.canRevert).toBe(false);
    expect(s.fake.effects.tooltip).toBe(false);
    expect(s.fake.effects.menu).toBe(true);
    expect(s.fake.changeCalls('action-visual-effects.ps1').map((c) => c.args[1])).toEqual(['apply']);
  });

  it('efeito nulo não conta como aplicado, e falha do script também não', async () => {
    const noEffect = setup(plan);
    noEffect.fake.quirks.add('visual-no-effect');
    expect((await noEffect.run(request([id]))).changes[0]!.status).toBe('failed');
    expect(Object.values(noEffect.fake.effects).every((v) => v === true)).toBe(true);

    const broken = setup(plan);
    broken.fake.quirks.add('visual-script-fails');
    expect((await broken.run(request([id]))).changes[0]!.status).toBe('failed');
    expect(Object.values(broken.fake.effects).every((v) => v === true)).toBe(true);
  });

  it('tudo já desligado: nada é alterado e a alteração aparece como "não era mais necessária"', async () => {
    const s = setup(plan);
    for (const e of VISUAL_EFFECT_IDS) s.fake.effects[e] = false;
    expect((await s.run(request([id]))).changes.map((c) => c.status)).toEqual(['skipped']);
    expect(s.fake.changeCalls('action-visual-effects.ps1')).toHaveLength(0);
  });

  it('desfazer não sobrescreve uma escolha posterior (a pessoa religou um efeito por conta própria)', async () => {
    const s = setup(plan);
    const applied = await s.run(request([id]));
    s.fake.effects.menu = true;
    s.fake.calls = [];
    await s.service.revert('user-a', applied.id, applied.changes[0]!.id);
    const stored = s.service.get('user-a', applied.id)!.changes[0]!;
    expect(stored.status).toBe('applied');
    expect(stored.log.at(-1)?.message).toMatch(/não sobrescreve uma escolha/);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('a simulação não altera nada e lista só as chamadas dos efeitos ligados', async () => {
    const s = setup(plan);
    s.fake.effects.listBox = false;
    const sim = (await s.run(request([id], { dryRun: true }))).changes[0]!;
    expect(sim.status).toBe('simulated');
    expect(s.fake.changeCalls()).toHaveLength(0);
    expect(s.fake.effects.menu).toBe(true);
  });

  it('o perfil Trabalho não executa esta ação: o pedido é recusado porque a alteração não faz parte do plano', async () => {
    const work = await planFor(EFFECTS_ON, 'work', 'advanced');
    const s = setup(work.plan);
    expect(await s.service.start('user-a', request([id]))).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(s.fake.changeCalls()).toHaveLength(0);
  });
});
