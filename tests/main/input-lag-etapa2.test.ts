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
import { powershellPath } from '../../src/main/scan/runner';
import { TUTORIALS } from '../../src/main/tutorials/catalog';
import type { RunRecord, StartExecutionInput } from '../../src/shared/optimization';
import type { RecommendationPlan } from '../../src/shared/recommendations';
import { ok } from '../../src/shared/result';
import { checkedIds, limitedIds, planFor, rec, sys } from './helpers/engine-fixtures';
import { FakeWindows } from './helpers/fake-windows';
import type { Raw } from './helpers/scan-fixtures';

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');
const read = (file: string) => readFileSync(path.join(scriptsDir, file), 'utf8');
const code = (file: string) =>
  read(file)
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');

const MOUSE = 'input.disable-mouse-acceleration';
const USB = 'input.disable-usb-selective-suspend';
const mouse = ACTION_CATALOG[MOUSE];
const usb = ACTION_CATALOG[USB];
const GUID = '6a93ec26-284d-4943-9fc4-c9616def55c6';
const USB_SUBGROUP = '2a737441-1930-4402-8d77-b2bebba308a3';
const USB_SETTING = '48e6b7a6-50f5-4782-a5d4-53bb8f07e226';

const mouseState = (level: number, t1 = 6, t2 = 10): Raw => ({ threshold1: t1, threshold2: t2, accelerationLevel: level });
const usbState = (value: number | null, guid: string | null = GUID): Raw => ({ schemeGuid: guid, schemeName: 'Equilibrado', usbSelectiveSuspendAC: value });

describe('os scripts do Input lag (política estática)', () => {
  it('a aceleração do mouse: o único Add-Type do script é a chamada fixa de SystemParametersInfo (o outro do projeto é o dos efeitos visuais, etapa 3), e nada vem da linha de comando', () => {
    const text = code('action-mouse-accel.ps1');
    expect([...text.matchAll(/Add-Type/g)]).toHaveLength(1);
    expect(text).toContain('[DllImport("user32.dll", SetLastError = true)]');
    expect(text).toContain('public static extern bool SystemParametersInfo(uint uiAction, uint uiParam, int[] pvParam, uint fWinIni);');
    expect([...text.matchAll(/DllImport/g)]).toHaveLength(1);
    expect(text).toMatch(/Add-Type -MemberDefinition \$signature -Name 'MagoMouse' -Namespace 'MagoNative'/);
    // as duas únicas ações que o script faz com a função: ler (0x0003) e gravar (0x0004), com SPIF_UPDATEINIFILE | SPIF_SENDCHANGE (0x0003)
    expect(text).toContain('$SPI_GETMOUSE = 0x0003');
    expect(text).toContain('$SPI_SETMOUSE = 0x0004');
    expect(text).toContain('$SPIF_UPDATEINIFILE_AND_SENDCHANGE = 0x0003');
    expect([...text.matchAll(/SystemParametersInfo\(\$\w+/g)].map((m) => m[0]).sort()).toEqual(['SystemParametersInfo($SPI_GETMOUSE', 'SystemParametersInfo($SPI_SETMOUSE']);
    // não mexe no registro, em programas externos nem em arquivos
    expect(text).not.toMatch(/\bHK(LM|CU|CR|U|CC)\b|Registry::|\b(Set|New|Remove)-ItemProperty\b|\.exe\b|Start-Process|Out-File|Set-Content|Add-Content/i);
    // as faixas dos parâmetros (limiares até 1000, nível de 0 a 2) são validadas pelo PowerShell antes de o corpo rodar
    expect(read('action-mouse-accel.ps1')).toMatch(/\[ValidateRange\(-1, 2\)\]\[int\]\$ExpectedLevel/);
    expect(read('action-mouse-accel.ps1')).toMatch(/\[ValidateRange\(-1, 1000\)\]\[int\]\$PreviousThreshold1/);
    expect(read('action-mouse-accel.ps1')).toMatch(/\[ValidateRange\(-1, 2\)\]\[int\]\$PreviousLevel/);
  });

  it('a suspensão seletiva de USB: só o powercfg, só com os dois identificadores da página da Microsoft, e só o valor da tomada (CA)', () => {
    const text = code('action-usb-suspend.ps1');
    expect([...text.matchAll(/[\w-]+\.exe\b/gi)].map((m) => m[0].toLowerCase()).every((e) => e === 'powercfg.exe')).toBe(true);
    expect(text).toContain(`$usbSubgroup = '${USB_SUBGROUP}'`);
    expect(text).toContain(`$usbSetting = '${USB_SETTING}'`);
    expect([...text.matchAll(/'\/(setacvalueindex|setdcvalueindex|setactive|getactivescheme|query)'/g)].map((m) => m[1]).sort()).toEqual(['getactivescheme', 'query', 'query', 'setactive', 'setacvalueindex']);
    expect(text).not.toMatch(/setdcvalueindex|Add-Type|\bHK(LM|CU)\b|Set-ItemProperty/i);
    expect(read('action-usb-suspend.ps1')).toContain('usb-selective-suspend-status-unhealthy');
    expect(read('action-usb-suspend.ps1')).toMatch(/\[ValidateRange\(0, 1\)\]\[int\]\$PreviousValue/);
  });
});

describe.skipIf(process.platform !== 'win32')('os scripts reais, neste computador (só leitura e simulação: nada é alterado)', () => {
  const run = (file: string, args: string[]) => {
    const out = execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(scriptsDir, file), ...args], { encoding: 'utf8', windowsHide: true });
    const parsed = parseScriptResult(JSON.parse(out));
    if (!parsed) throw new Error('formato inesperado: ' + out.slice(0, 200));
    return parsed;
  };

  it('mouse: check lê os três valores, e o catálogo os interpreta', () => {
    const r = run('action-mouse-accel.ps1', ['-Mode', 'check']);
    expect(r.ok).toBe(true);
    expect(r.commands).toEqual([]);
    const state = r.state as Raw;
    for (const k of ['threshold1', 'threshold2', 'accelerationLevel']) expect(typeof state[k], k).toBe('number');
    expect(mouse.interpret(state).items).toHaveLength(3);
  });

  it('mouse: a simulação recusa um nível diferente do lido e, quando bate, só mostra a chamada do catálogo (nada é gravado)', () => {
    const now = run('action-mouse-accel.ps1', ['-Mode', 'check']).state as Raw;
    const level = now['accelerationLevel'] as number;
    const wrong = (level + 1) % 3;
    expect(run('action-mouse-accel.ps1', ['-Mode', 'apply', '-ExpectedLevel', String(wrong), '-DryRun'])).toMatchObject({ ok: false, kind: 'state-changed', commands: [] });
    expect(run('action-mouse-accel.ps1', ['-Mode', 'apply', '-DryRun'])).toMatchObject({ ok: false, kind: 'missing-expect' });
    expect(run('action-mouse-accel.ps1', ['-Mode', 'revert', '-DryRun'])).toMatchObject({ ok: false, kind: 'missing-previous' });
    const dry = run('action-mouse-accel.ps1', ['-Mode', 'apply', '-ExpectedLevel', String(level), '-DryRun']);
    expect(dry.ok).toBe(true);
    expect(dry.dryRun).toBe(true);
    expect(dry.commands).toEqual(mouse.commands);
    expect(run('action-mouse-accel.ps1', ['-Mode', 'check']).state).toEqual(now);
  });

  it('mouse: valores fora da faixa são recusados pelo próprio PowerShell antes de qualquer coisa', () => {
    expect(() => run('action-mouse-accel.ps1', ['-Mode', 'apply', '-ExpectedLevel', '7', '-DryRun'])).toThrow();
    expect(() => run('action-mouse-accel.ps1', ['-Mode', 'revert', '-PreviousThreshold1', '5000', '-PreviousThreshold2', '1', '-PreviousLevel', '1', '-DryRun'])).toThrow();
  });

  it('USB: check lê o plano ativo e o valor da tomada, e a simulação traz exatamente os comandos do catálogo', () => {
    const r = run('action-usb-suspend.ps1', ['-Mode', 'check']);
    expect(r.ok).toBe(true);
    const state = r.state as Raw;
    expect(state['schemeGuid']).toMatch(/^[0-9a-f-]{36}$/);
    expect([0, 1, null]).toContain(state['usbSelectiveSuspendAC']);
    const dry = run('action-usb-suspend.ps1', ['-Mode', 'apply', '-SchemeGuid', state['schemeGuid'] as string, '-DryRun']);
    expect(dry.ok).toBe(true);
    expect(dry.commands.map((c) => c.replaceAll(state['schemeGuid'] as string, '{scheme}'))).toEqual(usb.commands);
    expect(run('action-usb-suspend.ps1', ['-Mode', 'check']).state).toEqual(state);
    // um plano que não é o ativo é recusado, e um valor fora de 0 e 1 também
    expect(run('action-usb-suspend.ps1', ['-Mode', 'apply', '-SchemeGuid', '00000000-0000-4000-8000-000000000000', '-DryRun'])).toMatchObject({ ok: false, kind: 'scheme-changed', commands: [] });
    expect(() => run('action-usb-suspend.ps1', ['-Mode', 'revert', '-SchemeGuid', state['schemeGuid'] as string, '-PreviousValue', '5', '-DryRun'])).toThrow();
  });
});

describe('ações do Input lag: o catálogo', () => {
  it('mouse: sem administrador, reversível, ponto de restauração opcional; USB: com administrador e ponto de restauração obrigatório', () => {
    expect(mouse).toMatchObject({ script: 'action-mouse-accel.ps1', requiresAdmin: false, irreversible: false });
    expect(mouse.restorePointRequired).toBeUndefined();
    expect(usb).toMatchObject({ script: 'action-usb-suspend.ps1', requiresAdmin: true, irreversible: false, restorePointRequired: true });
    expect(usb.commands).toEqual([`powercfg.exe /setacvalueindex {scheme} ${USB_SUBGROUP} ${USB_SETTING} 0`, 'powercfg.exe /setactive {scheme}']);
    expect(mouse.notMeasured.join(' ')).toMatch(/não mede latência de entrada/);
    expect(usb.notMeasured.join(' ')).toMatch(/não mede latência de entrada/);
  });

  it('mouse: só é aplicável com aceleração ligada (nível 1 ou 2); desligada ou ilegível nunca gera um pedido', () => {
    expect(mouse.interpret(mouseState(1))).toMatchObject({ applicable: true, reason: expect.stringMatching(/nível 1/) });
    expect(mouse.interpret(mouseState(2)).applicable).toBe(true);
    expect(mouse.interpret(mouseState(0))).toMatchObject({ applicable: false, reason: expect.stringMatching(/já está desligada/) });
    for (const bad of [{}, { accelerationLevel: 7, threshold1: 6, threshold2: 10 }, { accelerationLevel: 1 }, { accelerationLevel: 1, threshold1: -1, threshold2: 10 }, { accelerationLevel: 'x', threshold1: 6, threshold2: 10 }]) {
      const st = bad as Raw;
      expect(mouse.interpret(st).applicable, JSON.stringify(bad)).toBe(false);
      expect(mouse.applyArgs(st), JSON.stringify(bad)).toBeNull();
      expect(mouse.undoData(st), JSON.stringify(bad)).toBeNull();
    }
    expect(mouse.applyArgs(mouseState(2))).toEqual(['-Mode', 'apply', '-ExpectedLevel', '2']);
    expect(mouse.interpret(mouseState(1)).preview[0]).toMatch(/do nível 1 para 0, mantendo os limiares 6 e 10/);
  });

  it('mouse: o desfazer guarda os três valores, e um registro adulterado nunca vira argumento', () => {
    const undo = mouse.undoData(mouseState(2, 6, 10))!;
    expect(undo).toEqual({ threshold1: 6, threshold2: 10, previousLevel: 2, leftLevel: 0 });
    expect(mouse.revertArgs(undo)).toEqual(['-Mode', 'revert', '-PreviousThreshold1', '6', '-PreviousThreshold2', '10', '-PreviousLevel', '2']);
    for (const bad of [{ ...undo, previousLevel: 3 }, { ...undo, threshold1: -1 }, { ...undo, threshold2: 5000 }, { ...undo, threshold1: 'x; calc' }, { ...undo, previousLevel: null }, {}]) {
      expect(mouse.revertArgs(bad as never), JSON.stringify(bad)).toBeNull();
    }
  });

  it('mouse: a conferência é a nova leitura (nível 0 e os mesmos limiares) e o desfazer não sobrescreve escolha posterior', () => {
    const before = mouseState(1);
    expect(mouse.verifyApply(before, mouseState(0)).ok).toBe(true);
    expect(mouse.verifyApply(before, mouseState(1)).ok).toBe(false);
    expect(mouse.verifyApply(before, mouseState(0, 0, 0)).ok).toBe(false); // os limiares mudaram: não é o que o Mago pediu
    const undo = mouse.undoData(before)!;
    expect(mouse.verifyRevert(undo, mouseState(1)).ok).toBe(true);
    expect(mouse.verifyRevert(undo, mouseState(0)).ok).toBe(false);
    expect(mouse.stillAsLeft(undo, mouseState(0))).toBe(true);
    expect(mouse.stillAsLeft(undo, mouseState(2))).toBe(false); // a pessoa mexeu depois
    expect(mouse.summarize(before, mouseState(0), null)).toMatch(/nível 1 para 0.*não precisa reiniciar/);
  });

  it('USB: só é aplicável com a suspensão ATIVADA na tomada; o pedido leva o plano ativo e o desfazer devolve o valor anterior', () => {
    expect(usb.interpret(usbState(1))).toMatchObject({ applicable: true });
    expect(usb.interpret(usbState(0))).toMatchObject({ applicable: false, reason: expect.stringMatching(/já está desativada/) });
    for (const bad of [usbState(null), usbState(1, null), usbState(2), { schemeGuid: 'x; calc', usbSelectiveSuspendAC: 1 }]) {
      expect(usb.interpret(bad).applicable, JSON.stringify(bad)).toBe(false);
      expect(usb.applyArgs(bad), JSON.stringify(bad)).toBeNull();
      expect(usb.undoData(bad), JSON.stringify(bad)).toBeNull();
    }
    expect(usb.applyArgs(usbState(1))).toEqual(['-Mode', 'apply', '-SchemeGuid', GUID]);
    const undo = usb.undoData(usbState(1))!;
    expect(undo).toEqual({ schemeGuid: GUID, previousValue: 1, leftValue: 0 });
    expect(usb.revertArgs(undo)).toEqual(['-Mode', 'revert', '-SchemeGuid', GUID, '-PreviousValue', '1']);
    for (const bad of [{ ...undo, schemeGuid: 'x' }, { ...undo, previousValue: 0 }, {}]) expect(usb.revertArgs(bad as never), JSON.stringify(bad)).toBeNull();
    expect(usb.verifyApply(usbState(1), usbState(0)).ok).toBe(true);
    expect(usb.verifyApply(usbState(1), usbState(1)).ok).toBe(false);
    expect(usb.verifyApply(usbState(1), usbState(0, 'outro-plano')).ok).toBe(false);
    expect(usb.stillAsLeft(undo, usbState(0))).toBe(true);
    expect(usb.stillAsLeft(undo, usbState(1))).toBe(false);
    expect(usb.summarize(usbState(1), usbState(0), null)).toMatch(/na bateria nada mudou/);
  });
});

/* ───────── As regras ───────── */

const INPUT_ON = { mutations: sys((raw: Raw) => void ((raw['power']['mouseAccelerationLevel'] = 1), (raw['power']['usbSelectiveSuspendAC'] = 1))) };
const INPUT_RULES = ['input.mouse-acceleration', 'input.usb-selective-suspend', 'input.hags', 'input.fullscreen-optimizations'];

describe('regras do Input lag', () => {
  it('no computador de referência (mouse e USB já desligados) só as duas orientações aparecem, e só no Avançado', async () => {
    const adv = await planFor({}, 'gaming-fps', 'advanced');
    expect(rec(adv.plan, 'input.mouse-acceleration')).toBeUndefined();
    expect(rec(adv.plan, 'input.usb-selective-suspend')).toBeUndefined();
    expect(checkedIds(adv.plan)).toEqual(expect.arrayContaining(['input.mouse-acceleration', 'input.usb-selective-suspend']));
    expect(adv.plan.checked.find((c) => c.ruleId === 'input.mouse-acceleration')?.detail).toMatch(/já está desligada/);
    for (const id of ['input.hags', 'input.fullscreen-optimizations']) {
      expect(rec(adv.plan, id), id).toMatchObject({ category: 'manual', area: 'input', level: 'advanced', action: null });
    }
    const basic = await planFor({}, 'gaming-fps', 'basic');
    for (const id of INPUT_RULES) expect(rec(basic.plan, id), id).toBeUndefined();
    expect(basic.plan.hiddenByLevel.map((h) => h.id)).toEqual(expect.arrayContaining(['input.hags', 'input.fullscreen-optimizations']));
  });

  it('com mouse e USB ligados: as duas viram recomendação automática, com o texto honesto e as fontes oficiais', async () => {
    const { plan } = await planFor(INPUT_ON, 'gaming-fps', 'advanced');
    const m = rec(plan, 'input.mouse-acceleration')!;
    expect(m).toMatchObject({ category: 'automatic', level: 'intermediate', area: 'input', requiresAdmin: false, reversible: 'yes', restart: 'no', action: { id: MOUSE, executable: true } });
    expect(m.sources.map((s) => s.id)).toEqual(['msSystemParametersInfo', 'msMouseEvent', 'msRawInput']);
    expect(m.benefit).toMatch(/Não é uma otimização de FPS/);
    expect(m.benefit).toMatch(/não mede sensação nem latência de entrada/);
    expect(m.caveats.join(' ')).toMatch(/Observação do Mago, que não vem de uma página oficial lida/);
    expect(m.caveats.join(' ')).toMatch(/Aprimorar precisão do ponteiro/);
    const u = rec(plan, 'input.usb-selective-suspend')!;
    expect(u).toMatchObject({ category: 'automatic', level: 'advanced', area: 'input', requiresAdmin: true, reversible: 'yes', action: { id: USB, executable: true } });
    expect(u.sources.map((s) => s.id)).toEqual(['msUsbSelectiveSuspend', 'msPowercfg']);
    expect(u.why).toMatch(/não diz que o ajuste reduz a latência de entrada/);
    expect(u.caveats.join(' ')).toMatch(/Teams Rooms/);
    expect(u.compat.find((c) => c.description === 'Efeito em jogos')?.result).toBe('unknown');
    // no nível Intermediário só o mouse aparece; a USB espera o Avançado
    const mid = await planFor(INPUT_ON, 'gaming-fps', 'intermediate');
    expect(rec(mid.plan, 'input.mouse-acceleration')).toBeDefined();
    expect(rec(mid.plan, 'input.usb-selective-suspend')).toBeUndefined();
    expect(mid.plan.hiddenByLevel.map((h) => h.id)).toContain('input.usb-selective-suspend');
  });

  it('sem leitura, é limitação declarada, nunca um palpite', async () => {
    const blind = await planFor({ mutations: sys((raw: Raw) => void ((raw['power']['mouseAccelerationLevel'] = null), (raw['power']['usbSelectiveSuspendAC'] = null))) }, 'gaming-fps', 'advanced');
    expect(rec(blind.plan, 'input.mouse-acceleration')).toBeUndefined();
    expect(limitedIds(blind.plan)).toEqual(expect.arrayContaining(['input.mouse-acceleration', 'input.usb-selective-suspend']));
    // valores fora do que a Microsoft descreve (nível 7, índice 3) também são tratados como não lidos
    const odd = await planFor({ mutations: sys((raw: Raw) => void ((raw['power']['mouseAccelerationLevel'] = 7), (raw['power']['usbSelectiveSuspendAC'] = 3))) }, 'gaming-fps', 'advanced');
    expect(limitedIds(odd.plan)).toEqual(expect.arrayContaining(['input.mouse-acceleration', 'input.usb-selective-suspend']));
  });

  it('só nos perfis de jogos: Trabalho e Uso geral nunca recebem nenhuma regra do Input lag, em nenhum nível', async () => {
    for (const goal of ['work', 'general'] as const) {
      for (const level of ['basic', 'intermediate', 'advanced'] as const) {
        const { plan } = await planFor(INPUT_ON, goal, level);
        expect(plan.recommendations.filter((r) => INPUT_RULES.includes(r.ruleId)), `${goal}/${level}`).toEqual([]);
        expect(plan.recommendations.every((r) => r.action?.id !== MOUSE && r.action?.id !== USB), `${goal}/${level}`).toBe(true);
      }
    }
    for (const goal of ['gaming-fps', 'stutter', 'competitive'] as const) {
      const { plan } = await planFor(INPUT_ON, goal, 'advanced');
      expect(plan.recommendations.filter((r) => INPUT_RULES.includes(r.ruleId)).map((r) => r.ruleId).sort(), goal).toEqual([...INPUT_RULES].sort());
    }
  });

  it('o HAGS só aparece com placa de vídeo dedicada, adapta o título ao estado lido e diz o que a fonte não afirma', async () => {
    const off = await planFor({ mutations: sys((raw: Raw) => void (raw['power']['hwSchMode'] = 1)) }, 'gaming-fps', 'advanced');
    expect(rec(off.plan, 'input.hags')!.title).toBe('Testar o agendamento de GPU por hardware (HAGS) ligado');
    const on = await planFor({ mutations: sys((raw: Raw) => void (raw['power']['hwSchMode'] = 2)) }, 'gaming-fps', 'advanced');
    expect(rec(on.plan, 'input.hags')!.title).toBe('Testar o agendamento de GPU por hardware (HAGS) desligado');
    const unknownState = await planFor({}, 'gaming-fps', 'advanced');
    const h = rec(unknownState.plan, 'input.hags')!;
    expect(h.title).toBe('Conferir o agendamento de GPU por hardware (HAGS)');
    expect(h.evidence.map((e) => e.label)).toEqual(['Agendamento de GPU acelerado por hardware', 'Placa de vídeo', 'Versão do driver']);
    expect(h.evidence[0]!.value).toBe('indisponível');
    expect(h.manual).toMatchObject({ tutorialId: 'windows.hags', settingsPage: 'graphics' });
    expect(h.sources.map((s) => s.id)).toEqual(['msHagsBlog']);
    expect(h.caveats.join(' ')).toMatch(/texto da Microsoft é de 2020/);
    expect(h.benefit).toMatch(/pode não mudar nada/);
    expect(h.compat[0]!.result).toBe('unknown');
  });

  it('as otimizações de tela cheia são só orientação, com o que a Microsoft diz (quase todos têm desempenho igual) e sem gravar nada', async () => {
    const { plan } = await planFor({}, 'competitive', 'advanced');
    const f = rec(plan, 'input.fullscreen-optimizations')!;
    expect(f).toMatchObject({ category: 'manual', action: null });
    expect(f.manual).toMatchObject({ tutorialId: 'windows.fullscreen-optimizations' });
    expect(f.why).toMatch(/quase todos os usuários/);
    expect(f.caveats.join(' ')).toMatch(/não nasce de um dado lido/);
    expect(f.caveats.join(' ')).toMatch(/Mago não grava essa marca/);
    expect(f.sources.map((s) => s.id)).toEqual(['msFullscreenOptimizations']);
  });

  it('nenhuma regra do Input lag promete ganho nem cita um caminho de menu em "o que será alterado"', async () => {
    const { plan } = await planFor(INPUT_ON, 'gaming-fps', 'advanced');
    const all = plan.recommendations.filter((r) => INPUT_RULES.includes(r.ruleId));
    expect(all).toHaveLength(4);
    for (const r of all) {
      expect(`${r.why} ${r.benefit}`, r.ruleId).not.toMatch(/garant(e|ido) (um )?ganho|melhora (o )?FPS|\d+ ?% (a )?mais/i);
      expect(r.benefit, r.ruleId).toMatch(/não afirma nenhum ganho|pode não mudar nada|não é uma otimização de FPS|Incerto|só ajuda se/i);
      expect(r.what, r.ruleId).not.toMatch(/ > /);
      expect(r.revert.length, r.ruleId).toBeGreaterThan(20);
      expect(r.sources.length, r.ruleId).toBeGreaterThan(0);
    }
  });

  it('as quatro regras estão registradas, cada tutorial citado existe e cada um dos dois novos é usado por uma regra', () => {
    expect(RULES.filter((r) => r.id.startsWith('input.')).map((r) => r.id).sort()).toEqual([...INPUT_RULES].sort());
    const ids = new Set(TUTORIALS.map((t) => t.id));
    expect(ids.has('windows.hags') && ids.has('windows.fullscreen-optimizations')).toBe(true);
    for (const t of TUTORIALS.filter((x) => ['windows.hags', 'windows.fullscreen-optimizations'].includes(x.id))) {
      expect(t.variants.length, t.id).toBeGreaterThan(0);
      for (const v of t.variants) for (const st of v.steps) expect(st.source, `${t.id}: passo sem fonte`).toMatch(/^ms(Hags|Fullscreen)/);
    }
  });
});

/* ───────── A execução inteira, no Windows simulado ───────── */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (recommendationId: string) => ({ recommendationId, confirmIrreversible: false, confirmCaution: false });
const request = (ids: string[], over: Partial<StartExecutionInput> = {}): StartExecutionInput => ({ items: ids.map(item), restorePoint: true, dryRun: false, ...over });

function setup(forPlan: RecommendationPlan) {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('user-a', 'a@exemplo.com', 'Ana', 'h', 'r', 1);
  const fake = new FakeWindows();
  fake.power.guid = GUID;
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

describe('executar as ações do Input lag (Windows simulado)', () => {
  let plan: RecommendationPlan;
  const idOf = (ruleId: string) => rec(plan, ruleId)!.id;
  beforeAll(async () => {
    ({ plan } = await planFor(INPUT_ON, 'gaming-fps', 'advanced'));
  });

  it('a prévia lê cada ação (mouse sem administrador, USB com) e mostra o ponto de restauração obrigatório só na USB', async () => {
    const s = setup(plan);
    const preview = await s.service.preview('user-a');
    expect(preview.ok).toBe(true);
    const items = preview.ok ? preview.data.items.filter((i) => i.recommendation.ruleId.startsWith('input.')) : [];
    expect(items.map((i) => i.recommendation.ruleId).sort()).toEqual(['input.mouse-acceleration', 'input.usb-selective-suspend']);
    const byRule = Object.fromEntries(items.map((i) => [i.recommendation.ruleId, i]));
    expect(byRule['input.mouse-acceleration']!.action).toMatchObject({ requiresAdmin: false, restorePointRequired: false });
    expect(byRule['input.usb-selective-suspend']!.action).toMatchObject({ requiresAdmin: true, restorePointRequired: true });
    for (const i of items) expect(i.check?.applicable, i.recommendation.ruleId).toBe(true);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('mouse: aplica sem administrador, confere pela nova leitura, guarda os três valores e o Desfazer os devolve', async () => {
    const s = setup(plan);
    const result = await s.run(request([idOf('input.mouse-acceleration')], { restorePoint: false }));
    const change = result.changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.requiresAdmin).toBe(false);
    expect(change.undo).toEqual({ threshold1: 6, threshold2: 10, previousLevel: 1, leftLevel: 0 });
    expect(s.fake.mouse).toEqual({ threshold1: 6, threshold2: 10, level: 0 });
    expect(s.fake.changeCalls('action-mouse-accel.ps1')[0]).toMatchObject({ elevate: false, args: ['-Mode', 'apply', '-ExpectedLevel', '1'] });
    // o ponto de restauração é opcional para o mouse: sem pedi-lo, nenhum é criado
    expect(result.restorePoint.status).not.toBe('created');
    expect(s.fake.restorePoints).toHaveLength(0);

    await s.service.revert('user-a', result.id, change.id);
    expect(s.fake.mouse).toEqual({ threshold1: 6, threshold2: 10, level: 1 });
    expect(s.service.get('user-a', result.id)!.changes[0]!.status).toBe('reverted');
  });

  it('USB: exige o ponto de restauração (recusa sem ele), pede administrador, aplica só o valor da tomada e o Desfazer devolve', async () => {
    const s = setup(plan);
    const refused = await s.service.start('user-a', request([idOf('input.usb-selective-suspend')], { restorePoint: false }));
    expect(refused).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: expect.stringMatching(/exige que o ponto de restauração do Windows seja criado antes/) } });
    expect(s.fake.changeCalls()).toHaveLength(0);

    const result = await s.run(request([idOf('input.usb-selective-suspend')]));
    expect(result.restorePoint.status).toBe('created');
    const change = result.changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.requiresAdmin).toBe(true);
    expect(change.undo).toEqual({ schemeGuid: GUID, previousValue: 1, leftValue: 0 });
    expect(s.fake.usb.value).toBe(0);
    expect(s.fake.changeCalls('action-usb-suspend.ps1')[0]).toMatchObject({ elevate: true, args: ['-Mode', 'apply', '-SchemeGuid', GUID] });

    await s.service.revert('user-a', result.id, change.id);
    expect(s.fake.usb.value).toBe(1);
  });

  it('sem ponto de restauração (Proteção do Sistema desligada), o Mago PARA antes de alterar a USB e explica', async () => {
    const s = setup(plan);
    s.fake.quirks.add('restore-no-op');
    const result = await s.run(request([idOf('input.usb-selective-suspend')]));
    expect(result.restorePoint.status).toBe('not-created');
    expect(result.changes.every((c) => c.status === 'cancelled')).toBe(true);
    expect(s.fake.changeCalls('action-usb-suspend.ps1')).toHaveLength(0);
    expect(s.fake.usb.value).toBe(1);
  });

  it('se o valor mudou entre a leitura e a aplicação, o script recusa e o Mago NÃO "desfaz" por cima da escolha da pessoa', async () => {
    const m = setup(plan);
    m.fake.hook = (call) => {
      if (call.kind === 'change' && call.script === 'action-mouse-accel.ps1') m.fake.mouse.level = 2;
    };
    const a = (await m.run(request([idOf('input.mouse-acceleration')], { restorePoint: false }))).changes[0]!;
    expect(a.status).toBe('failed');
    expect(a.summary).toMatch(/Nada foi alterado/);
    expect(a.canRevert).toBe(false);
    expect(m.fake.mouse.level).toBe(2);
    expect(m.fake.changeCalls('action-mouse-accel.ps1').map((c) => c.args[1])).toEqual(['apply']);

    const u = setup(plan);
    u.fake.hook = (call) => {
      if (call.kind === 'change' && call.script === 'action-usb-suspend.ps1') u.fake.power.guid = '11111111-2222-4333-8444-555555555555';
    };
    const b = (await u.run(request([idOf('input.usb-selective-suspend')]))).changes[0]!;
    expect(b.status).toBe('failed');
    expect(b.canRevert).toBe(false);
    expect(u.fake.usb.value).toBe(1);
    expect(u.fake.changeCalls('action-usb-suspend.ps1').map((c) => c.args[1])).toEqual(['apply']);
  });

  it('efeito nulo é desfeito sozinho, e falha do script não conta como aplicado', async () => {
    const noEffect = setup(plan);
    noEffect.fake.quirks.add('mouse-no-effect');
    const a = (await noEffect.run(request([idOf('input.mouse-acceleration')], { restorePoint: false }))).changes[0]!;
    expect(a.status).toBe('failed');
    expect(a.summary).toMatch(/não informa o nível de aceleração do mouse em 0/);
    expect(noEffect.fake.mouse.level).toBe(1);

    const broken = setup(plan);
    broken.fake.quirks.add('usb-script-fails');
    const b = (await broken.run(request([idOf('input.usb-selective-suspend')]))).changes[0]!;
    expect(b.status).toBe('failed');
    expect(broken.fake.usb.value).toBe(1);
  });

  it('já desligado: nada é alterado e a alteração aparece como "não era mais necessária"', async () => {
    const s = setup(plan);
    s.fake.mouse.level = 0;
    s.fake.usb.value = 0;
    const result = await s.run(request([idOf('input.mouse-acceleration'), idOf('input.usb-selective-suspend')]));
    expect(result.changes.map((c) => c.status)).toEqual(['skipped', 'skipped']);
    expect(s.fake.changeCalls('action-mouse-accel.ps1')).toHaveLength(0);
    expect(s.fake.changeCalls('action-usb-suspend.ps1')).toHaveLength(0);
  });

  it('desfazer não sobrescreve uma escolha posterior (a pessoa religou a aceleração em outro nível por conta própria)', async () => {
    const s = setup(plan);
    const applied = await s.run(request([idOf('input.mouse-acceleration')], { restorePoint: false }));
    s.fake.mouse.level = 2;
    s.fake.calls = [];
    await s.service.revert('user-a', applied.id, applied.changes[0]!.id);
    const stored = s.service.get('user-a', applied.id)!.changes[0]!;
    expect(stored.status).toBe('applied');
    expect(stored.log.at(-1)?.message).toMatch(/não sobrescreve uma escolha/);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('a simulação não altera nada, não exige ponto de restauração e lista os comandos exatos', async () => {
    const s = setup(plan);
    const sim = await s.run(request([idOf('input.mouse-acceleration'), idOf('input.usb-selective-suspend')], { dryRun: true, restorePoint: false }));
    expect(sim.changes.map((c) => c.status)).toEqual(['simulated', 'simulated']);
    expect(s.fake.changeCalls()).toHaveLength(0);
    expect(s.fake.mouse.level).toBe(1);
    expect(s.fake.usb.value).toBe(1);
  });

  it('o perfil Trabalho não executa estas ações: o pedido é recusado porque a alteração não faz parte do plano', async () => {
    const work = await planFor(INPUT_ON, 'work', 'advanced');
    const s = setup(work.plan);
    const refused = await s.service.start('user-a', request([`${MOUSE}`]));
    expect(refused).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(s.fake.changeCalls()).toHaveLength(0);
  });
});
