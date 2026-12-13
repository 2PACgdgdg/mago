import { ACTION_CATALOG } from '../../../src/main/actions/catalog';
import { servicesOf, type ServiceGroupId } from '../../../src/shared/managed-services';
import { VISUAL_EFFECT_IDS, parseVisualList, type VisualEffectId } from '../../../src/shared/visual-effects';
import type { ScriptResult } from '../../../src/main/actions/script-result';
import type { ChangeOutcome, StepRunner } from '../../../src/main/actions/step-runner';
import { ScriptError, type ScriptName } from '../../../src/main/scan/runner';

/** Caminho da arte do Mago no Windows simulado. */
export const FAKE_MAGO_WALLPAPER = 'C:\\Users\\x\\AppData\\Roaming\\Mago\\wallpaper\\mago-wallpaper.jpg';

export const SCHEME = '6a93ec26-284d-4943-9fc4-c9616def55c6';
export const GB = 1024 ** 3;
export const SAVER = 'a1841308-3541-4fab-bc81-f71556f20b4a';
export const BALANCED = '381b4222-f694-41f0-9685-ff5bb260df2e';
export const HIGH = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';

export interface Call {
  kind: 'read' | 'change';
  script: ScriptName;
  args: string[];
  elevate?: boolean;
}

export type Quirk =
  /** O script diz que deu certo, mas o Windows não mudou. */
  | 'trim-no-effect'
  /** O script falha com erro. */
  | 'trim-script-fails'
  /** O plano de energia fica em 80% em vez de 100%. */
  | 'power-partial'
  /** Desfazer falha (o script devolve erro). */
  | 'revert-fails'
  /** Criar o ponto de restauração falha. */
  | 'restore-fails'
  /** O script de plano de energia diz que deu certo, mas o plano ativo não mudou. */
  | 'plan-no-effect'
  /** O script de plano de energia falha com erro. */
  | 'plan-script-fails'
  /** O Windows aceita o comando mas não cria o ponto (e não existe um recente). */
  | 'restore-no-op'
  /** A leitura depois de qualquer alteração falha. */
  | 'read-fails-after-change'
  /** O script do Modo de Jogo diz que deu certo, mas o valor não mudou. */
  | 'gamemode-no-effect'
  /** O script da Lixeira diz que deu certo, mas nada saiu dela. */
  | 'bin-no-effect'
  /** O script do plano Alto desempenho diz que deu certo, mas o plano ativo não mudou. */
  | 'high-no-effect'
  /** O script de serviços diz que deu certo, mas o tipo de início não mudou. */
  | 'services-no-effect'
  /** O script de serviços falha com erro (por exemplo, acesso negado). */
  | 'services-script-fails'
  /** O script da aceleração do mouse diz que deu certo, mas o nível não mudou. */
  | 'mouse-no-effect'
  /** O script da aceleração do mouse falha com erro (por exemplo, o Windows recusa a chamada). */
  | 'mouse-script-fails'
  /** O script da suspensão seletiva de USB diz que deu certo, mas o valor não mudou. */
  | 'usb-no-effect'
  /** O script da suspensão seletiva de USB falha com erro. */
  | 'usb-script-fails'
  /** O script dos efeitos visuais diz que deu certo, mas nenhum efeito mudou. */
  | 'visual-no-effect'
  /** O script dos efeitos visuais falha com erro (o Windows recusa a chamada). */
  | 'visual-script-fails';

/** Chamada que o script real registra para desligar ou religar um efeito (mesmo texto do catálogo). */
const SPI_NAME: Record<VisualEffectId, string> = {
  minimizeRestore: 'SPI_SETANIMATION',
  menu: 'SPI_SETMENUANIMATION',
  tooltip: 'SPI_SETTOOLTIPANIMATION',
  comboBox: 'SPI_SETCOMBOBOXANIMATION',
  listBox: 'SPI_SETLISTBOXSMOOTHSCROLLING',
  selectionFade: 'SPI_SETSELECTIONFADE'
};
const effectCall = (id: VisualEffectId, on: boolean) =>
  id === 'minimizeRestore'
    ? `SystemParametersInfo(SPI_SETANIMATION, 8, { 8, ${on ? 1 : 0} }, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)`
    : `SystemParametersInfo(${SPI_NAME[id]}, 0, ${on ? 'TRUE' : 'FALSE'}, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)`;

export interface FakeService {
  exists: boolean;
  startType: string | null;
  status: string | null;
}

/**
 * Windows simulado em memória. Cumpre o mesmo contrato dos scripts reais (modos check/apply/revert e -DryRun),
 * então os testes exercitam o orquestrador inteiro sem tocar no sistema da pessoa.
 */
export class FakeWindows implements StepRunner {
  trim: number | null = 1;
  power: { guid: string; name: string; value: number | null } = { guid: SCHEME, name: 'Equilibrado', value: 70 };
  temp = { eligibleFiles: 40, eligibleBytes: 3 * GB, totalFiles: 90, totalBytes: 5 * GB, free: 100 * GB, inUse: 3 };
  /** Plano de energia ativo (começa em Economia de energia) e os planos que existem. */
  plan: { active: string } = { active: SAVER };
  planNames: Record<string, string> = { [SAVER]: 'Economia de energia', [BALANCED]: 'Equilibrado', [HIGH]: 'Alto desempenho' };
  existingPlans = new Set<string>([SAVER, BALANCED, SCHEME, HIGH]);
  /** O plano Alto desempenho existe neste Windows? (alguns computadores o escondem) */
  highExists = true;
  /** Modo de Jogo do usuário (AutoGameModeEnabled): null = sem valor registrado. */
  gameMode: number | null = 0;
  /** Lixeira do usuário. */
  bin = { available: true, items: 12, bytes: 3 * 1024 ** 2 };
  /** Serviços da lista fixa do Mago (DiagTrack e Fax ativos; os do Xbox manuais, um deles rodando). */
  services: Record<string, FakeService> = {
    DiagTrack: { exists: true, startType: 'Auto', status: 'Running' },
    Fax: { exists: true, startType: 'Auto', status: 'Stopped' },
    XblAuthManager: { exists: true, startType: 'Manual', status: 'Running' },
    XblGameSave: { exists: true, startType: 'Manual', status: 'Stopped' },
    XboxNetApiSvc: { exists: true, startType: 'Manual', status: 'Stopped' },
    XboxGipSvc: { exists: true, startType: 'Manual', status: 'Stopped' }
  };
  /** Aceleração do mouse do usuário (os três valores de SPI_GETMOUSE): começa ligada, no nível 1. */
  mouse = { threshold1: 6, threshold2: 10, level: 1 };
  /** Suspensão seletiva de USB na tomada do plano ativo (1 = ativada): começa ativada. */
  usb = { value: 1 };
  /** Os seis efeitos visuais do usuário (true = ligado; null = o Windows não respondeu): começam todos ligados. */
  effects: Record<VisualEffectId, boolean | null> = Object.fromEntries(VISUAL_EFFECT_IDS.map((id) => [id, true])) as Record<VisualEffectId, boolean | null>;
  /** Papel de parede do usuário (um "todos os monitores") e se a arte do Mago está disponível nesta instalação. */
  wallpaper = { path: 'C:\\Users\\x\\Pictures\\praia.jpg', position: 2, imageReady: true };
  elevated = false;
  declineElevation = false;
  restorePoints: Array<{ sequence: number; createdAt: string }> = [];
  clock = Date.parse('2026-10-12T12:00:00Z');
  calls: Call[] = [];
  quirks = new Set<Quirk>();
  /** Gancho chamado no início de cada leitura/alteração (para simular o Windows mudando no meio do caminho). */
  hook: ((call: Call) => void) | null = null;
  private changes = 0;

  hashOf(): string {
    return 'a'.repeat(64);
  }

  changeCalls(script?: ScriptName): Call[] {
    return this.calls.filter((c) => c.kind === 'change' && (!script || c.script === script));
  }

  private base(script: string, mode: string, dryRun: boolean): ScriptResult {
    return { ok: true, mode, dryRun, isElevated: this.elevated, commands: [], state: {} };
  }

  private modeOf(args: readonly string[]): string {
    const i = args.indexOf('-Mode');
    return i >= 0 ? (args[i + 1] ?? '') : '';
  }

  private argAfter(args: readonly string[], flag: string): string | undefined {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  }

  private servicesState(group: ServiceGroupId): Record<string, unknown> {
    return {
      group,
      services: servicesOf(group).map((d) => {
        const sv = this.services[d.name] ?? { exists: false, startType: null, status: null };
        return { name: d.name, exists: sv.exists, startType: sv.exists ? sv.startType : null, status: sv.exists ? sv.status : null };
      })
    };
  }

  private stateFor(script: ScriptName, args: readonly string[] = []): Record<string, unknown> {
    switch (script) {
      case 'action-services.ps1':
        return this.servicesState((this.argAfter(args, '-Group') ?? 'telemetry') as ServiceGroupId);
      case 'action-trim.ps1':
        return { ntfsDisableDeleteNotify: this.trim };
      case 'action-mouse-accel.ps1':
        return { threshold1: this.mouse.threshold1, threshold2: this.mouse.threshold2, accelerationLevel: this.mouse.level };
      case 'action-usb-suspend.ps1':
        return { schemeGuid: this.power.guid, schemeName: this.power.name, usbSelectiveSuspendAC: this.usb.value };
      case 'action-visual-effects.ps1':
        return { effects: VISUAL_EFFECT_IDS.map((id) => ({ id, enabled: this.effects[id] })) };
      case 'action-wallpaper.ps1':
        return {
          monitors: [{ monitor: '', wallpaper: this.wallpaper.path }],
          monitorCount: 1,
          position: this.wallpaper.position,
          imageReady: this.wallpaper.imageReady,
          isMago: this.wallpaper.imageReady && this.wallpaper.path === FAKE_MAGO_WALLPAPER
        };
      case 'action-power-max-cpu.ps1':
        return { schemeGuid: this.power.guid, schemeName: this.power.name, maxProcessorStateAC: this.power.value };
      case 'action-clean-temp.ps1':
        return {
          totalFiles: this.temp.totalFiles,
          totalBytes: this.temp.totalBytes,
          eligibleFiles: this.temp.eligibleFiles,
          eligibleBytes: this.temp.eligibleBytes,
          truncated: false,
          freeBytes: this.temp.free
        };
      case 'action-power-plan.ps1':
        return { activeGuid: this.plan.active, activeName: this.planNames[this.plan.active] ?? 'Personalizado', saverGuid: SAVER, balancedGuid: BALANCED };
      case 'action-power-high-performance.ps1':
        return {
          activeGuid: this.plan.active,
          activeName: this.planNames[this.plan.active] ?? 'Personalizado',
          saverGuid: SAVER,
          balancedGuid: BALANCED,
          highGuid: HIGH,
          highExists: this.highExists
        };
      case 'action-game-mode.ps1':
        return { exists: this.gameMode !== null, autoGameModeEnabled: this.gameMode };
      case 'action-empty-recycle-bin.ps1':
        return { available: this.bin.available, items: this.bin.items, bytes: this.bin.bytes };
      case 'action-restore-point.ps1': {
        const latest = this.restorePoints.at(-1);
        return { isClientOs: true, latestPointState: latest ? 'known' : 'none', latestPoint: latest ?? null };
      }
      default:
        throw new Error('script desconhecido no teste: ' + script);
    }
  }

  async read(script: ScriptName, args: readonly string[]): Promise<ScriptResult> {
    const call: Call = { kind: 'read', script, args: [...args] };
    this.calls.push(call);
    this.hook?.(call);
    if (this.quirks.has('read-fails-after-change') && this.changes > 0) throw new ScriptError('exit', 'a leitura falhou');

    const mode = this.modeOf(args);
    const dryRun = args.includes('-DryRun');
    const result = this.base(script, mode, dryRun);
    result.state = this.stateFor(script, args);
    if (dryRun) {
      // Os mesmos comandos do catálogo, com o GUID real do plano no lugar do marcador.
      const spec = Object.values(ACTION_CATALOG).find((s) => s.script === script && (s.checkArgs === undefined || this.argAfter(args, '-Group') === s.checkArgs[1]));
      // O script real dos efeitos visuais só registra as chamadas da lista pedida (-Disable / -Restore).
      const visualList = script === 'action-visual-effects.ps1' ? parseVisualList(this.argAfter(args, mode === 'revert' ? '-Restore' : '-Disable')) : null;
      result.commands =
        script === 'action-restore-point.ps1'
          ? ['Checkpoint-Computer -Description "Mago - antes de otimizar" -RestorePointType MODIFY_SETTINGS']
          : visualList
            ? visualList.map((id) => effectCall(id, mode === 'revert'))
            : (spec?.commands ?? []).map((c) => c.replaceAll('{scheme}', this.power.guid));
    }
    return result;
  }

  async change(script: ScriptName, args: readonly string[], options: { elevate: boolean }): Promise<ChangeOutcome> {
    const call: Call = { kind: 'change', script, args: [...args], elevate: options.elevate };
    this.calls.push(call);
    this.hook?.(call);
    if (options.elevate && this.declineElevation) return { kind: 'declined' };
    this.changes++;

    const mode = this.modeOf(args);
    const result = this.base(script, mode, false);
    result.isElevated = this.elevated || options.elevate;

    switch (script) {
      case 'action-trim.ps1': {
        if (this.quirks.has('trim-script-fails') && mode === 'apply') {
          return { kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind: 'command-failed', message: 'fsutil terminou com o codigo 1' } };
        }
        if (mode === 'revert' && this.quirks.has('revert-fails')) {
          return { kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind: 'command-failed', message: 'revert falhou' } };
        }
        if (mode === 'apply') {
          result.commands = ['fsutil.exe behavior set DisableDeleteNotify 0'];
          if (!this.quirks.has('trim-no-effect')) this.trim = 0;
        } else if (mode === 'revert') {
          this.trim = Number(this.argAfter(args, '-PreviousValue'));
          result.commands = [`fsutil.exe behavior set DisableDeleteNotify ${this.trim}`];
        }
        break;
      }
      case 'action-power-max-cpu.ps1': {
        if (mode === 'revert' && this.quirks.has('revert-fails')) {
          return { kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind: 'command-failed', message: 'revert falhou' } };
        }
        if (mode === 'apply') this.power.value = this.quirks.has('power-partial') ? 80 : 100;
        else if (mode === 'revert') this.power.value = Number(this.argAfter(args, '-PreviousValue'));
        break;
      }
      case 'action-clean-temp.ps1': {
        const deletedFiles = this.temp.eligibleFiles - this.temp.inUse;
        const deletedBytes = Math.round((this.temp.eligibleBytes * deletedFiles) / this.temp.eligibleFiles);
        this.temp.eligibleFiles = this.temp.inUse;
        this.temp.eligibleBytes -= deletedBytes;
        this.temp.free += deletedBytes;
        result.state = { deletedFiles, deletedBytes, skipped: this.temp.inUse, truncated: false };
        break;
      }
      case 'action-power-plan.ps1': {
        const failed = (kind: string, message: string): ChangeOutcome => ({ kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind, message } });
        if (mode === 'apply') {
          if (this.quirks.has('plan-script-fails')) return failed('command-failed', 'powercfg terminou com o codigo 1');
          if (this.argAfter(args, '-ExpectedGuid') !== this.plan.active) return failed('scheme-changed', 'O plano de energia ativo mudou desde a leitura.');
          result.commands = ['powercfg.exe /setactive SCHEME_BALANCED'];
          if (!this.quirks.has('plan-no-effect')) this.plan.active = BALANCED;
        } else if (mode === 'revert') {
          if (this.quirks.has('revert-fails')) return failed('command-failed', 'revert falhou');
          const previous = this.argAfter(args, '-PreviousGuid') ?? '';
          if (!this.existingPlans.has(previous)) return failed('scheme-missing', 'O plano anterior nao existe mais.');
          this.plan.active = previous;
          result.commands = ['powercfg.exe /setactive ' + previous];
        }
        break;
      }
      case 'action-power-high-performance.ps1': {
        const failed = (kind: string, message: string): ChangeOutcome => ({ kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind, message } });
        if (mode === 'apply') {
          if (this.argAfter(args, '-ExpectedGuid') !== this.plan.active) return failed('scheme-changed', 'O plano de energia ativo mudou desde a leitura.');
          if (!this.highExists) return failed('no-high-plan', 'O plano Alto desempenho nao existe neste Windows.');
          result.commands = ['powercfg.exe /setactive SCHEME_MIN'];
          if (!this.quirks.has('high-no-effect')) this.plan.active = HIGH;
        } else if (mode === 'revert') {
          if (this.quirks.has('revert-fails')) return failed('command-failed', 'revert falhou');
          const previous = this.argAfter(args, '-PreviousGuid') ?? '';
          if (!this.existingPlans.has(previous)) return failed('scheme-missing', 'O plano anterior nao existe mais.');
          this.plan.active = previous;
          result.commands = ['powercfg.exe /setactive ' + previous];
        }
        break;
      }
      case 'action-game-mode.ps1': {
        const failed = (kind: string, message: string): ChangeOutcome => ({ kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind, message } });
        if (mode === 'apply') {
          if (Number(this.argAfter(args, '-ExpectedValue')) !== this.gameMode) return failed('value-changed', 'O valor do Modo de Jogo mudou desde a leitura.');
          result.commands = ['Set-ItemProperty -LiteralPath HKCU:\\Software\\Microsoft\\GameBar -Name AutoGameModeEnabled -Value 1 -Type DWord'];
          if (!this.quirks.has('gamemode-no-effect')) this.gameMode = 1;
        } else if (mode === 'revert') {
          if (this.quirks.has('revert-fails')) return failed('command-failed', 'revert falhou');
          this.gameMode = Number(this.argAfter(args, '-PreviousValue'));
        }
        break;
      }
      case 'action-empty-recycle-bin.ps1': {
        const failed = (kind: string, message: string): ChangeOutcome => ({ kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind, message } });
        if (Number(this.argAfter(args, '-ExpectedItems')) !== this.bin.items) return failed('content-changed', 'O conteudo da Lixeira mudou desde a leitura; nada foi apagado.');
        result.commands = ['Clear-RecycleBin -Force'];
        if (!this.quirks.has('bin-no-effect')) this.bin = { available: true, items: 0, bytes: 0 };
        result.state = this.stateFor(script);
        break;
      }
      case 'action-services.ps1': {
        const failed = (kind: string, message: string): ChangeOutcome => ({ kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind, message } });
        const group = (this.argAfter(args, '-Group') ?? 'telemetry') as ServiceGroupId;
        const allowed = new Set(servicesOf(group).map((d) => d.name));
        if (mode === 'apply') {
          if (this.quirks.has('services-script-fails')) return failed('error', 'Acesso negado.');
          const pairs = (this.argAfter(args, '-Expect') ?? '').split(/[,_]/).map((p) => p.split(':'));
          if (pairs.some((p) => !allowed.has(p[0] ?? ''))) return failed('service-not-allowed', 'O pedido cita um servico fora da lista do Mago; nada foi alterado.');
          if (pairs.some((p) => this.services[p[0] ?? '']?.startType !== p[1])) return failed('state-changed', 'O tipo de inicio de um servico mudou desde a leitura; nada foi alterado.');
          result.commands = pairs.flatMap((p) => [`Set-Service -Name ${p[0]} -StartupType Disabled`, ...(this.services[p[0] ?? '']?.status === 'Running' ? [`Stop-Service -Name ${p[0]} -Force`] : [])]);
          if (!this.quirks.has('services-no-effect')) {
            for (const p of pairs) {
              const sv = this.services[p[0] ?? ''];
              if (sv) {
                sv.startType = 'Disabled';
                sv.status = 'Stopped';
              }
            }
          }
        } else if (mode === 'revert') {
          if (this.quirks.has('revert-fails')) return failed('command-failed', 'revert falhou');
          const pairs = (this.argAfter(args, '-Restore') ?? '').split(/[,_]/).map((p) => p.split(':'));
          if (pairs.some((p) => !allowed.has(p[0] ?? ''))) return failed('service-not-allowed', 'O pedido cita um servico fora da lista do Mago; nada foi alterado.');
          for (const p of pairs) {
            const sv = this.services[p[0] ?? ''];
            if (sv) {
              sv.startType = p[1] ?? null;
              if (p[2] === '1') sv.status = 'Running';
            }
          }
          result.commands = pairs.map((p) => `Set-Service -Name ${p[0]} -StartupType ${p[1] === 'Auto' ? 'Automatic' : 'Manual'}`);
        }
        result.state = this.servicesState(group);
        break;
      }
      case 'action-mouse-accel.ps1': {
        const failed = (kind: string, message: string): ChangeOutcome => ({ kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind, message } });
        if (this.quirks.has('mouse-script-fails')) return failed('command-failed', 'O Windows recusou a alteracao dos valores do mouse.');
        if (mode === 'apply') {
          if (Number(this.argAfter(args, '-ExpectedLevel')) !== this.mouse.level) return failed('state-changed', 'O nivel de aceleracao do mouse mudou desde a leitura; nada foi alterado.');
          result.commands = ['SystemParametersInfo(SPI_SETMOUSE, 0, { limiar 1, limiar 2, nivel de aceleracao }, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)'];
          if (!this.quirks.has('mouse-no-effect')) this.mouse.level = 0;
        } else if (mode === 'revert') {
          if (this.quirks.has('revert-fails')) return failed('command-failed', 'revert falhou');
          result.commands = ['SystemParametersInfo(SPI_SETMOUSE, 0, { limiar 1, limiar 2, nivel de aceleracao }, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)'];
          this.mouse = {
            threshold1: Number(this.argAfter(args, '-PreviousThreshold1')),
            threshold2: Number(this.argAfter(args, '-PreviousThreshold2')),
            level: Number(this.argAfter(args, '-PreviousLevel'))
          };
        }
        result.state = this.stateFor(script);
        break;
      }
      case 'action-usb-suspend.ps1': {
        const failed = (kind: string, message: string): ChangeOutcome => ({ kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind, message } });
        if (this.quirks.has('usb-script-fails')) return failed('command-failed', 'powercfg terminou com o codigo 1');
        const scheme = this.argAfter(args, '-SchemeGuid') ?? '';
        if (mode === 'apply') {
          if (scheme !== this.power.guid) return failed('scheme-changed', 'O plano de energia ativo mudou desde a leitura; nada foi alterado.');
          result.commands = [`powercfg.exe /setacvalueindex ${scheme} 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0`, `powercfg.exe /setactive ${scheme}`];
          if (!this.quirks.has('usb-no-effect')) this.usb.value = 0;
        } else if (mode === 'revert') {
          if (this.quirks.has('revert-fails')) return failed('command-failed', 'revert falhou');
          this.usb.value = Number(this.argAfter(args, '-PreviousValue'));
          result.commands = [`powercfg.exe /setacvalueindex ${scheme} 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 ${this.usb.value}`, `powercfg.exe /setactive ${scheme}`];
        }
        result.state = this.stateFor(script);
        break;
      }
      case 'action-visual-effects.ps1': {
        // Mesmo contrato do script real: em "apply", cada efeito pedido tem que estar LIGADO agora, senão nada muda.
        const failed = (kind: string, message: string): ChangeOutcome => ({ kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind, message } });
        const ids = parseVisualList(this.argAfter(args, mode === 'revert' ? '-Restore' : '-Disable'));
        if (!ids) return failed('missing-list', 'A lista de efeitos (-Disable ou -Restore) e obrigatoria.');
        if (this.quirks.has('visual-script-fails')) return failed('command-failed', 'O Windows recusou a alteracao de um dos efeitos visuais.');
        if (mode === 'apply') {
          if (ids.some((id) => this.effects[id] !== true)) return failed('state-changed', 'O estado de um dos efeitos mudou desde a leitura; nada foi alterado.');
          result.commands = ids.map((id) => effectCall(id, false));
          if (!this.quirks.has('visual-no-effect')) for (const id of ids) this.effects[id] = false;
        } else if (mode === 'revert') {
          if (this.quirks.has('revert-fails')) return failed('command-failed', 'revert falhou');
          result.commands = ids.map((id) => effectCall(id, true));
          for (const id of ids) this.effects[id] = true;
        }
        result.state = this.stateFor(script);
        break;
      }
      case 'action-wallpaper.ps1': {
        if (mode === 'apply') {
          if (!this.wallpaper.imageReady) return { kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind: 'missing-image', message: 'A imagem do Mago nao foi encontrada.' } };
          result.commands = ['IDesktopWallpaper.SetPosition(DWPOS_FILL)', 'IDesktopWallpaper.SetWallpaper(todos os monitores, mago-wallpaper.jpg)'];
          this.wallpaper = { ...this.wallpaper, path: FAKE_MAGO_WALLPAPER, position: 4 };
        } else if (mode === 'revert') {
          if (this.quirks.has('revert-fails')) return { kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind: 'command-failed', message: 'revert falhou' } };
          const hex = this.argAfter(args, '-RestoreHex') ?? '';
          const prev = JSON.parse(Buffer.from(hex, 'hex').toString('utf8')) as { position: number | null; monitors: Array<{ monitor: string; wallpaper: string }> };
          this.wallpaper = { ...this.wallpaper, path: prev.monitors[0]?.wallpaper ?? '', position: prev.position ?? this.wallpaper.position };
          result.commands = ['IDesktopWallpaper.SetWallpaper(todos os monitores, papel de parede anterior)'];
        }
        result.state = this.stateFor(script);
        break;
      }
      case 'action-restore-point.ps1': {
        if (this.quirks.has('restore-fails')) {
          return { kind: 'done', elevated: options.elevate, result: { ...result, ok: false, kind: 'error', message: 'falha ao criar o ponto' } };
        }
        if (this.quirks.has('restore-no-op')) {
          result.created = false;
          result.state = this.stateFor(script);
          break;
        }
        const latest = this.restorePoints.at(-1);
        const recent = latest !== undefined && this.clock - Date.parse(latest.createdAt) < 86_400_000;
        let created = false;
        if (!recent) {
          this.restorePoints.push({ sequence: (latest?.sequence ?? 0) + 1, createdAt: new Date(this.clock).toISOString() });
          created = true;
        }
        result.created = created;
        result.state = this.stateFor(script);
        break;
      }
      default:
        throw new Error('script desconhecido no teste: ' + script);
    }
    return { kind: 'done', elevated: options.elevate, result };
  }
}
