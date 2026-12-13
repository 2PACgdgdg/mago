import {
  EXTREME_TWEAKS,
  EXTREME_TOGGLE_LABEL,
  PLAYBOOK_DOWNLOADS,
  REVIOS_OPTION_NAMES,
  confirmPhraseMatches,
  getDownload,
  type ExtremeApplyTweaksInput,
  type ExtremeDownloadState,
  type ExtremeRecipe,
  type ExtremeReviosInput,
  type ExtremeRevertInput,
  type ExtremeState,
  type ExtremeToggleState,
  type ExtremeTweakState,
  type PinnedDownload
} from '@shared/extreme';
import { fail, ok, type Result } from '@shared/result';
import { ScriptError } from '../scan/runner';
import { failureText, parseScriptResult } from '../actions/script-result';
import type { StepRunner } from '../actions/step-runner';
import { ADMIN_ONLY, buildName, checkSelection, choosePlaybook, planRecipe, reviosCliOptions, type PlaybookVersion } from '@shared/extreme-recipe';
import type { DownloadOutcome } from './download';
import { ameCliArgs, ameCliPath, assembleRevios2610, buildAmePlan, unpackPlaybookArgs, unzipCliArgs, type AmePlan } from './amelioration';
import { parseFacts } from './facts';

/** Quem está pedindo: o administrador (dono) libera a receita exata e os ajustes que o Mago não aplica em outros PCs. */
export interface ExtremeContext {
  admin: boolean;
}
import {
  TWEAK_IDS,
  isApplied,
  isRegistryTweak,
  parseTweakValues,
  tweakApplyArgs,
  tweakRevertArgs,
  tweakUndoData,
  verifyTweakApplied,
  type TweakId
} from './tweaks';

/**
 * Serviço do Modo Extremo (Etapa 5). Amarra as partes da receita Mago Tweaks, com um aviso forte e
 * uma frase digitada na frente. Fica SEPARADO do executor normal de propósito: aqui é irreversível no todo,
 * roda código de terceiros (ReviOS/AME) com o maior privilégio do Windows, remove o antivírus e exige reinícios.
 *
 * O que este serviço consegue fazer e CONFERIR sozinho (e os testes cobrem): baixar com hash, extrair, ler as
 * quatro chaves da Segurança do Windows, e aplicar/desfazer os cinco ajustes de registro e a limpeza (o mesmo
 * ciclo do executor: ler → pular se já está → aplicar → conferir por nova leitura → guardar o desfazer).
 *
 * O que SÓ roda num PC comum (não dá para testar aqui, onde o ReviOS já está aplicado): disparar o AME, que
 * prepara o sistema e reinicia por conta própria. O `launchAmelioration` monta e abre esse processo; a parte de
 * retomar após o reinício é do próprio AME.
 */

export type ExtractFn = (sevenZipPath: string, args: readonly string[], signal?: AbortSignal) => Promise<{ ok: boolean; code: number; message: string }>;
export type DownloadOneFn = (spec: PinnedDownload, destDir: string, onProgress: (bytes: number) => void, signal?: AbortSignal) => Promise<DownloadOutcome>;
export type LaunchConsoleFn = (exePath: string, args: readonly string[]) => Promise<{ launched: boolean; message: string }>;

export interface ExtremeServiceDeps {
  steps: StepRunner;
  downloadOne: DownloadOneFn;
  extract: ExtractFn;
  launchConsole: LaunchConsoleFn;
  /** Monta o ReviOS 26.10 a partir do código-fonte (os testes injetam um falso). */
  assemble?: typeof assembleRevios2610;
  /** Pasta onde os 3 arquivos baixados ficam. */
  downloadsDir: string;
  /** Pasta de trabalho onde o CLI e o playbook são extraídos. */
  workDir: string;
  emit: (state: ExtremeState) => void;
  now?: () => number;
}

const RESTORE_SCRIPT = 'action-restore-point.ps1' as const;
const DEFENDER_SCRIPT = 'extreme-defender.ps1' as const;
const TWEAKS_SCRIPT = 'extreme-tweaks.ps1' as const;
const CLEAN_SCRIPT = 'extreme-clean.ps1' as const;
const FACTS_SCRIPT = 'extreme-facts.ps1' as const;

export class ExtremeService {
  private busy = false;
  private readonly undo = new Map<string, { restore: string }>();
  private readonly state: ExtremeState;

  constructor(private readonly deps: ExtremeServiceDeps) {
    this.state = {
      phase: 'intro',
      isElevated: null,
      downloads: getInitialDownloads('26.04'),
      defenderPresent: null,
      toggles: initialToggles(),
      tweaks: EXTREME_TWEAKS.map((t) => ({ id: t.id, label: t.label, status: 'pending', detail: '', canRevert: false, irreversible: !t.reversible })),
      note: null,
      busy: false,
      recipe: null,
      facts: null,
      playbook: null
    };
  }

  /**
   * Lê (somente leitura) o que muda a receita adaptada deste PC (notebook, navegadores, OneDrive, Xbox, Teams, monitores, RAM,
   * NVIDIA) e a versão do Windows, que decide qual ReviOS usar: o 26.04 até o 25H2, o 26.10 no 26H1/26H2.
   */
  async refreshFacts(): Promise<Result<ExtremeState>> {
    try {
      const result = await this.deps.steps.read(FACTS_SCRIPT, ['-Mode', 'check']);
      if (!result.ok || !result.state) return fail('INTERNAL', failureText(result));
      const facts = parseFacts(result.state);
      if (!facts) return fail('INTERNAL', 'Não foi possível ler este PC.');
      this.state.facts = facts;
      this.setPlaybook(choosePlaybook(facts.build));
      this.emit();
      return ok(this.snapshot());
    } catch (error) {
      return fail('INTERNAL', error instanceof ScriptError ? error.message : 'Não foi possível ler este PC.');
    }
  }

  private setPlaybook(version: PlaybookVersion | null): void {
    this.state.playbook = version;
    const wanted = getInitialDownloads(version ?? '26.04');
    // mantém o andamento dos arquivos que continuam na lista (AME e 7za são comuns às duas versões)
    this.state.downloads = wanted.map((w) => this.state.downloads.find((d) => d.id === w.id) ?? w);
  }

  /**
   * Confere um pedido do ReviOS contra a receita deste PC: a receita exata só para administrador, nenhum item travado mudado,
   * e um Windows que o ReviOS aceite. Devolve as opções exatas para o AME (com "enable-" onde o "disable-" não foi escolhido).
   */
  private reviosRequest(input: ExtremeReviosInput, ctx: ExtremeContext): Result<{ options: string[]; version: PlaybookVersion }> {
    if (input.mode === 'exact' && !ctx.admin) return fail('FORBIDDEN', 'A receita exata do Mago Tweaks é só para o administrador.');
    const facts = this.state.facts;
    if (!facts) return fail('VALIDATION', 'O Mago ainda não leu este PC. Abra a tela de novo e espere a leitura terminar.');
    const plan = planRecipe(facts, input.mode, ctx.admin);
    if (!plan.playbook) return fail('VALIDATION', `${buildName(facts.build)}: nenhum ReviOS conferido pelo Mago aceita esta versão do Windows.`);
    const chosen = input.mode === 'exact' ? [...REVIOS_OPTION_NAMES] : input.options;
    const problem = checkSelection(plan, 'revios', chosen);
    if (problem) return fail(input.mode === 'exact' ? 'VALIDATION' : 'FORBIDDEN', problem);
    return ok({ options: reviosCliOptions(chosen), version: plan.playbook });
  }

  /**
   * Lê (somente leitura) se a receita Mago Tweaks está valendo NESTE PC: o ReviOS registrado pelo AME (versão e se as opções
   * são idênticas às da receita) e cada ajuste de registro. Ajustes que já valem aparecem como aplicados; os que saíram, como
   * pendentes, para a pessoa reaplicar.
   */
  async refreshRecipe(): Promise<Result<ExtremeState>> {
    try {
      const def = await this.deps.steps.read(DEFENDER_SCRIPT, ['-Mode', 'check']);
      let revios: ExtremeRecipe['revios'] = null;
      const books = Array.isArray(def.state?.['playbooks']) ? (def.state['playbooks'] as Array<Record<string, unknown>>) : [];
      const revi = books.find((b) => /revi/i.test(String(b['name'] ?? '')));
      if (revi) {
        const options = (Array.isArray(revi['options']) ? (revi['options'] as unknown[]) : []).map(String);
        const want = new Set(REVIOS_OPTION_NAMES);
        const identical = options.length === want.size && options.every((o) => want.has(o));
        revios = { version: String(revi['version'] ?? '?'), options: options.length, identical };
      }
      const missing: string[] = [];
      let applied = 0;
      for (const id of TWEAK_IDS) {
        const read = await this.readTweak(id);
        const values = read ? parseTweakValues(read.state) : null;
        const entry = this.tweakState(id);
        if (values && values.length > 0 && isApplied(id, values)) {
          applied++;
          if (entry && (entry.status === 'pending' || entry.status === 'reverted' || entry.status === 'simulated')) {
            entry.status = 'done';
            entry.detail = 'Aplicado neste PC.';
          }
          // Aplicado antes do Mago (sem valor anterior guardado): o Desfazer volta ao PADRÃO do Windows.
          if (entry && !this.undo.has(id)) {
            const restore = windowsDefault(id, values.length);
            if (restore) {
              this.undo.set(id, { restore });
              entry.canRevert = true;
              entry.detail = 'Aplicado neste PC. Desfazer volta ao padrão do Windows.';
            }
          }
        } else {
          missing.push(id);
          if (entry && entry.status === 'done') {
            entry.status = 'pending';
            entry.canRevert = false;
          }
          if (entry && entry.status === 'pending') entry.detail = values && values.length === 0 ? 'Não se aplica a este PC.' : 'Não está aplicado neste PC.';
        }
      }
      this.state.recipe = { revios, tweaksApplied: applied, tweaksTotal: TWEAK_IDS.length, missing, checkedAt: (this.deps.now ?? Date.now)() };
      this.emit();
      return ok(this.snapshot());
    } catch (error) {
      return fail('INTERNAL', error instanceof ScriptError ? error.message : 'Não foi possível ler a receita neste PC.');
    }
  }

  status(): ExtremeState {
    return this.snapshot();
  }

  /** Lê (somente leitura) as quatro chaves da Segurança do Windows, a elevação e se há Defender ativo. */
  async refreshToggles(): Promise<Result<ExtremeState>> {
    try {
      const result = await this.deps.steps.read(DEFENDER_SCRIPT, ['-Mode', 'check']);
      if (!result.ok || !result.state) return fail('INTERNAL', failureText(result));
      this.state.isElevated = result.isElevated === true;
      this.state.defenderPresent = result.state['defenderPresent'] === true;
      const toggles = Array.isArray(result.state['toggles']) ? (result.state['toggles'] as unknown[]) : [];
      this.state.toggles = this.state.toggles.map((t) => {
        const row = toggles.find((r) => typeof r === 'object' && r !== null && (r as Record<string, unknown>)['id'] === t.id) as Record<string, unknown> | undefined;
        return { ...t, on: row ? row['on'] === true : t.on };
      });
      return ok(this.snapshot());
    } catch (error) {
      return fail('INTERNAL', error instanceof ScriptError ? error.message : 'Não foi possível ler a Segurança do Windows.');
    }
  }

  /** Baixa os arquivos fixados da versão do ReviOS deste Windows, conferindo tamanho e hash. */
  async download(signal: AbortSignal): Promise<Result<ExtremeState>> {
    if (this.busy) return fail('BUSY', 'Já existe uma operação do Modo Extremo em andamento.');
    this.busy = true;
    this.state.phase = 'download';
    try {
      for (const d of this.state.downloads) {
        const spec = getDownload(d.id);
        d.status = 'downloading';
        d.bytes = 0;
        d.detail = 'Baixando…';
        this.emit();
        try {
          const outcome = await this.deps.downloadOne(
            spec,
            this.deps.downloadsDir,
            (bytes) => {
              d.bytes = bytes;
              this.emit();
            },
            signal
          );
          d.status = 'done';
          d.bytes = outcome.bytes;
          d.detail = 'Conferido (tamanho e hash batem com o oficial).';
        } catch (error) {
          d.status = 'failed';
          d.detail = error instanceof Error ? error.message : 'Falha no download.';
          this.state.note = `Não foi possível baixar "${d.label}". ${d.detail}`;
          return fail('INTERNAL', this.state.note);
        } finally {
          this.emit();
        }
      }
      this.state.note = 'Todos os arquivos foram baixados e conferidos.';
      return ok(this.snapshot());
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  /** Extrai o CLI do AME e o playbook do ReviOS (ou monta o 26.10 a partir do código-fonte) na pasta de trabalho. Não dispara nada. */
  async prepareAmelioration(input: ExtremeReviosInput, ctx: ExtremeContext = { admin: false }): Promise<Result<ExtremeState>> {
    if (!confirmPhraseMatches(input.confirmPhrase)) return fail('VALIDATION', 'Digite a frase de confirmação exatamente como pedida.');
    if (this.busy) return fail('BUSY', 'Já existe uma operação em andamento.');
    const req = this.reviosRequest(input, ctx);
    if (!req.ok) return req;
    if (this.state.downloads.some((d) => d.status !== 'done')) return fail('VALIDATION', 'Baixe e confira os arquivos antes.');
    this.busy = true;
    try {
      const plan = this.plan();
      const cli = await this.deps.extract(plan.sevenZip, unzipCliArgs(plan.cliZip, plan.cliDir));
      if (!cli.ok) return fail('INTERNAL', `Não foi possível extrair o AME: ${cli.message}`);
      if (req.data.version === '26.04') {
        const pb = await this.deps.extract(plan.sevenZip, unpackPlaybookArgs(plan.playbookApbx, plan.playbookDir));
        if (!pb.ok) return fail('INTERNAL', `Não foi possível extrair o playbook do ReviOS: ${pb.message}`);
      } else {
        const src = await this.deps.extract(plan.sevenZip, unzipCliArgs(plan.sourceZip, plan.sourceDir));
        if (!src.ok) return fail('INTERNAL', `Não foi possível extrair o código-fonte do ReviOS 26.10: ${src.message}`);
        const built = (this.deps.assemble ?? assembleRevios2610)(plan.sourceDir, plan.revisionTool, plan.playbookDir);
        if (!built.ok) return fail('INTERNAL', built.message);
      }
      this.state.phase = 'apply-revios';
      this.state.note = `ReviOS ${req.data.version} e AME prontos. Desligue as quatro chaves da Segurança do Windows para liberar o início.`;
      return ok(this.snapshot());
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  /**
   * Dispara o AME num console visível, com privilégio de administrador. SÓ roda num PC comum: o AME prepara o
   * sistema e reinicia sozinho; esta parte não é testada aqui (o PC de teste já está com o ReviOS aplicado).
   * Exige as quatro chaves desligadas (o próprio AME também exige, mas o Mago confere antes para avisar).
   */
  async launchAmelioration(input: ExtremeReviosInput, ctx: ExtremeContext = { admin: false }): Promise<Result<{ launched: boolean }>> {
    if (!confirmPhraseMatches(input.confirmPhrase)) return fail('VALIDATION', 'Digite a frase de confirmação exatamente como pedida.');
    const req = this.reviosRequest(input, ctx);
    if (!req.ok) return req;
    const refreshed = await this.refreshToggles();
    if (refreshed.ok && this.state.toggles.some((t) => t.on)) {
      const names = this.state.toggles.filter((t) => t.on).map((t) => t.label).join(', ');
      return fail('VALIDATION', `Ainda há chaves de segurança ligadas: ${names}. Desligue-as na Segurança do Windows e tente de novo.`);
    }
    const plan = this.plan();
    try {
      const result = await this.deps.launchConsole(ameCliPath(plan.cliDir), ameCliArgs(plan.playbookDir, req.data.options));
      this.state.phase = result.launched ? 'reboot' : 'apply-revios';
      this.state.note = result.launched
        ? 'O AME assumiu numa janela própria. Siga as instruções dela; o PC vai reiniciar sozinho. Quando voltar, reabra o Mago para os ajustes finais.'
        : `Não foi possível iniciar o AME: ${result.message}`;
      this.emit();
      return result.launched ? ok({ launched: true }) : fail('INTERNAL', this.state.note);
    } catch (error) {
      return fail('INTERNAL', error instanceof Error ? error.message : 'Falha ao iniciar o AME.');
    }
  }

  /** Aplica os ajustes extras escolhidos (registro + limpeza). Não toca no ReviOS. */
  async applyTweaks(input: ExtremeApplyTweaksInput, ctx: ExtremeContext = { admin: false }): Promise<Result<ExtremeState>> {
    const chosen = EXTREME_TWEAKS.filter((t) => input.tweakIds.includes(t.id));
    // Tirar o antivírus, desligar o UAC e as proteções do processador e travar a GPU: só o administrador (simular também não).
    const blocked = chosen.filter((t) => ADMIN_ONLY.has(t.id));
    if (!ctx.admin && blocked.length > 0) {
      return fail('FORBIDDEN', `Só o administrador pode aplicar: ${blocked.map((t) => t.label).join('; ')}.`);
    }
    // A frase forte ("EU ENTENDO OS RISCOS") vale para os ajustes de risco médio/alto ou irreversíveis.
    // Um conjunto só de ajustes de risco BAIXO e REVERSÍVEIS (hoje, o MPO) pode ser aplicado fora do portão do
    // ReviOS — com apenas o ponto de restauração — para poder viver também nos modos normais (a página Ajustes de vídeo).
    const needsPhrase = chosen.length === 0 || chosen.some((t) => t.risk !== 'baixo' || !t.reversible);
    if (!input.dryRun && needsPhrase && !confirmPhraseMatches(input.confirmPhrase)) return fail('VALIDATION', 'Digite a frase de confirmação exatamente como pedida.');
    if (this.busy) return fail('BUSY', 'Já existe uma operação em andamento.');
    this.busy = true;
    this.state.phase = 'apply-tweaks';
    this.state.note = null;
    try {
      // Ponto de restauração antes dos ajustes reversíveis (a limpeza é irreversível e ele não a recupera).
      if (input.restorePoint && !input.dryRun && chosen.some((t) => t.reversible)) {
        await this.tryRestorePoint();
      }
      // Reversíveis primeiro; a limpeza (irreversível) por último.
      const ordered = [...chosen].sort((a, b) => Number(!a.reversible) - Number(!b.reversible));
      for (const tweak of ordered) {
        if (isRegistryTweak(tweak)) await this.applyRegistryTweak(tweak.id, input.dryRun);
        else if (tweak.id === 'clean-caches') await this.applyClean(input.dryRun);
      }
      return ok(this.snapshot());
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  async revertTweak(input: ExtremeRevertInput): Promise<Result<ExtremeState>> {
    if (this.busy) return fail('BUSY', 'Já existe uma operação em andamento.');
    const entry = this.tweakState(input.tweakId);
    const undo = this.undo.get(input.tweakId);
    if (!entry || !entry.canRevert || !undo) return fail('VALIDATION', 'Este ajuste não pode ser desfeito.');
    if (!isTweakId(input.tweakId)) return fail('VALIDATION', 'Ajuste desconhecido.');
    this.busy = true;
    try {
      const args = tweakRevertArgs(input.tweakId, undo);
      if (!args) return fail('VALIDATION', 'O valor anterior guardado não é válido.');
      const before = await this.readTweak(input.tweakId);
      const elevate = before?.isElevated !== true;
      const outcome = await this.deps.steps.change(TWEAKS_SCRIPT, args, { elevate });
      if (outcome.kind === 'declined') return this.finishTweak(input.tweakId, 'done', 'Você recusou a permissão; o ajuste continua aplicado.', true);
      if (outcome.kind !== 'done' || !outcome.result.ok) {
        return this.finishTweak(input.tweakId, 'done', outcome.kind === 'done' ? failureText(outcome.result) : 'Não foi possível desfazer.', true);
      }
      this.undo.delete(input.tweakId);
      return this.finishTweak(input.tweakId, 'reverted', 'Desfeito: o registro voltou ao valor anterior.', false);
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  /* ───────── internos ───────── */

  private async applyRegistryTweak(id: TweakId, dryRun: boolean): Promise<void> {
    const entry = this.tweakState(id);
    if (!entry) return;
    entry.status = 'running';
    this.emit();
    const read = await this.readTweak(id);
    if (!read) return void this.finishTweakVoid(id, 'failed', 'Não foi possível ler o estado do registro.');
    const values = parseTweakValues(read.state);
    if (!values || values.length === 0) {
      return void this.finishTweakVoid(id, 'skipped', id === 'gpu-lock-pstate' ? 'Nenhuma placa NVIDIA encontrada; nada a fazer.' : 'Sem alvos para este ajuste.');
    }
    const args = tweakApplyArgs(id, values);
    if (!args) return void this.finishTweakVoid(id, 'skipped', 'Já está aplicado; nada a alterar.');
    const undo = tweakUndoData(values);
    if (dryRun) {
      const sim = await this.deps.steps.read(TWEAKS_SCRIPT, [...args, '-DryRun']);
      const cmds = sim.ok ? sim.commands.join('; ') : failureText(sim);
      return void this.finishTweakVoid(id, 'simulated', `Simulação: ${cmds}`);
    }
    const elevate = read.isElevated !== true;
    const outcome = await this.deps.steps.change(TWEAKS_SCRIPT, args, { elevate });
    if (outcome.kind === 'declined') return void this.finishTweakVoid(id, 'declined', 'Você recusou a permissão de administrador.');
    if (outcome.kind !== 'done') return void this.finishTweakVoid(id, 'failed', outcome.kind === 'failed' ? outcome.message : 'Cancelado.');
    if (!outcome.result.ok) return void this.finishTweakVoid(id, 'failed', failureText(outcome.result));
    const after = await this.readTweak(id);
    const afterValues = after ? parseTweakValues(after.state) : null;
    if (!afterValues || !verifyTweakApplied(id, afterValues)) {
      return void this.finishTweakVoid(id, 'failed', 'Depois de aplicar, a leitura não confirmou o valor esperado.');
    }
    if (undo) this.undo.set(id, undo);
    this.finishTweakVoid(id, 'done', 'Aplicado e conferido.', undo !== null);
  }

  private async applyClean(dryRun: boolean): Promise<void> {
    const entry = this.tweakState('clean-caches');
    if (!entry) return;
    entry.status = 'running';
    this.emit();
    const read = await this.readClean();
    const elevate = read?.isElevated !== true;
    if (dryRun) {
      const sim = await this.deps.steps.read(CLEAN_SCRIPT, ['-Mode', 'apply', '-DryRun']);
      return void this.finishTweakVoid('clean-caches', 'simulated', sim.ok ? `Simulação: ${sim.commands.join('; ')}` : failureText(sim));
    }
    const outcome = await this.deps.steps.change(CLEAN_SCRIPT, ['-Mode', 'apply'], { elevate });
    if (outcome.kind === 'declined') return void this.finishTweakVoid('clean-caches', 'declined', 'Você recusou a permissão de administrador.');
    if (outcome.kind !== 'done') return void this.finishTweakVoid('clean-caches', 'failed', outcome.kind === 'failed' ? outcome.message : 'Cancelado.');
    if (!outcome.result.ok) return void this.finishTweakVoid('clean-caches', 'failed', failureText(outcome.result));
    this.finishTweakVoid('clean-caches', 'done', 'Limpeza concluída (não pode ser desfeita).', false);
  }

  private async tryRestorePoint(): Promise<void> {
    try {
      const check = await this.deps.steps.read(RESTORE_SCRIPT, ['-Mode', 'check']);
      const elevate = check.isElevated !== true;
      const outcome = await this.deps.steps.change(RESTORE_SCRIPT, ['-Mode', 'apply'], { elevate });
      this.state.note = outcome.kind === 'done' && outcome.result.ok ? 'Ponto de restauração do Windows criado (quando possível).' : 'Não foi possível criar o ponto de restauração; o Mago seguiu, pois guarda os valores anteriores dos ajustes reversíveis.';
    } catch {
      this.state.note = 'Não foi possível criar o ponto de restauração.';
    }
    this.emit();
  }

  private async readTweak(id: TweakId): Promise<{ state: unknown; isElevated: boolean } | null> {
    try {
      const result = await this.deps.steps.read(TWEAKS_SCRIPT, ['-Mode', 'check', '-Tweak', id]);
      return result.ok && result.state ? { state: result.state, isElevated: result.isElevated === true } : null;
    } catch {
      return null;
    }
  }

  private async readClean(): Promise<{ isElevated: boolean } | null> {
    try {
      const result = await this.deps.steps.read(CLEAN_SCRIPT, ['-Mode', 'check']);
      return result.ok ? { isElevated: result.isElevated === true } : null;
    } catch {
      return null;
    }
  }

  private plan(): AmePlan {
    const d = (id: Parameters<typeof getDownload>[0]) => getDownload(id).fileName;
    return buildAmePlan({
      downloadsDir: this.deps.downloadsDir,
      workDir: this.deps.workDir,
      cliZipName: d('ame-cli'),
      apbxName: d('revios-playbook'),
      sevenZipName: d('sevenzip'),
      sourceZipName: d('revios-source'),
      revisionToolName: d('revision-tool')
    });
  }

  private tweakState(id: string): ExtremeTweakState | undefined {
    return this.state.tweaks.find((t) => t.id === id);
  }

  private finishTweakVoid(id: string, status: ExtremeTweakState['status'], detail: string, canRevert = false): void {
    const entry = this.tweakState(id);
    if (!entry) return;
    entry.status = status;
    entry.detail = detail;
    entry.canRevert = canRevert;
    this.emit();
  }

  private finishTweak(id: string, status: ExtremeTweakState['status'], detail: string, canRevert: boolean): Result<ExtremeState> {
    this.finishTweakVoid(id, status, detail, canRevert);
    return ok(this.snapshot());
  }

  private snapshot(): ExtremeState {
    return {
      ...this.state,
      busy: this.busy,
      downloads: this.state.downloads.map((d) => ({ ...d })),
      toggles: this.state.toggles.map((t) => ({ ...t })),
      tweaks: this.state.tweaks.map((t) => ({ ...t })),
      recipe: this.state.recipe ? { ...this.state.recipe, missing: [...this.state.recipe.missing] } : null,
      facts: this.state.facts ? { ...this.state.facts, otherBrowsers: [...this.state.facts.otherBrowsers], otherAntivirus: [...this.state.facts.otherAntivirus] } : null
    };
  }

  private emit(): void {
    this.deps.emit(this.snapshot());
  }
}

const DOWNLOAD_LABEL: Partial<Record<string, string>> = {
  'revios-playbook': 'Playbook ReviOS 26.04',
  'revios-source': 'ReviOS 26.10 (código-fonte oficial)',
  'revision-tool': 'Revision Tool 2.13.0',
  'ame-cli': 'Motor AME (CLI 0.8.4)',
  sevenzip: 'Descompactador 7-Zip'
};

function getInitialDownloads(version: PlaybookVersion): ExtremeDownloadState[] {
  return PLAYBOOK_DOWNLOADS[version].map(getDownload).map((d) => ({
    id: d.id,
    label: DOWNLOAD_LABEL[d.id] ?? d.fileName,
    status: 'pending',
    bytes: 0,
    totalBytes: d.sizeBytes,
    detail: ''
  }));
}

function initialToggles(): ExtremeToggleState[] {
  return (['realtime', 'cloud', 'samples', 'tamper'] as const).map((id) => ({ id, label: EXTREME_TOGGLE_LABEL[id], on: true }));
}

const isTweakId = (id: string): id is TweakId => (TWEAK_IDS as readonly string[]).includes(id);

/**
 * Valores PADRÃO do Windows de cada ajuste, na ordem em que o script os lê ("none" = o valor não existe). Usado só quando o
 * ajuste já estava aplicado antes do Mago e, portanto, não há valor anterior guardado para desfazer.
 *  - MPO: OverlayTestMode não existe.   - GPU: DisableDynamicPState não existe (em cada placa NVIDIA).
 *  - Mitigações: FeatureSettingsOverride e ...Mask não existem.   - UAC: EnableLUA = 1 e ConsentPromptBehaviorAdmin = 5.
 *  - Núcleo na memória: DisablePagingExecutive = 0 (o valor existe numa instalação nova do Windows).
 */
function windowsDefault(id: TweakId, count: number): string | null {
  if (id === 'mpo-off') return 'none';
  if (id === 'paging-executive-off') return '0';
  if (id === 'gpu-lock-pstate') return count > 0 ? Array.from({ length: count }, () => 'none').join('_') : null;
  if (id === 'cpu-mitigations-off') return 'none_none';
  if (id === 'uac-off') return '1_5';
  return null;
}

/** Interface usada pelos handlers de IPC (os testes injetam um falso). */
export interface ExtremeApi {
  status(): ExtremeState;
  refreshToggles(): Promise<Result<ExtremeState>>;
  refreshRecipe(): Promise<Result<ExtremeState>>;
  download(signal: AbortSignal): Promise<Result<ExtremeState>>;
  refreshFacts(): Promise<Result<ExtremeState>>;
  prepareAmelioration(input: ExtremeReviosInput, ctx: ExtremeContext): Promise<Result<ExtremeState>>;
  launchAmelioration(input: ExtremeReviosInput, ctx: ExtremeContext): Promise<Result<{ launched: boolean }>>;
  applyTweaks(input: ExtremeApplyTweaksInput, ctx: ExtremeContext): Promise<Result<ExtremeState>>;
  revertTweak(input: ExtremeRevertInput): Promise<Result<ExtremeState>>;
}

ExtremeService satisfies new (deps: ExtremeServiceDeps) => ExtremeApi;
