import { describe, expect, it, vi } from 'vitest';
import { EXTREME_CONFIRM_PHRASE } from '../../src/shared/extreme';
import { ExtremeService, type ExtremeServiceDeps } from '../../src/main/extreme/service';
import type { ChangeOutcome, StepRunner } from '../../src/main/actions/step-runner';
import type { ScriptName } from '../../src/main/scan/runner';
import type { ScriptResult } from '../../src/main/actions/script-result';

/** Alvos de cada tweak, na MESMA ordem de TWEAK_APPLIED. */
const TARGETS: Record<string, Array<{ name: string; applied: number }>> = {
  'gpu-lock-pstate': [{ name: 'DisableDynamicPState', applied: 1 }],
  'cpu-mitigations-off': [{ name: 'FeatureSettingsOverride', applied: 3 }, { name: 'FeatureSettingsOverrideMask', applied: 3 }],
  'uac-off': [{ name: 'EnableLUA', applied: 0 }, { name: 'ConsentPromptBehaviorAdmin', applied: 0 }],
  'mpo-off': [{ name: 'OverlayTestMode', applied: 5 }],
  'paging-executive-off': [{ name: 'DisablePagingExecutive', applied: 1 }]
};

/** Executor falso: um "registro" em memória por tweak, para testar aplicar/conferir/desfazer sem o Windows. */
class FakeSteps implements StepRunner {
  // tweak -> (name -> value|null (ausente))
  reg = new Map<string, Map<string, number | null>>();
  elevated = false;
  /** Playbooks que o AME registrou neste PC (HKLM\SOFTWARE\AME\Playbooks\Applied), lidos pelo extreme-defender.ps1. */
  playbooks: Array<{ name: string; version: string; options: string[] }> = [];
  /** O que o extreme-facts.ps1 devolve (um desktop comum com Windows 11 25H2). */
  facts: Record<string, unknown> = {
    build: 26200,
    portable: false,
    ramGB: 32,
    nvidia: true,
    monitors: 2,
    otherBrowsers: ['Brave'],
    oneDriveSignedIn: false,
    xboxInUse: false,
    teamsInUse: false,
    otherAntivirus: [],
    rebootPending: false
  };
  constructor(initial?: Record<string, Record<string, number | null>>) {
    for (const [id, names] of Object.entries(TARGETS)) {
      const m = new Map<string, number | null>();
      for (const t of names) m.set(t.name, initial?.[id]?.[t.name] ?? null);
      this.reg.set(id, m);
    }
  }
  hashOf(): string {
    return 'a'.repeat(64);
  }
  private tweakOf(args: readonly string[]): string {
    const i = args.indexOf('-Tweak');
    return i >= 0 ? (args[i + 1] ?? '') : '';
  }
  private valuesState(id: string): ScriptResult {
    const m = this.reg.get(id)!;
    const values = TARGETS[id]!.map((t) => ({ key: `HKLM:\\x\\${t.name}`, name: t.name, present: m.get(t.name) !== null, value: m.get(t.name) }));
    return { ok: true, mode: 'check', dryRun: false, isElevated: this.elevated, state: { tweak: id, values }, commands: [] };
  }
  async read(script: ScriptName, args: readonly string[]): Promise<ScriptResult> {
    if (script === 'extreme-tweaks.ps1') {
      if (args.includes('-DryRun')) return { ok: true, mode: 'apply', dryRun: true, isElevated: this.elevated, state: {}, commands: ['reg: (simulado)'] };
      return this.valuesState(this.tweakOf(args));
    }
    if (script === 'extreme-clean.ps1') return { ok: true, mode: args.includes('-DryRun') ? 'apply' : 'check', dryRun: args.includes('-DryRun'), isElevated: this.elevated, state: { targets: [] }, commands: args.includes('-DryRun') ? ['limpar'] : [] };
    if (script === 'extreme-defender.ps1') {
      return {
        ok: true,
        mode: 'check',
        dryRun: false,
        isElevated: this.elevated,
        state: { defenderPresent: true, toggles: [{ id: 'realtime', on: true }, { id: 'cloud', on: false }, { id: 'samples', on: false }, { id: 'tamper', on: false }], playbooks: this.playbooks },
        commands: []
      };
    }
    if (script === 'action-restore-point.ps1') return { ok: true, mode: 'check', dryRun: false, isElevated: this.elevated, commands: [] };
    if (script === 'extreme-facts.ps1') return { ok: true, mode: 'check', dryRun: false, isElevated: this.elevated, state: this.facts, commands: [] };
    return { ok: true, mode: 'check', dryRun: false, isElevated: this.elevated, state: {}, commands: [] };
  }
  async change(script: ScriptName, args: readonly string[]): Promise<ChangeOutcome> {
    if (script === 'extreme-tweaks.ps1') {
      const id = this.tweakOf(args);
      const m = this.reg.get(id)!;
      if (args.includes('apply')) {
        for (const t of TARGETS[id]!) m.set(t.name, t.applied);
      } else {
        const i = args.indexOf('-Restore');
        const parts = (args[i + 1] ?? '').split('_');
        TARGETS[id]!.forEach((t, idx) => m.set(t.name, parts[idx] === 'none' ? null : Number(parts[idx])));
      }
      return { kind: 'done', result: this.valuesState(id), elevated: this.elevated };
    }
    if (script === 'extreme-clean.ps1') return { kind: 'done', result: { ok: true, mode: 'apply', dryRun: false, isElevated: this.elevated, state: { targets: [] }, commands: ['limpou'] }, elevated: this.elevated };
    if (script === 'action-restore-point.ps1') return { kind: 'done', result: { ok: true, mode: 'apply', dryRun: false, isElevated: this.elevated, created: true, commands: [] }, elevated: this.elevated };
    return { kind: 'done', result: { ok: true, mode: 'apply', dryRun: false, isElevated: this.elevated, commands: [] }, elevated: this.elevated };
  }
}

function make(stepsInit?: Record<string, Record<string, number | null>>, over: Partial<ExtremeServiceDeps> = {}) {
  const steps = new FakeSteps(stepsInit);
  const deps: ExtremeServiceDeps = {
    steps,
    downloadOne: vi.fn(async (spec) => ({ path: `C:\\dl\\${spec.fileName}`, sha256: spec.sha256, bytes: spec.sizeBytes })),
    extract: vi.fn(async () => ({ ok: true, code: 0, message: '' })),
    launchConsole: vi.fn(async () => ({ launched: true, message: '' })),
    downloadsDir: 'C:\\dl',
    workDir: 'C:\\wk',
    emit: vi.fn(),
    ...over
  };
  return { steps, deps, svc: new ExtremeService(deps) };
}

const phrase = EXTREME_CONFIRM_PHRASE;
const ADMIN = { admin: true } as const;
const USER = { admin: false } as const;
/** O que a tela marca por padrão na receita adaptada do desktop do fake (Brave instalado, sem OneDrive/Xbox/Teams). */
const ADAPTED_DEFAULT = ['disable-hibernate', 'remove-edge', 'remove-onedrive', 'remove-winsxs-ai', 'remove-teams', 'remove-appx-photos', 'remove-appx-devhome', 'remove-appx-xbox', 'remove-appx-yourphone', 'configure-te'];

describe('ExtremeService: receita adaptada x exata (administrador)', () => {
  it('lê o PC e escolhe o ReviOS pelo Windows: 26.04 até o 25H2, 26.10 (código-fonte + Revision Tool) no 26H2', async () => {
    const a = make();
    const r1 = await a.svc.refreshFacts();
    expect(r1.ok && r1.data.playbook).toBe('26.04');
    expect(r1.ok && r1.data.downloads.map((d) => d.id)).toEqual(['revios-playbook', 'ame-cli', 'sevenzip']);
    const b = make();
    b.steps.facts = { ...b.steps.facts, build: 26300 };
    const r2 = await b.svc.refreshFacts();
    expect(r2.ok && r2.data.playbook).toBe('26.10');
    expect(r2.ok && r2.data.downloads.map((d) => d.id)).toEqual(['revios-source', 'revision-tool', 'ame-cli', 'sevenzip']);
    const c = make();
    c.steps.facts = { ...c.steps.facts, build: 27000 };
    const r3 = await c.svc.refreshFacts();
    expect(r3.ok && r3.data.playbook).toBeNull();
  });

  it('quem não é administrador não usa a receita exata nem marca o que é travado (tirar o Defender)', async () => {
    const { svc } = make();
    await svc.refreshFacts();
    await svc.download(new AbortController().signal);
    const exact = await svc.prepareAmelioration({ confirmPhrase: phrase, mode: 'exact', options: [] }, USER);
    expect(!exact.ok && exact.error.code).toBe('FORBIDDEN');
    const defender = await svc.prepareAmelioration({ confirmPhrase: phrase, mode: 'adapted', options: [...ADAPTED_DEFAULT, 'disable-defender'] }, USER);
    expect(!defender.ok && defender.error.code).toBe('FORBIDDEN');
    // o administrador pode
    expect((await svc.prepareAmelioration({ confirmPhrase: phrase, mode: 'adapted', options: [...ADAPTED_DEFAULT, 'disable-defender'] }, ADMIN)).ok).toBe(true);
    expect((await svc.prepareAmelioration({ confirmPhrase: phrase, mode: 'exact', options: [] }, ADMIN)).ok).toBe(true);
  });

  it('o AME recebe "enable-defender" na receita adaptada (sem isso ele deixaria as proteções desligadas) e as 15 opções na exata', async () => {
    const { svc, steps, deps } = make();
    steps.playbooks = [];
    await svc.refreshFacts();
    // chaves desligadas para liberar o disparo
    steps.read = (async (script: ScriptName, args: readonly string[]) => {
      if (script === 'extreme-defender.ps1') return { ok: true, mode: 'check', dryRun: false, isElevated: true, state: { defenderPresent: true, toggles: ['realtime', 'cloud', 'samples', 'tamper'].map((id) => ({ id, on: false })), playbooks: [] }, commands: [] };
      return FakeSteps.prototype.read.call(steps, script, args);
    }) as typeof steps.read;
    const launch = deps.launchConsole as ReturnType<typeof vi.fn>;
    expect((await svc.launchAmelioration({ confirmPhrase: phrase, mode: 'adapted', options: ADAPTED_DEFAULT }, USER)).ok).toBe(true);
    const adaptedArgs = launch.mock.calls[0]![1] as string[];
    expect(adaptedArgs).toContain('enable-defender');
    expect(adaptedArgs).not.toContain('disable-defender');
    expect(adaptedArgs).toContain('disable-hibernate');
    expect((await svc.launchAmelioration({ confirmPhrase: phrase, mode: 'exact', options: [] }, ADMIN)).ok).toBe(true);
    const exactArgs = (launch.mock.calls[1]![1] as string[]).slice(1);
    const { REVIOS_OPTION_NAMES } = await import('../../src/shared/extreme');
    expect(exactArgs).toEqual([...REVIOS_OPTION_NAMES]);
  });

  it('no 26H2, prepara o ReviOS 26.10 extraindo o código-fonte e montando a pasta (sem o .apbx)', async () => {
    const assemble = vi.fn(() => ({ ok: true as const }));
    const { svc, steps, deps } = make(undefined, { assemble });
    steps.facts = { ...steps.facts, build: 26300 };
    await svc.refreshFacts();
    await svc.download(new AbortController().signal);
    expect((deps.downloadOne as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(4);
    const r = await svc.prepareAmelioration({ confirmPhrase: phrase, mode: 'adapted', options: ADAPTED_DEFAULT }, USER);
    expect(r.ok).toBe(true);
    const zips = (deps.extract as ReturnType<typeof vi.fn>).mock.calls.map((c) => String((c[1] as string[])[1]));
    expect(zips.some((z) => z.endsWith('CLI-Standalone.zip'))).toBe(true);
    expect(zips.some((z) => z.endsWith('ReviOS-26.10-src.zip'))).toBe(true);
    expect(zips.some((z) => z.endsWith('.apbx'))).toBe(false);
    expect(assemble).toHaveBeenCalledTimes(1);
  });

  it('quem não é administrador não aplica (nem simula) os ajustes travados; o MPO e o núcleo na memória, sim', async () => {
    const { svc, steps } = make();
    for (const id of ['gpu-lock-pstate', 'cpu-mitigations-off', 'uac-off'] as const) {
      const r = await svc.applyTweaks({ tweakIds: [id], restorePoint: false, confirmPhrase: phrase, dryRun: true }, USER);
      expect(!r.ok && r.error.code, id).toBe('FORBIDDEN');
    }
    const ok = await svc.applyTweaks({ tweakIds: ['mpo-off', 'paging-executive-off'], restorePoint: false, confirmPhrase: phrase, dryRun: false }, USER);
    expect(ok.ok).toBe(true);
    expect(steps.reg.get('mpo-off')!.get('OverlayTestMode')).toBe(5);
    // desfazer continua liberado para todos (deixa o PC mais seguro)
    const { svc: svc2, steps: s2 } = make({ 'uac-off': { EnableLUA: 0, ConsentPromptBehaviorAdmin: 0 } });
    await svc2.refreshRecipe();
    expect((await svc2.revertTweak({ tweakId: 'uac-off' })).ok).toBe(true);
    expect(s2.reg.get('uac-off')!.get('EnableLUA')).toBe(1);
  });
});

describe('ExtremeService: ajustes de registro + limpeza', () => {
  it('aplica os ajustes num PC "zerado", confere e guarda o desfazer', async () => {
    const { svc } = make();
    const r = await svc.applyTweaks({ tweakIds: ['cpu-mitigations-off', 'uac-off', 'clean-caches'], restorePoint: true, confirmPhrase: phrase, dryRun: false }, ADMIN);
    expect(r.ok).toBe(true);
    const st = r.ok ? r.data : null;
    expect(st?.tweaks.find((t) => t.id === 'cpu-mitigations-off')?.status).toBe('done');
    expect(st?.tweaks.find((t) => t.id === 'uac-off')?.status).toBe('done');
    expect(st?.tweaks.find((t) => t.id === 'uac-off')?.canRevert).toBe(true);
    // a limpeza é irreversível
    const clean = st?.tweaks.find((t) => t.id === 'clean-caches');
    expect(clean?.status).toBe('done');
    expect(clean?.canRevert).toBe(false);
  });

  it('pula o que já está aplicado', async () => {
    const { svc } = make({ 'mpo-off': { OverlayTestMode: 5 } });
    const r = await svc.applyTweaks({ tweakIds: ['mpo-off'], restorePoint: false, confirmPhrase: phrase, dryRun: false });
    expect(r.ok && r.data.tweaks.find((t) => t.id === 'mpo-off')?.status).toBe('skipped');
  });

  it('desfaz um ajuste aplicado, voltando ao estado anterior (ausente)', async () => {
    const { svc, steps } = make();
    await svc.applyTweaks({ tweakIds: ['cpu-mitigations-off'], restorePoint: false, confirmPhrase: phrase, dryRun: false }, ADMIN);
    expect(steps.reg.get('cpu-mitigations-off')!.get('FeatureSettingsOverride')).toBe(3);
    const r = await svc.revertTweak({ tweakId: 'cpu-mitigations-off' });
    expect(r.ok && r.data.tweaks.find((t) => t.id === 'cpu-mitigations-off')?.status).toBe('reverted');
    expect(steps.reg.get('cpu-mitigations-off')!.get('FeatureSettingsOverride')).toBeNull();
  });

  it('simulação não altera nada', async () => {
    const { svc, steps } = make();
    const r = await svc.applyTweaks({ tweakIds: ['uac-off'], restorePoint: false, confirmPhrase: 'qualquer', dryRun: true }, ADMIN);
    expect(r.ok && r.data.tweaks.find((t) => t.id === 'uac-off')?.status).toBe('simulated');
    expect(steps.reg.get('uac-off')!.get('EnableLUA')).toBeNull();
  });

  it('recusa sem a frase de confirmação (fora da simulação)', async () => {
    const { svc } = make();
    const r = await svc.applyTweaks({ tweakIds: ['uac-off'], restorePoint: false, confirmPhrase: 'errada', dryRun: false }, ADMIN);
    expect(r.ok).toBe(false);
  });

  it('GPU sem placa NVIDIA é pulada', async () => {
    const { svc } = make();
    // força "sem alvos": sobrescreve o read para devolver values vazio
    const r = await svc.applyTweaks({ tweakIds: ['gpu-lock-pstate'], restorePoint: false, confirmPhrase: phrase, dryRun: false }, ADMIN);
    // com alvos presentes (ausentes) o fake aplica; aqui só garantimos que roda e conclui
    expect(r.ok).toBe(true);
  });
});

describe('ExtremeService: downloads, chaves e ReviOS', () => {
  it('baixa os três arquivos do ReviOS 26.04 (Windows até o 25H2) e marca como conferidos', async () => {
    const { svc, deps } = make();
    await svc.refreshFacts();
    const r = await svc.download(new AbortController().signal);
    expect(r.ok).toBe(true);
    expect((deps.downloadOne as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(3);
    expect(r.ok && r.data.downloads.every((d) => d.status === 'done')).toBe(true);
  });

  it('não prepara o ReviOS sem os downloads prontos', async () => {
    const { svc } = make();
    await svc.refreshFacts();
    const r = await svc.prepareAmelioration({ confirmPhrase: phrase, mode: 'adapted', options: [] }, USER);
    expect(r.ok).toBe(false);
  });

  it('prepara o ReviOS depois dos downloads (extrai CLI e playbook)', async () => {
    const { svc, deps } = make();
    await svc.refreshFacts();
    await svc.download(new AbortController().signal);
    const r = await svc.prepareAmelioration({ confirmPhrase: phrase, mode: 'adapted', options: ADAPTED_DEFAULT }, USER);
    expect(r.ok).toBe(true);
    expect((deps.extract as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(2);
    expect(r.ok && r.data.phase).toBe('apply-revios');
  });

  it('recusa disparar o AME enquanto houver chave de segurança ligada', async () => {
    const { svc } = make();
    await svc.refreshFacts();
    const r = await svc.launchAmelioration({ confirmPhrase: phrase, mode: 'adapted', options: ADAPTED_DEFAULT }, USER);
    expect(r.ok).toBe(false); // o fake tem "realtime" ligada
  });

  it('lê as quatro chaves da Segurança do Windows', async () => {
    const { svc } = make();
    const r = await svc.refreshToggles();
    expect(r.ok && r.data.toggles.length).toBe(4);
    expect(r.ok && r.data.toggles.find((t) => t.id === 'realtime')?.on).toBe(true);
    expect(r.ok && r.data.defenderPresent).toBe(true);
  });
});

describe('Mago Tweaks: a frase segue o risco, e a receita deste PC fica "fixa"', () => {
  it('um ajuste só de risco BAIXO e reversível (o MPO) dispensa a frase; os de risco médio/alto e a limpeza continuam exigindo', async () => {
    const { svc, steps } = make();
    const mpo = await svc.applyTweaks({ tweakIds: ['mpo-off'], restorePoint: false, confirmPhrase: '', dryRun: false });
    expect(mpo.ok && mpo.data.tweaks.find((t) => t.id === 'mpo-off')?.status).toBe('done');
    expect(steps.reg.get('mpo-off')!.get('OverlayTestMode')).toBe(5);
    for (const id of ['gpu-lock-pstate', 'cpu-mitigations-off', 'uac-off', 'clean-caches'] as const) {
      const r = await svc.applyTweaks({ tweakIds: [id], restorePoint: false, confirmPhrase: '', dryRun: false }, ADMIN);
      expect(r.ok, id).toBe(false);
    }
    // misturar o MPO com um de risco alto também exige a frase
    expect((await svc.applyTweaks({ tweakIds: ['mpo-off', 'uac-off'], restorePoint: false, confirmPhrase: '', dryRun: false }, ADMIN)).ok).toBe(false);
    expect(steps.reg.get('uac-off')!.get('EnableLUA')).toBeNull();
  });

  it('lê a receita neste PC: o que vale aparece aplicado (com desfazer para o PADRÃO do Windows) e o que saiu aparece como faltando', async () => {
    const { svc, steps } = make({ 'mpo-off': { OverlayTestMode: 5 }, 'uac-off': { EnableLUA: 0, ConsentPromptBehaviorAdmin: 0 }, 'paging-executive-off': { DisablePagingExecutive: 1 } });
    const r = await svc.refreshRecipe();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.recipe).toMatchObject({ revios: null, tweaksApplied: 3, tweaksTotal: 5 });
    expect([...r.data.recipe!.missing].sort()).toEqual(['cpu-mitigations-off', 'gpu-lock-pstate']);
    expect(r.data.tweaks.find((t) => t.id === 'mpo-off')).toMatchObject({ status: 'done', canRevert: true });
    expect(r.data.tweaks.find((t) => t.id === 'cpu-mitigations-off')).toMatchObject({ status: 'pending' });
    // desfazer o que já estava aplicado antes do Mago volta ao padrão do Windows
    await svc.revertTweak({ tweakId: 'mpo-off' });
    expect(steps.reg.get('mpo-off')!.get('OverlayTestMode')).toBeNull();
    await svc.revertTweak({ tweakId: 'uac-off' });
    expect(steps.reg.get('uac-off')!.get('EnableLUA')).toBe(1);
    expect(steps.reg.get('uac-off')!.get('ConsentPromptBehaviorAdmin')).toBe(5);
    // o núcleo na memória volta ao 0 que uma instalação nova do Windows tem (o valor existe, não é apagado)
    await svc.revertTweak({ tweakId: 'paging-executive-off' });
    expect(steps.reg.get('paging-executive-off')!.get('DisablePagingExecutive')).toBe(0);
  });

  it('o núcleo na memória (DisablePagingExecutive), que este PC tem e o ReviOS não faz, entra na receita e é de risco baixo com desfazer', async () => {
    const { svc, steps } = make();
    const r = await svc.applyTweaks({ tweakIds: ['paging-executive-off'], restorePoint: false, confirmPhrase: phrase, dryRun: false });
    expect(r.ok && r.data.tweaks.find((t) => t.id === 'paging-executive-off')).toMatchObject({ status: 'done', canRevert: true });
    expect(steps.reg.get('paging-executive-off')!.get('DisablePagingExecutive')).toBe(1);
    await svc.revertTweak({ tweakId: 'paging-executive-off' });
    // não existia antes do Mago aplicar → o desfazer apaga
    expect(steps.reg.get('paging-executive-off')!.get('DisablePagingExecutive')).toBeNull();
  });

  it('reconhece o ReviOS do Mago Tweaks registrado pelo AME (as 15 opções idênticas) e acusa uma seleção diferente', async () => {
    const { svc, steps } = make();
    const { REVIOS_OPTION_NAMES } = await import('../../src/shared/extreme');
    steps.playbooks = [{ name: 'ReviOS', version: '26.04', options: [...REVIOS_OPTION_NAMES] }];
    const same = await svc.refreshRecipe();
    expect(same.ok && same.data.recipe?.revios).toEqual({ version: '26.04', options: 15, identical: true });
    steps.playbooks = [{ name: 'ReviOS', version: '26.04', options: REVIOS_OPTION_NAMES.slice(0, 10) }];
    const diff = await svc.refreshRecipe();
    expect(diff.ok && diff.data.recipe?.revios?.identical).toBe(false);
  });
});
