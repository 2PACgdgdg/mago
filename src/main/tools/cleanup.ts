import {
  TEMP_TARGETS,
  type DeviceRemoveInput,
  type DeviceRemoveResult,
  type DeviceScan,
  type GhostDevice,
  type InstalledProgram,
  type Leftover,
  type LeftoversCleanInput,
  type LeftoversCleanResult,
  type ProgramKeyInput,
  type TempCleanInput,
  type TempCleanResult,
  type TempScan,
  type TempTargetId,
  type TempTargetState,
  type UninstallStart
} from '@shared/cleanup';
import { fail, ok, type Result } from '@shared/result';
import { failureText } from '../actions/script-result';
import type { StepRunner } from '../actions/step-runner';
import { ScriptError } from '../scan/runner';

/**
 * LIMPEZA (processo principal): as três ferramentas da pasta "cleaners". O que altera o Windows passa pelo StepRunner, que
 * pede administrador só quando o próprio passo exige e confere o hash do script antes de rodar.
 */

const TEMP_SCRIPT = 'extreme-clean.ps1' as const;
const DEVICES_SCRIPT = 'tool-devices.ps1' as const;
const PROGRAMS_SCRIPT = 'tool-programs.ps1' as const;
const RESTORE_SCRIPT = 'action-restore-point.ps1' as const;
/** Teto de chaves por chamada elevada (a linha de comando do Windows tem limite). */
const KEYS_PER_CALL = 60;

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const rows = (v: unknown): Raw[] => (Array.isArray(v) ? (v.filter((x) => typeof x === 'object' && x !== null) as Raw[]) : []);
/** Texto livre (nome, editora, pasta) vai para a linha de comando só em hexadecimal UTF-8: nada ali é interpretado. */
export const toHex = (text: string): string => Buffer.from(text, 'utf8').toString('hex');
const HEX16 = /^[0-9a-f]{16}$/;

function errText(error: unknown, fallback: string): string {
  return error instanceof ScriptError ? error.message : error instanceof Error ? error.message : fallback;
}

export interface CleanupDeps {
  steps: StepRunner;
}

export class CleanupService {
  private busy = false;
  /** Última lista de programas: o nome, a editora e a pasta de cada chave (a interface só manda a chave). */
  private programs = new Map<string, InstalledProgram>();

  constructor(private readonly deps: CleanupDeps) {}

  /* ───────── temporários ───────── */

  async tempScan(): Promise<Result<TempScan>> {
    try {
      const r = await this.deps.steps.read(TEMP_SCRIPT, ['-Mode', 'check']);
      if (!r.ok) return fail('INTERNAL', failureText(r));
      const got = rows(r.state?.['targets']);
      const targets: TempTargetState[] = TEMP_TARGETS.map((t) => {
        const row = got.find((x) => x['id'] === t.id);
        const skipped = row && row['status'] !== 'ok' ? (str(row['reason']) ?? 'não pôde ser lido') : row ? null : 'não pôde ser lido';
        return { id: t.id, label: t.label, files: num(row?.['files']), bytes: num(row?.['bytes']), skipped };
      });
      return ok({ targets, isElevated: r.isElevated ?? null });
    } catch (error) {
      return fail('INTERNAL', errText(error, 'Não foi possível medir os temporários.'));
    }
  }

  async tempClean(input: TempCleanInput): Promise<Result<TempCleanResult>> {
    if (this.busy) return fail('BUSY', 'Outra limpeza está em andamento.');
    this.busy = true;
    try {
      const ids = [...new Set(input.targets)];
      const needsAdmin = ids.some((id) => TEMP_TARGETS.find((t) => t.id === id)?.needsAdmin);
      const check = await this.deps.steps.read(TEMP_SCRIPT, ['-Mode', 'check']);
      const elevate = needsAdmin && check.isElevated !== true;
      const outcome = await this.deps.steps.change(TEMP_SCRIPT, ['-Mode', 'apply', '-Targets', ids.join('_')], { elevate });
      if (outcome.kind === 'declined') return ok({ targets: [], freedBytes: 0, recycleEmptied: null, declined: true });
      if (outcome.kind !== 'done') return fail('INTERNAL', outcome.kind === 'failed' ? outcome.message : 'Cancelado.');
      if (!outcome.result.ok) return fail('INTERNAL', failureText(outcome.result));
      const got = rows(outcome.result.state?.['targets']);
      const targets: TempCleanResult['targets'] = [];
      let freed = 0;
      let recycle: boolean | null = null;
      for (const row of got) {
        const id = row['id'] as TempTargetId;
        if (id === 'recycle-bin') {
          recycle = row['emptied'] === true ? true : row['emptied'] === false ? false : null;
          continue;
        }
        const t = TEMP_TARGETS.find((x) => x.id === id);
        if (!t || !ids.includes(id)) continue;
        const bytes = num(row['deletedBytes']) ?? 0;
        freed += bytes;
        targets.push({ id, label: t.label, deletedFiles: num(row['deletedFiles']) ?? 0, deletedBytes: bytes, skipped: num(row['skipped']) ?? 0 });
      }
      if (ids.includes('recycle-bin')) {
        const bin = rows(check.state?.['targets']).find((x) => x['id'] === 'recycle-bin');
        if (recycle) freed += num(bin?.['bytes']) ?? 0;
      }
      return ok({ targets, freedBytes: freed, recycleEmptied: recycle, declined: false });
    } catch (error) {
      return fail('INTERNAL', errText(error, 'Não foi possível limpar.'));
    } finally {
      this.busy = false;
    }
  }

  /* ───────── dispositivos ───────── */

  async deviceScan(): Promise<Result<DeviceScan>> {
    try {
      const r = await this.deps.steps.read(DEVICES_SCRIPT, ['-Mode', 'check']);
      if (!r.ok) return fail('INTERNAL', failureText(r));
      const devices: GhostDevice[] = rows(r.state?.['devices'])
        .filter((d) => typeof d['key'] === 'string' && HEX16.test(d['key'] as string))
        .map((d) => ({
          key: d['key'] as string,
          name: str(d['name']) ?? 'Dispositivo sem nome',
          className: str(d['class']) ?? '',
          enumerator: str(d['enumerator']) ?? '',
          instanceId: str(d['instanceId']) ?? '',
          lastSeen: str(d['lastSeen'])
        }))
        .sort((a, b) => a.className.localeCompare(b.className) || a.name.localeCompare(b.name));
      return ok({ devices, canRemove: r.state?.['canRemove'] === true, isElevated: r.isElevated ?? null });
    } catch (error) {
      return fail('INTERNAL', errText(error, 'Não foi possível listar os dispositivos.'));
    }
  }

  async deviceRemove(input: DeviceRemoveInput): Promise<Result<DeviceRemoveResult>> {
    if (this.busy) return fail('BUSY', 'Outra limpeza está em andamento.');
    if (!input.all && input.keys.length === 0) return fail('VALIDATION', 'Escolha ao menos um dispositivo.');
    this.busy = true;
    try {
      const check = await this.deps.steps.read(DEVICES_SCRIPT, ['-Mode', 'check']);
      if (check.state?.['canRemove'] !== true) return fail('VALIDATION', 'Remover dispositivos exige o Windows 10 versão 2004 ou mais novo.');
      const elevate = check.isElevated !== true;
      if (input.restorePoint) await this.tryRestorePoint(elevate);
      const batches: string[][] = input.all ? [[]] : chunk([...new Set(input.keys)], KEYS_PER_CALL);
      let removed = 0;
      let failed = 0;
      let remaining = 0;
      for (const keys of batches) {
        const args = input.all ? ['-Mode', 'remove', '-All'] : ['-Mode', 'remove', '-Keys', keys.join('_')];
        const outcome = await this.deps.steps.change(DEVICES_SCRIPT, args, { elevate });
        if (outcome.kind === 'declined') return ok({ removed, failed, remaining, declined: true });
        if (outcome.kind !== 'done') return fail('INTERNAL', outcome.kind === 'failed' ? outcome.message : 'Cancelado.');
        if (!outcome.result.ok) return fail('INTERNAL', failureText(outcome.result));
        for (const row of rows(outcome.result.state?.['results'])) {
          if (row['removed'] === true) removed++;
          else failed++;
        }
        remaining = Array.isArray(outcome.result.state?.['remainingKeys']) ? (outcome.result.state['remainingKeys'] as unknown[]).length : remaining;
      }
      return ok({ removed, failed, remaining, declined: false });
    } catch (error) {
      return fail('INTERNAL', errText(error, 'Não foi possível remover os dispositivos.'));
    } finally {
      this.busy = false;
    }
  }

  /* ───────── programas ───────── */

  async programList(): Promise<Result<InstalledProgram[]>> {
    try {
      const r = await this.deps.steps.read(PROGRAMS_SCRIPT, ['-Mode', 'check']);
      if (!r.ok) return fail('INTERNAL', failureText(r));
      const list: InstalledProgram[] = rows(r.state?.['programs'])
        .filter((p) => typeof p['key'] === 'string' && HEX16.test(p['key'] as string) && str(p['name']))
        .map((p) => ({
          key: p['key'] as string,
          kind: p['kind'] === 'msi' ? 'msi' : p['kind'] === 'store' ? 'store' : 'exe',
          name: str(p['name'])!,
          publisher: str(p['publisher']),
          version: str(p['version']),
          installed: str(p['installed']),
          sizeKB: num(p['sizeKB']),
          location: str(p['location']),
          scope: p['scope'] === 'user' ? 'user' : 'machine',
          broken: p['broken'] === true
        }));
      // mesmo nome repetido (ex.: x64 e x86 de um redistribuível): ambos ficam, cada um com a sua chave
      list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
      this.programs = new Map(list.map((p) => [p.key, p]));
      return ok(list);
    } catch (error) {
      return fail('INTERNAL', errText(error, 'Não foi possível listar os programas.'));
    }
  }

  /** Abre o desinstalador oficial (ou remove o app da Store). */
  async uninstall(input: ProgramKeyInput): Promise<Result<UninstallStart>> {
    const p = this.programs.get(input.key);
    if (!p) return fail('VALIDATION', 'Atualize a lista de programas e tente de novo.');
    if (p.broken) return fail('VALIDATION', 'O desinstalador deste programa não existe mais. Use "Forçar remoção".');
    try {
      const outcome = await this.deps.steps.change(PROGRAMS_SCRIPT, ['-Mode', 'uninstall', '-Key', input.key], { elevate: false });
      if (outcome.kind !== 'done') return fail('INTERNAL', outcome.kind === 'failed' ? outcome.message : 'Cancelado.');
      if (!outcome.result.ok) {
        if (outcome.result.kind === 'declined') return fail('VALIDATION', 'Você recusou a permissão do desinstalador.');
        return fail('INTERNAL', failureText(outcome.result));
      }
      return ok({ launched: outcome.result.state?.['launched'] === true, removed: outcome.result.state?.['removed'] === true });
    } catch (error) {
      return fail('INTERNAL', errText(error, 'Não foi possível abrir o desinstalador.'));
    }
  }

  /** O programa ainda está instalado? (a interface pergunta enquanto o desinstalador roda) */
  async programStatus(input: ProgramKeyInput): Promise<Result<{ installed: boolean }>> {
    try {
      const outcome = await this.deps.steps.change(PROGRAMS_SCRIPT, ['-Mode', 'status', '-Key', input.key], { elevate: false });
      if (outcome.kind !== 'done' || !outcome.result.ok) return fail('INTERNAL', 'Não foi possível conferir o programa.');
      return ok({ installed: outcome.result.state?.['installed'] === true });
    } catch (error) {
      return fail('INTERNAL', errText(error, 'Não foi possível conferir o programa.'));
    }
  }

  /** Sobras do programa (somente leitura). Depois de desinstalar, ou para um programa "quebrado". */
  async leftovers(input: ProgramKeyInput): Promise<Result<Leftover[]>> {
    const p = this.programs.get(input.key);
    if (!p) return fail('VALIDATION', 'Atualize a lista de programas e tente de novo.');
    if (p.kind === 'store') return ok([]);
    try {
      const outcome = await this.deps.steps.change(PROGRAMS_SCRIPT, ['-Mode', 'leftovers', ...this.programArgs(p)], { elevate: false });
      if (outcome.kind !== 'done') return fail('INTERNAL', outcome.kind === 'failed' ? outcome.message : 'Cancelado.');
      if (!outcome.result.ok) return fail('INTERNAL', failureText(outcome.result));
      return ok(parseLeftovers(outcome.result.state?.['leftovers']));
    } catch (error) {
      return fail('INTERNAL', errText(error, 'Não foi possível procurar as sobras.'));
    }
  }

  /** Remove as sobras escolhidas: pastas para a Lixeira, chaves com backup .reg. Pede administrador se alguma for da máquina. */
  async cleanLeftovers(input: LeftoversCleanInput): Promise<Result<LeftoversCleanResult>> {
    const p = this.programs.get(input.key);
    if (!p) return fail('VALIDATION', 'Atualize a lista de programas e tente de novo.');
    if (this.busy) return fail('BUSY', 'Outra limpeza está em andamento.');
    this.busy = true;
    try {
      const scan = await this.deps.steps.change(PROGRAMS_SCRIPT, ['-Mode', 'leftovers', ...this.programArgs(p)], { elevate: false });
      if (scan.kind !== 'done' || !scan.result.ok) return fail('INTERNAL', 'Não foi possível conferir as sobras de novo.');
      const all = parseLeftovers(scan.result.state?.['leftovers']);
      const chosen = all.filter((l) => input.keys.includes(l.key));
      if (chosen.length === 0) return fail('VALIDATION', 'As sobras escolhidas não existem mais.');
      const elevate = chosen.some((l) => l.machine) && scan.result.isElevated !== true;
      const outcome = await this.deps.steps.change(PROGRAMS_SCRIPT, ['-Mode', 'clean', ...this.programArgs(p), '-Keys', chosen.map((l) => l.key).join('_')], { elevate });
      if (outcome.kind === 'declined') return ok({ removed: 0, failed: [], declined: true });
      if (outcome.kind !== 'done') return fail('INTERNAL', outcome.kind === 'failed' ? outcome.message : 'Cancelado.');
      if (!outcome.result.ok) return fail('INTERNAL', failureText(outcome.result));
      let removed = 0;
      const failed: LeftoversCleanResult['failed'] = [];
      for (const row of rows(outcome.result.state?.['results'])) {
        if (row['removed'] === true) removed++;
        else failed.push({ path: chosen.find((l) => l.key === row['key'])?.path ?? '?', note: str(row['note']) ?? 'não foi removida' });
      }
      return ok({ removed, failed, declined: false });
    } catch (error) {
      return fail('INTERNAL', errText(error, 'Não foi possível remover as sobras.'));
    } finally {
      this.busy = false;
    }
  }

  /** Argumentos do programa para o script: nome/editora/pasta em hexadecimal (nunca texto livre) e a chave da entrada. */
  private programArgs(p: InstalledProgram): string[] {
    const args = ['-Key', p.key, '-NameHex', toHex(p.name)];
    if (p.publisher && p.publisher.length >= 3) args.push('-PublisherHex', toHex(p.publisher));
    if (p.location && p.location.length >= 3) args.push('-LocationHex', toHex(p.location));
    return args;
  }

  private async tryRestorePoint(elevate: boolean): Promise<void> {
    try {
      await this.deps.steps.change(RESTORE_SCRIPT, ['-Mode', 'apply'], { elevate });
    } catch {
      /* o ponto de restauração é um complemento: sem ele a limpeza de dispositivos segue (eles voltam ao reconectar) */
    }
  }
}

function parseLeftovers(v: unknown): Leftover[] {
  return rows(v)
    .filter((l) => typeof l['key'] === 'string' && HEX16.test(l['key'] as string) && str(l['path']))
    .map((l) => ({
      key: l['key'] as string,
      kind: l['kind'] === 'registry' ? 'registry' : l['kind'] === 'entry' ? 'entry' : 'folder',
      path: str(l['path'])!,
      bytes: num(l['bytes']),
      tooBig: l['tooBig'] === true,
      machine: l['machine'] === true
    }));
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export interface CleanupApi {
  tempScan(): Promise<Result<TempScan>>;
  tempClean(input: TempCleanInput): Promise<Result<TempCleanResult>>;
  deviceScan(): Promise<Result<DeviceScan>>;
  deviceRemove(input: DeviceRemoveInput): Promise<Result<DeviceRemoveResult>>;
  programList(): Promise<Result<InstalledProgram[]>>;
  uninstall(input: ProgramKeyInput): Promise<Result<UninstallStart>>;
  programStatus(input: ProgramKeyInput): Promise<Result<{ installed: boolean }>>;
  leftovers(input: ProgramKeyInput): Promise<Result<Leftover[]>>;
  cleanLeftovers(input: LeftoversCleanInput): Promise<Result<LeftoversCleanResult>>;
}

CleanupService satisfies new (deps: CleanupDeps) => CleanupApi;
