import { existsSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ACTION_CATALOG, getAction, isExecutableAction } from '../../src/main/actions/catalog';
import { formatBytes } from '../../src/main/actions/format';
import { failureText, parseScriptResult } from '../../src/main/actions/script-result';
import { servicesOf } from '../../src/shared/managed-services';
import { ACTION_IDS } from '../../src/shared/optimization';
import type { RecommendationPlan } from '../../src/shared/recommendations';
import { both, planFor } from './helpers/engine-fixtures';
import { BALANCED, HIGH, SAVER } from './helpers/fake-windows';
import type { Raw } from './helpers/scan-fixtures';

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');
const trim = ACTION_CATALOG['storage.enable-trim'];
const power = ACTION_CATALOG['power.set-max-processor-state'];
const temp = ACTION_CATALOG['storage.clean-user-temp'];
const planSwitch = ACTION_CATALOG['power.set-balanced-plan'];
const GUID = '6a93ec26-284d-4943-9fc4-c9616def55c6';

describe('catálogo fixo de ações', () => {
  it('tem exatamente as ações declaradas no contrato compartilhado', () => {
    expect(Object.keys(ACTION_CATALOG).sort()).toEqual([...ACTION_IDS].sort());
    for (const [id, spec] of Object.entries(ACTION_CATALOG)) {
      expect(spec.id).toBe(id);
      expect(existsSync(path.join(scriptsDir, spec.script)), spec.script).toBe(true);
      expect(__SCRIPT_HASHES__[spec.script], spec.script).toMatch(/^[0-9a-f]{64}$/);
      expect(spec.commands.length, id).toBeGreaterThan(0);
      expect(spec.measured.length, id).toBeGreaterThan(0);
    }
  });

  it('só conhece os próprios IDs (nada de nomes herdados do protótipo de objetos)', () => {
    for (const bad of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'storage.other', '', '../x']) {
      expect(getAction(bad), bad).toBeNull();
      expect(isExecutableAction(bad), bad).toBe(false);
    }
    expect(getAction('storage.enable-trim')).toBe(trim);
  });

  it('só as ações do catálogo são "executáveis" no motor', () => {
    for (const id of ACTION_IDS) expect(isExecutableAction(id)).toBe(true);
  });
});

describe('consistência entre o que a recomendação promete e o que a ação faz', () => {
  let plan: RecommendationPlan;
  let planSaver: RecommendationPlan;
  let planGaming: RecommendationPlan;
  let planServices: RecommendationPlan;
  let planInput: RecommendationPlan;
  let planVisual: RecommendationPlan;
  beforeAll(async () => {
    // efeitos visuais ligados (a animação de minimizar vem do registro, como texto "1"), perfil Uso geral, nível Intermediário (etapa 3)
    ({ plan: planVisual } = await planFor(
      {
        mutations: both(
          (raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }),
          (raw: Raw) => void (raw['power']['effects'] = { minimizeRestore: '1', menu: true, tooltip: true, comboBox: false, listBox: true, selectionFade: true })
        )
      },
      'general',
      'intermediate'
    ));
    // aceleração do mouse e suspensão seletiva de USB ligadas, perfil de jogos, nível Avançado (as duas ações do Input lag)
    ({ plan: planInput } = await planFor(
      { mutations: both((raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }), (raw: Raw) => void ((raw['power']['mouseAccelerationLevel'] = 1), (raw['power']['usbSelectiveSuspendAC'] = 1))) },
      'gaming-fps',
      'advanced'
    ));
    // serviços ativos (DiagTrack e Fax automáticos, Xbox rodando), no nível Avançado e no perfil Uso geral
    ({ plan: planServices } = await planFor(
      {
        mutations: both(
          (raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }),
          (raw: Raw) => {
            raw['services']['managed'] = [
              { name: 'DiagTrack', startType: 'Auto', state: 'Running' },
              { name: 'Fax', startType: 'Auto', state: 'Stopped' },
              { name: 'XblAuthManager', startType: 'Manual', state: 'Running' },
              { name: 'XboxGipSvc', startType: 'Auto', state: 'Running' }
            ];
          }
        )
      },
      'general',
      'advanced'
    ));
    // desktop com plano Equilibrado, Modo de Jogo desligado e itens na Lixeira: as três ações da Fase 11
    ({ plan: planGaming } = await planFor(
      {
        mutations: both(
          (raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }),
          (raw: Raw) => {
            raw['power']['planGuid'] = BALANCED;
            raw['power']['planName'] = 'Equilibrado';
            raw['power']['gameMode'] = 0;
            raw['temp']['recycleBin'] = { available: true, items: 12, bytes: 3 * 1024 ** 2 };
          }
        )
      },
      'gaming-fps',
      'intermediate'
    ));
    ({ plan: planSaver } = await planFor(
      {
        mutations: both(
          (raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }),
          (raw: Raw) => void ((raw['power']['planGuid'] = SAVER), (raw['power']['planName'] = 'Economia de energia'))
        )
      },
      'general',
      'intermediate'
    ));
    ({ plan } = await planFor(
      {
        mutations: both(
          (raw: Raw) => void (raw['storage']['trimDisabled'] = 1),
          (raw: Raw) => {
            raw['power']['cpuMaxPctAC'] = 70;
            raw['temp'] = { user: { exists: true, bytes: 5 * 1024 ** 3, oldBytes: 4 * 1024 ** 3, files: 1, truncated: false }, windows: { exists: false, bytes: 0, oldBytes: 0, files: 0, truncated: false } };
          }
        )
      },
      'general',
      'intermediate'
    ));
  });

  it('cada ação do catálogo é produzida por alguma regra, e cada recomendação automática tem uma ação', () => {
    const automatic = [...plan.recommendations, ...planSaver.recommendations, ...planGaming.recommendations, ...planServices.recommendations, ...planInput.recommendations, ...planVisual.recommendations].filter(
      (r) => r.category === 'automatic'
    );
    expect(new Set(automatic.map((r) => r.action?.id))).toEqual(new Set(ACTION_IDS));
    for (const r of automatic) expect(getAction(r.action!.id), r.id).not.toBeNull();
  });

  it('privilégio e reversibilidade declarados na recomendação coincidem com o catálogo', () => {
    for (const r of [...plan.recommendations, ...planSaver.recommendations, ...planGaming.recommendations, ...planServices.recommendations, ...planInput.recommendations, ...planVisual.recommendations].filter(
      (x) => x.category === 'automatic'
    )) {
      const spec = getAction(r.action!.id)!;
      expect(r.requiresAdmin, `${r.id}: privilégio`).toBe(spec.requiresAdmin);
      expect(r.reversible === 'no', `${r.id}: irreversível`).toBe(spec.irreversible);
      const before: Raw =
        spec.id === 'power.set-high-performance-plan'
          ? { activeGuid: BALANCED, balancedGuid: BALANCED, highGuid: HIGH, highExists: true }
          : spec.id === 'gaming.enable-game-mode'
            ? { exists: true, autoGameModeEnabled: 0 }
            : spec.id === 'input.disable-mouse-acceleration'
              ? { threshold1: 6, threshold2: 10, accelerationLevel: 1 }
              : spec.id === 'input.disable-usb-selective-suspend'
                ? { schemeGuid: GUID, usbSelectiveSuspendAC: 1 }
                : spec.id === 'visual.reduce-effects'
                  ? { effects: [{ id: 'minimizeRestore', enabled: true }, { id: 'menu', enabled: true }, { id: 'comboBox', enabled: false }] }
                : spec.id === 'personalize.mago-wallpaper'
                  ? { monitors: [{ monitor: '', wallpaper: 'C:\\x\\praia.jpg' }], position: 2, imageReady: true, isMago: false }
                : spec.id.startsWith('services.')
              ? { services: servicesOf(spec.id === 'services.disable-telemetry' ? 'telemetry' : spec.id === 'services.disable-fax' ? 'fax' : 'xbox').map((d) => ({ name: d.name, exists: true, startType: 'Auto', status: 'Running' })) }
              : { ntfsDisableDeleteNotify: 1, schemeGuid: GUID, maxProcessorStateAC: 70, activeGuid: SAVER, saverGuid: SAVER, balancedGuid: BALANCED };
      expect(spec.undoData(before) === null, `${r.id}: valor para desfazer`).toBe(spec.irreversible);
    }
  });

  it('as recomendações irreversíveis exigem confirmação específica (limpeza de temporários e Lixeira, e só elas)', () => {
    const irreversible = [...plan.recommendations, ...planGaming.recommendations].filter((r) => r.action && getAction(r.action.id)?.irreversible);
    expect([...new Set(irreversible.map((r) => r.id))].sort()).toEqual(['storage.recycle-bin', 'storage.temp-cleanup']);
    for (const r of irreversible) expect(r.risks, r.id).toMatch(/confirmação específica/);
  });

  it('o comando citado na recomendação é o que a ação executa', () => {
    const byId = (id: string) => plan.recommendations.find((r) => r.id === id)!;
    expect(byId('storage.trim-off').what).toContain('fsutil behavior set DisableDeleteNotify 0');
    expect(trim.commands).toEqual(['fsutil.exe behavior set DisableDeleteNotify 0']);
    expect(byId('power.cpu-max-limited').what).toMatch(/powercfg \/setacvalueindex .* PROCTHROTTLEMAX 100/);
    expect(power.commands[0]).toMatch(/PROCTHROTTLEMAX 100$/);
  });
});

describe('TRIM', () => {
  it('só é aplicável com o TRIM desativado; valores estranhos nunca geram um pedido', () => {
    expect(trim.interpret({ ntfsDisableDeleteNotify: 1 }).applicable).toBe(true);
    expect(trim.interpret({ ntfsDisableDeleteNotify: 0 }).applicable).toBe(false);
    for (const odd of [2, -1, null, 'x', undefined]) {
      expect(trim.interpret({ ntfsDisableDeleteNotify: odd }).applicable, String(odd)).toBe(false);
      expect(trim.applyArgs({ ntfsDisableDeleteNotify: odd }), String(odd)).toBeNull();
      expect(trim.undoData({ ntfsDisableDeleteNotify: odd }), String(odd)).toBeNull();
    }
    expect(trim.applyArgs({ ntfsDisableDeleteNotify: 1 })).toEqual(['-Mode', 'apply']);
  });

  it('conferência: só vale com TRIM ativo na leitura nova', () => {
    expect(trim.verifyApply({}, { ntfsDisableDeleteNotify: 0 }).ok).toBe(true);
    expect(trim.verifyApply({}, { ntfsDisableDeleteNotify: 1 }).ok).toBe(false);
    expect(trim.verifyApply({}, { ntfsDisableDeleteNotify: null }).ok).toBe(false);
  });

  it('desfazer: só restaura o valor guardado e só se o valor atual ainda é o que o Mago deixou', () => {
    const undo = trim.undoData({ ntfsDisableDeleteNotify: 1 })!;
    expect(trim.revertArgs(undo)).toEqual(['-Mode', 'revert', '-PreviousValue', '1']);
    expect(trim.stillAsLeft(undo, { ntfsDisableDeleteNotify: 0 })).toBe(true);
    expect(trim.stillAsLeft(undo, { ntfsDisableDeleteNotify: 1 })).toBe(false);
    expect(trim.verifyRevert(undo, { ntfsDisableDeleteNotify: 1 }).ok).toBe(true);
    expect(trim.verifyRevert(undo, { ntfsDisableDeleteNotify: 0 }).ok).toBe(false);
    expect(trim.revertArgs({ previousValue: 0, leftValue: 0 })).toBeNull(); // nunca "desativa" o TRIM por conta própria
    expect(trim.revertArgs({ previousValue: '1; calc', leftValue: 0 })).toBeNull();
  });
});

describe('estado máximo do processador', () => {
  const state = (over: Raw = {}) => ({ schemeGuid: GUID, schemeName: 'Equilibrado', maxProcessorStateAC: 70, ...over });

  it('só é aplicável abaixo de 100% e com um GUID válido', () => {
    expect(power.interpret(state()).applicable).toBe(true);
    expect(power.interpret(state({ maxProcessorStateAC: 100 })).applicable).toBe(false);
    expect(power.interpret(state({ maxProcessorStateAC: null })).applicable).toBe(false);
    expect(power.interpret(state({ schemeGuid: 'x; calc' })).applicable).toBe(false);
    expect(power.interpret(state({ schemeGuid: null })).applicable).toBe(false);
  });

  it('os argumentos levam o GUID do plano lido (em minúsculas) e nada mais', () => {
    expect(power.applyArgs(state({ schemeGuid: GUID.toUpperCase() }))).toEqual(['-Mode', 'apply', '-SchemeGuid', GUID]);
    for (const bad of [state({ schemeGuid: 'x; calc' }), state({ schemeGuid: '' }), state({ maxProcessorStateAC: 100 }), state({ maxProcessorStateAC: null })]) {
      expect(power.applyArgs(bad)).toBeNull();
      expect(power.undoData(bad)).toBeNull();
    }
  });

  it('desfazer restaura exatamente o valor anterior no mesmo plano', () => {
    const undo = power.undoData(state())!;
    expect(undo).toEqual({ schemeGuid: GUID, previousValue: 70, leftValue: 100 });
    expect(power.revertArgs(undo)).toEqual(['-Mode', 'revert', '-SchemeGuid', GUID, '-PreviousValue', '70']);
    expect(power.stillAsLeft(undo, state({ maxProcessorStateAC: 100 }))).toBe(true);
    expect(power.stillAsLeft(undo, state({ maxProcessorStateAC: 90 }))).toBe(false);
    expect(power.stillAsLeft(undo, state({ maxProcessorStateAC: 100, schemeGuid: '11111111-2222-3333-4444-555555555555' }))).toBe(false);
    expect(power.verifyRevert(undo, state({ maxProcessorStateAC: 70 })).ok).toBe(true);
    expect(power.verifyApply(state(), state({ maxProcessorStateAC: 100 })).ok).toBe(true);
    expect(power.verifyApply(state(), state({ maxProcessorStateAC: 80 })).ok).toBe(false);
    expect(power.verifyApply(state(), state({ maxProcessorStateAC: 100, schemeGuid: '11111111-2222-3333-4444-555555555555' })).ok).toBe(false);
  });

  it('um registro adulterado (GUID ou valor) nunca vira argumento', () => {
    for (const undo of [
      { schemeGuid: 'x; calc.exe', previousValue: 70, leftValue: 100 },
      { schemeGuid: GUID, previousValue: 101, leftValue: 100 },
      { schemeGuid: GUID, previousValue: -1, leftValue: 100 },
      { schemeGuid: GUID, previousValue: 7.5, leftValue: 100 },
      { schemeGuid: GUID, previousValue: '70', leftValue: 100 },
      { schemeGuid: null, previousValue: 70, leftValue: 100 }
    ]) {
      expect(power.revertArgs(undo as never), JSON.stringify(undo)).toBeNull();
    }
  });
});

describe('plano de energia (Economia de energia → Equilibrado)', () => {
  const state = (over: Raw = {}) => ({ activeGuid: SAVER, activeName: 'Economia de energia', saverGuid: SAVER, balancedGuid: BALANCED, ...over });

  it('só é aplicável com o plano de Economia de energia ativo', () => {
    expect(planSwitch.interpret(state()).applicable).toBe(true);
    expect(planSwitch.interpret(state({ activeGuid: BALANCED })).applicable).toBe(false);
    expect(planSwitch.interpret(state({ activeGuid: BALANCED })).reason).toMatch(/Equilibrado já está ativo/);
    expect(planSwitch.interpret(state({ activeGuid: GUID, activeName: 'Revision' })).reason).toMatch(/não troca outros planos/);
    for (const bad of [state({ activeGuid: null }), state({ activeGuid: 'x; calc' }), state({ saverGuid: null }), state({ balancedGuid: null })]) {
      expect(planSwitch.interpret(bad).applicable).toBe(false);
      expect(planSwitch.applyArgs(bad)).toBeNull();
      expect(planSwitch.undoData(bad)).toBeNull();
    }
  });

  it('o pedido leva o plano esperado (em minúsculas) e nada mais; o comando é o do catálogo', () => {
    expect(planSwitch.applyArgs(state({ activeGuid: SAVER.toUpperCase(), saverGuid: SAVER }))).toEqual(['-Mode', 'apply', '-ExpectedGuid', SAVER]);
    expect(planSwitch.commands).toEqual(['powercfg.exe /setactive SCHEME_BALANCED']);
    expect(planSwitch).toMatchObject({ requiresAdmin: true, irreversible: false });
  });

  it('desfazer reativa o plano guardado, só se o plano atual ainda é o que o Mago deixou', () => {
    const undo = planSwitch.undoData(state())!;
    expect(undo).toEqual({ previousGuid: SAVER, leftGuid: BALANCED });
    expect(planSwitch.revertArgs(undo)).toEqual(['-Mode', 'revert', '-PreviousGuid', SAVER]);
    expect(planSwitch.stillAsLeft(undo, state({ activeGuid: BALANCED }))).toBe(true);
    expect(planSwitch.stillAsLeft(undo, state({ activeGuid: GUID }))).toBe(false);
    expect(planSwitch.verifyApply(state(), state({ activeGuid: BALANCED })).ok).toBe(true);
    expect(planSwitch.verifyApply(state(), state()).ok).toBe(false);
    expect(planSwitch.verifyRevert(undo, state()).ok).toBe(true);
    expect(planSwitch.verifyRevert(undo, state({ activeGuid: BALANCED })).ok).toBe(false);
  });

  it('um registro adulterado nunca vira argumento', () => {
    for (const undo of [{ previousGuid: 'x; calc.exe', leftGuid: BALANCED }, { previousGuid: null, leftGuid: BALANCED }, { previousGuid: 42, leftGuid: BALANCED }, {}]) {
      expect(planSwitch.revertArgs(undo as never), JSON.stringify(undo)).toBeNull();
    }
  });
});

describe('limpeza de temporários', () => {
  const state = (over: Raw = {}) => ({ totalFiles: 90, totalBytes: 5 * 1024 ** 3, eligibleFiles: 40, eligibleBytes: 3 * 1024 ** 3, truncated: false, freeBytes: 100 * 1024 ** 3, ...over });

  it('é irreversível e nunca pede administrador', () => {
    expect(temp).toMatchObject({ irreversible: true, requiresAdmin: false });
    expect(temp.undoData(state())).toBeNull();
    expect(temp.revertArgs({})).toBeNull();
    expect(temp.stillAsLeft({}, state())).toBe(false);
    expect(temp.verifyRevert({}, state()).ok).toBe(false);
  });

  it('a prévia diz quantos arquivos e quantos bytes seriam apagados', () => {
    const i = temp.interpret(state());
    expect(i.applicable).toBe(true);
    expect(i.reason).toMatch(/40 arquivos/);
    expect(i.preview[0]).toMatch(/Apagaria 40 arquivos \(3,00 GB\)/);
    expect(i.items.map((x) => x.label)).toEqual(['Arquivos com mais de 7 dias', 'Pasta temporária do usuário (total)', 'Espaço livre no volume']);
  });

  it('sem arquivos antigos ou sem medição, não é aplicável', () => {
    expect(temp.interpret(state({ eligibleFiles: 0, eligibleBytes: 0 })).applicable).toBe(false);
    expect(temp.interpret({}).applicable).toBe(false);
    expect(temp.applyArgs(state({ eligibleFiles: 0 }))).toBeNull();
    expect(temp.applyArgs(state())).toEqual(['-Mode', 'apply']);
  });

  it('conferência: precisa haver menos arquivos antigos que antes', () => {
    expect(temp.verifyApply(state(), state({ eligibleFiles: 3 })).ok).toBe(true);
    expect(temp.verifyApply(state(), state({ eligibleFiles: 40 })).ok).toBe(false);
    expect(temp.verifyApply(state(), {}).ok).toBe(false);
  });

  it('o resumo é honesto sobre limites: arquivos ignorados, parada por limite e variação do espaço livre', () => {
    const text = temp.summarize(state(), state({ eligibleFiles: 3, freeBytes: 103 * 1024 ** 3 }), { deletedFiles: 37, deletedBytes: 3 * 1024 ** 3, skipped: 3, truncated: true });
    expect(text).toMatch(/Apagou 37 arquivos \(3,00 GB\)/);
    expect(text).toMatch(/3 foram ignorados/);
    expect(text).toMatch(/limite de tempo ou de quantidade/);
    expect(text).toMatch(/100 GB → 103 GB/);
    expect(text).toMatch(/varia também com o que outros programas gravam/);
  });
});

describe('utilitários', () => {
  it('formatBytes usa o formato brasileiro', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1,50 KB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3,00 GB');
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
  });

  it('resultado de script fora do formato é rejeitado; falhas conhecidas têm texto em português', () => {
    expect(parseScriptResult({ ok: 'sim' })).toBeNull();
    expect(parseScriptResult(null)).toBeNull();
    expect(parseScriptResult({ ok: true, mode: 'check', dryRun: false })?.commands).toEqual([]);
    const r = parseScriptResult({ ok: false, mode: 'apply', dryRun: false, kind: 'needs-admin', message: 'x' })!;
    expect(failureText(r)).toMatch(/administrador/);
    expect(failureText({ ...r, kind: 'desconhecida', message: 'mensagem do script' })).toBe('mensagem do script');
  });
});
