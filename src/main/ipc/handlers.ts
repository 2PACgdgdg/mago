import type { z } from 'zod';
import { changeIdSchema, runIdSchema, scriptSourceSchema, startExecutionSchema } from '@shared/optimization';
import { compareRequestSchema, measureRequestSchema, measurementIdSchema } from '@shared/monitor';
import { networkSetSchema } from '@shared/network';
import { updateCheckSchema, upgradePreviewSchema, upgradeStartSchema } from '@shared/updates';
import { patchNotesGetSchema, patchNotesOpenSchema } from '@shared/patchnotes';
import type { CareContent } from '@shared/care';
import { onboardingFinishSchema } from '@shared/onboarding';
import { extremeApplyTweaksSchema, extremeRevertSchema, extremeReviosSchema } from '@shared/extreme';
import { boostCloseSchema, boostReopenSchema } from '@shared/game-boost';
import { deviceRemoveSchema, leftoversCleanSchema, programKeySchema, tempCleanSchema } from '@shared/cleanup';
import { mediaLinkSchema } from '@shared/install-media';
import type { GameBoostApi } from '../tools/game-boost';
import type { CleanupApi } from '../tools/cleanup';
import type { InstallMediaApi } from '../tools/install-media';
import { openExternalSchema, preferencesSchema } from '@shared/recommendations';
import { openSettingsSchema, SETTINGS_PAGES } from '@shared/settings-pages';
import {
  changePasswordSchema,
  confirmPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema
} from '@shared/auth';
import { PUBLIC_CHANNELS, type AppInfo, type IpcChannel, type IpcContract } from '@shared/ipc-channels';
import { fail, ok, type Result } from '@shared/result';
import type { AuthProvider } from '../auth/auth-provider';
import type { RememberedSessionsApi } from '../auth/remembered-session';
import type { OnboardingApi } from '../onboarding/repo';
import { log } from '../log';
import { tutorialIdSchema } from '@shared/tutorials';
import type { ExecApi } from '../actions/service';
import type { EngineApi } from '../engine/service';
import { isKnownSourceUrl } from '../engine/sources';
import type { MonitorApi } from '../monitor/service';
import type { NetworkApi } from '../net/network-service';
import type { PatchNotesApi } from '../patchnotes/service';
import type { ExtremeApi } from '../extreme/service';
import type { AdminApi } from '../auth/admin';
import type { RemovedRecord, WindowsAppsApi } from '../tools/windows-apps';
import { windowsAppsRemoveSchema, windowsAppsRestoreSchema } from '@shared/windows-apps';
import { fpsIdSchema, fpsMeasureSchema } from '@shared/fps';
import type { FpsApi } from '../fps/service';
import { adminUnlockSchema } from '@shared/admin';
import type { UpdatesApi } from '../updates/service';
import type { UserDataService } from '../privacy/user-data';
import type { ScanApi } from '../scan/scan-service';
import type { TutorialApi } from '../tutorials/service';
import type { SessionStore } from '../session';

export interface HandlerDeps {
  auth: AuthProvider;
  session: SessionStore;
  userData: UserDataService;
  scan: ScanApi;
  engine: EngineApi;
  exec: ExecApi;
  tutorials: TutorialApi;
  monitor: MonitorApi;
  network: NetworkApi;
  patchNotes: PatchNotesApi;
  updates: UpdatesApi;
  /** Modo Extremo (Etapa 5): otimização "pesada" (ReviOS + ajustes + limpeza), atrás de aviso e confirmação. */
  extreme: ExtremeApi;
  /** Acesso de administrador (o dono): libera a receita exata do Mago Tweaks no Modo Extremo. */
  admin: AdminApi;
  /** Apps do Windows (Etapa 4) e o registro, por conta, dos que a pessoa removeu. */
  apps: WindowsAppsApi;
  removedApps: { list(userId: string): RemovedRecord[]; add(userId: string, records: readonly RemovedRecord[]): void; remove(userId: string, fullName: string): void };
  /** Modo Jogo: fecha navegadores e apps que pesam (menos os de conversa). */
  boost: GameBoostApi;
  /** Limpeza: temporários, dispositivos fantasmas e programas. */
  cleanup: CleanupApi;
  /** Instalação limpa: Rufus e as páginas oficiais da Microsoft. */
  media: InstallMediaApi;
  /** Placar de FPS (PresentMon) e o arquivo do placar, salvo e aberto por diálogo do Windows. */
  fps: FpsApi;
  fpsFiles: { save(json: string): Promise<{ saved: boolean; path: string | null }>; open(): Promise<{ canceled: true } | { canceled: false; data: unknown }> };
  /** "Manter-me conectado": a sessão que sobrevive ao fechamento do app (Fase 11). */
  remembered: RememberedSessionsApi;
  onboarding: OnboardingApi;
  /** Conteúdo da aba Cuidados com o PC. */
  care: () => CareContent;
  /** Abre a URL no navegador padrão (já validada contra o catálogo de fontes). */
  openExternal: (url: string) => Promise<void>;
  appInfo: () => AppInfo;
  /** Pede o local de gravação ao usuário e salva o arquivo. */
  saveExport: (json: string) => Promise<{ saved: boolean; path: string | null }>;
}

export type Handler<K extends IpcChannel> = (payload: unknown) => Promise<Result<IpcContract[K]['res']>>;
export type Handlers = { [K in IpcChannel]: Handler<K> };

function parse<S extends z.ZodType>(schema: S, payload: unknown): Result<z.output<S>> {
  const parsed = schema.safeParse(payload);
  if (parsed.success) return ok(parsed.data);
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = typeof issue.path[0] === 'string' ? issue.path[0] : '_';
    fields[key] ??= issue.message;
  }
  return fail('VALIDATION', 'Confira os campos destacados.', { fields });
}

/**
 * Toda a lógica dos canais de IPC, sem depender do Electron (por isso é testável).
 * Cada handler valida a entrada, confere a sessão e nunca deixa um erro interno vazar.
 */
export function createHandlers(deps: HandlerDeps): Handlers {
  const { auth, session, userData, scan, engine, exec, tutorials, monitor, network, patchNotes, updates, remembered, onboarding, extreme, boost, cleanup, media, admin, apps, removedApps, fps } = deps;
  /** Alterações avulsas (limpeza, desinstalar) esperam a análise e a otimização terminarem. */
  const busyReason = (): string | null =>
    scan.isRunning() ? 'Há uma análise em andamento. Espere terminar.' : exec.isBusy() ? 'Há uma otimização em andamento. Espere terminar.' : null;

  function guarded<K extends IpcChannel>(
    channel: K,
    run: (payload: unknown, userId: string | null) => Promise<Result<IpcContract[K]['res']>>
  ): Handler<K> {
    return async (payload: unknown) => {
      const userId = session.userId;
      if (!PUBLIC_CHANNELS.has(channel) && userId === null) {
        return fail('AUTH_REQUIRED', 'Entre na sua conta para continuar.');
      }
      try {
        return await run(payload, userId);
      } catch (error) {
        log.error(`Falha no canal ${channel}`, error);
        return fail('INTERNAL', 'Ocorreu um erro inesperado. Tente novamente.');
      }
    };
  }

  /** Para canais que exigem sessão: userId garantido. */
  const authed = <K extends IpcChannel>(
    channel: K,
    run: (payload: unknown, userId: string) => Promise<Result<IpcContract[K]['res']>>
  ): Handler<K> =>
    guarded(channel, (payload, userId) =>
      userId === null ? Promise.resolve(fail('AUTH_REQUIRED', 'Entre na sua conta para continuar.')) : run(payload, userId)
    );

  return {
    'app:info': guarded('app:info', async () => ok(deps.appInfo())),

    'auth:session': guarded('auth:session', async (_payload, userId) => {
      if (userId === null) return ok(null);
      const user = auth.getUser(userId);
      if (!user) session.clear();
      return ok(user);
    }),

    'auth:register': guarded('auth:register', async (payload) => {
      const input = parse(registerSchema, payload);
      if (!input.ok) return input;
      const result = await auth.register(input.data);
      if (result.ok) {
        remembered.forget(); // entrar em outra conta não pode deixar a sessão mantida da conta anterior valendo neste computador
        session.start(result.data.user.id);
      }
      return result;
    }),

    'auth:login': guarded('auth:login', async (payload) => {
      const input = parse(loginSchema, payload);
      if (!input.ok) return input;
      const result = await auth.login(input.data);
      if (!result.ok) return result;
      session.start(result.data.id);
      // Com a opção ligada, guarda a sessão (cifrada pelo Windows); sem ela, qualquer sessão mantida antiga deste computador é apagada.
      let kept = false;
      if (input.data.rememberMe) kept = remembered.remember(result.data.id).ok;
      else remembered.forget();
      return ok({ ...result.data, remembered: kept });
    }),

    'auth:logout': guarded('auth:logout', async () => {
      // Sair no meio de "winget upgrade --all" deixaria a tela sem o andamento e o resultado: a pessoa espera terminar.
      if (updates.isUpgrading()) return fail('BUSY', 'Há uma atualização de programas em andamento. Espere terminar para sair da conta.');
      scan.cancel(); // uma análise em andamento não sobrevive ao fim da sessão
      monitor.stop(); // o monitoramento só existe com a sessão aberta
      updates.clear(); // os resultados das verificações de atualização ficam só na memória e só nesta sessão
      exec.cancel(); // uma execução para antes da próxima alteração; a etapa em andamento termina e é conferida
      remembered.forget(); // sair da conta é a decisão da pessoa: a sessão mantida deste computador também termina
      session.clear();
      return ok(null);
    }),

    'auth:reset-password': guarded('auth:reset-password', async (payload) => {
      const input = parse(resetPasswordSchema, payload);
      if (!input.ok) return input;
      return auth.resetPassword(input.data);
    }),

    'auth:change-password': authed('auth:change-password', async (payload, userId) => {
      const input = parse(changePasswordSchema, payload);
      if (!input.ok) return input;
      const result = await auth.changePassword(userId, input.data);
      if (result.ok) remembered.forget(); // o banco já revogou a sessão mantida; o arquivo cifrado que sobraria não serve para mais nada
      if (!result.ok && result.error.fields?.password) {
        // O formulário chama o campo de "currentPassword".
        return fail(result.error.code, result.error.message, {
          fields: { currentPassword: result.error.fields.password }
        });
      }
      return result;
    }),

    'auth:new-recovery-code': authed('auth:new-recovery-code', async (payload, userId) => {
      const input = parse(confirmPasswordSchema, payload);
      if (!input.ok) return input;
      return auth.regenerateRecoveryCode(userId, input.data);
    }),

    'auth:remember-info': guarded('auth:remember-info', async (_payload, userId) => ok(remembered.info(userId))),

    'auth:remember-revoke': authed('auth:remember-revoke', async (_payload, userId) => {
      remembered.forget();
      return ok(remembered.info(userId));
    }),

    'onboarding:get': authed('onboarding:get', async (_payload, userId) => ok(onboarding.get(userId))),

    'onboarding:finish': authed('onboarding:finish', async (payload, userId) => {
      const input = parse(onboardingFinishSchema, payload);
      if (!input.ok) return input;
      return ok(onboarding.finish(userId, input.data.skipped));
    }),

    'care:get': authed('care:get', async () => ok(deps.care())),

    'privacy:summary': authed('privacy:summary', async (_payload, userId) => {
      const summary = userData.summary(userId);
      return summary ? ok(summary) : fail('NOT_FOUND', 'Conta não encontrada.');
    }),

    'privacy:export': authed('privacy:export', async (_payload, userId) => {
      const data = userData.exportData(userId);
      if (!data) return fail('NOT_FOUND', 'Conta não encontrada.');
      return ok(await deps.saveExport(JSON.stringify(data, null, 2)));
    }),

    'privacy:delete-account': authed('privacy:delete-account', async (payload, userId) => {
      const input = parse(confirmPasswordSchema, payload);
      if (!input.ok) return input;
      if (exec.isBusy()) return fail('BUSY', 'Há uma otimização em andamento. Espere terminar para excluir a conta.');
      if (updates.isUpgrading()) return fail('BUSY', 'Há uma atualização de programas em andamento. Espere terminar para excluir a conta.');
      scan.cancel();
      monitor.stop();
      updates.clear();
      const result = await auth.deleteAccount(userId, input.data);
      if (result.ok) {
        remembered.forget();
        session.clear();
      }
      return result;
    }),

    'scan:start': authed('scan:start', async (_payload, userId) => {
      if (exec.isBusy()) return fail('BUSY', 'Há uma otimização em andamento. Espere terminar para analisar de novo.');
      if (updates.isUpgrading()) return fail('BUSY', 'Há uma atualização de programas em andamento. Espere terminar para analisar de novo.');
      // O monitoramento também consome processador: para antes, para a análise medir o computador como ele está.
      monitor.stop();
      return scan.start(userId);
    }),

    'scan:cancel': authed('scan:cancel', async () => ok({ cancelled: scan.cancel() })),

    'scan:latest': authed('scan:latest', async (_payload, userId) => ok(scan.latest(userId))),

    'prefs:get': authed('prefs:get', async (_payload, userId) => ok(engine.getPreferences(userId))),

    'prefs:set': authed('prefs:set', async (payload, userId) => {
      const input = parse(preferencesSchema, payload);
      if (!input.ok) return input;
      return ok(engine.setPreferences(userId, input.data));
    }),

    'engine:plan': authed('engine:plan', async (_payload, userId) => engine.plan(userId)),

    'exec:preview': authed('exec:preview', (_payload, userId) => exec.preview(userId)),

    'exec:script': authed('exec:script', async (payload) => {
      const input = parse(scriptSourceSchema, payload);
      if (!input.ok) return input;
      return exec.scriptSource(input.data.actionId);
    }),

    'exec:start': authed('exec:start', async (payload, userId) => {
      const input = parse(startExecutionSchema, payload);
      if (!input.ok) return input;
      // Os instaladores usam a pasta temporária e mexem em programas: nada de limpar ou alterar o Windows ao mesmo tempo.
      if (updates.isUpgrading()) return fail('BUSY', 'Há uma atualização de programas em andamento. Espere terminar para executar otimizações.');
      return exec.start(userId, input.data);
    }),

    'exec:cancel': authed('exec:cancel', async () => ok({ cancelled: exec.cancel() })),

    'exec:status': authed('exec:status', async (_payload, userId) => ok(exec.status(userId))),

    'history:list': authed('history:list', async (_payload, userId) => ok(exec.list(userId))),

    'history:get': authed('history:get', async (payload, userId) => {
      const input = parse(runIdSchema, payload);
      if (!input.ok) return input;
      const run = exec.get(userId, input.data.runId);
      return run ? ok(run) : fail('NOT_FOUND', 'Execução não encontrada.');
    }),

    'history:revert': authed('history:revert', async (payload, userId) => {
      const input = parse(changeIdSchema, payload);
      if (!input.ok) return input;
      if (updates.isUpgrading()) return fail('BUSY', 'Há uma atualização de programas em andamento. Espere terminar para desfazer uma alteração.');
      return exec.revert(userId, input.data.runId, input.data.changeId);
    }),

    'history:delete': authed('history:delete', async (payload, userId) => {
      const input = parse(runIdSchema, payload);
      if (!input.ok) return input;
      return exec.delete(userId, input.data.runId);
    }),

    'monitor:start': authed('monitor:start', async () => {
      if (scan.isRunning()) return fail('BUSY', 'Há uma análise em andamento. O monitoramento começa quando ela terminar.');
      return monitor.start();
    }),

    'monitor:stop': authed('monitor:stop', async () => {
      monitor.stop();
      return ok(null);
    }),

    'monitor:measure': authed('monitor:measure', async (payload, userId) => {
      const input = parse(measureRequestSchema, payload ?? {});
      if (!input.ok) return input;
      if (scan.isRunning()) return fail('BUSY', 'Há uma análise em andamento. Espere terminar para medir.');
      if (exec.isBusy()) return fail('BUSY', 'Há uma otimização em andamento. Espere terminar para medir.');
      return monitor.measure(userId, input.data.label);
    }),

    'monitor:measure-cancel': authed('monitor:measure-cancel', async () => ok(monitor.cancelMeasure())),

    'measurements:list': authed('measurements:list', async (_payload, userId) => ok(monitor.list(userId))),

    'measurements:compare': authed('measurements:compare', async (payload, userId) => {
      const input = parse(compareRequestSchema, payload);
      if (!input.ok) return input;
      return monitor.compare(userId, input.data.beforeId, input.data.afterId);
    }),

    'measurements:delete': authed('measurements:delete', async (payload, userId) => {
      const input = parse(measurementIdSchema, payload);
      if (!input.ok) return input;
      return monitor.delete(userId, input.data.id);
    }),

    'network:get': authed('network:get', async (_payload, userId) => ok(network.state(userId))),

    'network:set': authed('network:set', async (payload, userId) => {
      const input = parse(networkSetSchema, payload);
      if (!input.ok) return input;
      const state = network.set(userId, input.data);
      // Desligar a permissão das ferramentas interrompe uma verificação em andamento.
      if (input.data.tools === false) updates.cancel();
      return ok(state);
    }),

    'network:log': authed('network:log', async () => ok(network.log())),

    'patchnotes:catalog': authed('patchnotes:catalog', async () => ok(patchNotes.catalog())),

    'patchnotes:get': authed('patchnotes:get', async (payload, userId) => {
      const input = parse(patchNotesGetSchema, payload);
      if (!input.ok) return input;
      return ok(await patchNotes.get(userId, input.data.gameId, input.data.refresh ?? false));
    }),

    'patchnotes:open': authed('patchnotes:open', async (payload, userId) => {
      const input = parse(patchNotesOpenSchema, payload);
      if (!input.ok) return input;
      return patchNotes.open(userId, input.data);
    }),

    'patchnotes:clear': authed('patchnotes:clear', async (_payload, userId) => {
      patchNotes.clear(userId);
      return ok(null);
    }),

    'updates:overview': authed('updates:overview', async (_payload, userId) => ok(await updates.overview(userId))),

    'updates:check': authed('updates:check', async (payload, userId) => {
      const input = parse(updateCheckSchema, payload);
      if (!input.ok) return input;
      if (scan.isRunning()) return fail('BUSY', 'Há uma análise em andamento. Espere terminar para verificar atualizações.');
      if (updates.isUpgrading()) return fail('BUSY', 'Há uma atualização de programas em andamento. Espere terminar para verificar de novo.');
      return ok(await updates.check(userId, input.data.id));
    }),

    'updates:cancel': authed('updates:cancel', async () => {
      updates.cancel();
      return ok(null);
    }),

    'updates:open-windows-update': authed('updates:open-windows-update', async () => {
      await updates.openWindowsUpdate();
      return ok(null);
    }),

    // "Atualizar tudo" (Fase 11): primeiro a lista, depois a confirmação; só então o winget roda. Uma operação por vez.
    'updates:upgrade-preview': authed('updates:upgrade-preview', async (payload, userId) => {
      const input = parse(upgradePreviewSchema, payload);
      if (!input.ok) return input;
      if (scan.isRunning()) return fail('BUSY', 'Há uma análise em andamento. Espere terminar para atualizar programas.');
      if (exec.isBusy()) return fail('BUSY', 'Há uma otimização em andamento. Espere terminar para atualizar programas.');
      return ok(await updates.upgradePreview(userId, input.data?.packageId));
    }),

    'updates:upgrade-start': authed('updates:upgrade-start', async (payload, userId) => {
      const input = parse(upgradeStartSchema, payload);
      if (!input.ok) return input;
      if (scan.isRunning()) return fail('BUSY', 'Há uma análise em andamento. Espere terminar para atualizar programas.');
      if (exec.isBusy()) return fail('BUSY', 'Há uma otimização em andamento. Espere terminar para atualizar programas.');
      return updates.upgradeStart(userId, input.data);
    }),

    'updates:upgrade-status': authed('updates:upgrade-status', async (_payload, userId) => ok(updates.upgradeStatus(userId))),

    // Modo Extremo (Etapa 5): separado do resto, atrás de aviso e frase digitada. Uma operação pesada por vez.
    'extreme:state': authed('extreme:state', async () => ok(extreme.status())),

    'extreme:refresh-toggles': authed('extreme:refresh-toggles', async () => extreme.refreshToggles()),

    'extreme:download': authed('extreme:download', async () => {
      if (scan.isRunning()) return fail('BUSY', 'Há uma análise em andamento. Espere terminar.');
      if (exec.isBusy()) return fail('BUSY', 'Há uma otimização em andamento. Espere terminar.');
      return extreme.download(new AbortController().signal);
    }),

    'extreme:prepare-revios': authed('extreme:prepare-revios', async (payload, userId) => {
      const input = parse(extremeReviosSchema, payload);
      if (!input.ok) return input;
      return extreme.prepareAmelioration(input.data, { admin: admin.isAdmin(userId) });
    }),

    'extreme:launch-revios': authed('extreme:launch-revios', async (payload, userId) => {
      const input = parse(extremeReviosSchema, payload);
      if (!input.ok) return input;
      return extreme.launchAmelioration(input.data, { admin: admin.isAdmin(userId) });
    }),

    'extreme:apply-tweaks': authed('extreme:apply-tweaks', async (payload, userId) => {
      const input = parse(extremeApplyTweaksSchema, payload);
      if (!input.ok) return input;
      if (scan.isRunning()) return fail('BUSY', 'Há uma análise em andamento. Espere terminar.');
      if (exec.isBusy()) return fail('BUSY', 'Há uma otimização em andamento. Espere terminar.');
      return extreme.applyTweaks(input.data, { admin: admin.isAdmin(userId) });
    }),

    'extreme:revert-tweak': authed('extreme:revert-tweak', async (payload) => {
      const input = parse(extremeRevertSchema, payload);
      if (!input.ok) return input;
      return extreme.revertTweak(input.data);
    }),

    'extreme:refresh-recipe': authed('extreme:refresh-recipe', async () => extreme.refreshRecipe()),

    'extreme:refresh-facts': authed('extreme:refresh-facts', async () => extreme.refreshFacts()),

    // Acesso de administrador: por conta, neste PC. A senha nunca é guardada; só se a conta foi liberada e quando.
    'admin:status': authed('admin:status', async (_payload, userId) => ok(admin.status(userId))),

    'admin:unlock': authed('admin:unlock', async (payload, userId) => {
      const input = parse(adminUnlockSchema, payload);
      if (!input.ok) return input;
      return admin.unlock(userId, input.data);
    }),

    'admin:lock': authed('admin:lock', async (_payload, userId) => ok(admin.lock(userId))),

    'admin:owner-on': authed('admin:owner-on', async (_payload, userId) => admin.ownerOn(userId)),

    // Apps do Windows: a tela manda só ids do catálogo (remover) e o nome de um app que ESTA conta removeu (reinstalar).
    'apps:scan': authed('apps:scan', async (_payload, userId) => {
      const installed = await apps.scan();
      if (!installed.ok) return installed;
      const removed = removedApps.list(userId).map(({ location: _l, ...r }) => r);
      return ok({ installed: installed.data, removed });
    }),

    'apps:remove': authed('apps:remove', async (payload, userId) => {
      const input = parse(windowsAppsRemoveSchema, payload);
      if (!input.ok) return input;
      const busy = busyReason();
      if (busy) return fail('BUSY', busy);
      const r = await apps.remove(input.data.ids);
      if (!r.ok) return r;
      removedApps.add(userId, r.data.records);
      return ok(r.data.result);
    }),

    'apps:restore': authed('apps:restore', async (payload, userId) => {
      const input = parse(windowsAppsRestoreSchema, payload);
      if (!input.ok) return input;
      const record = removedApps.list(userId).find((r) => r.fullName === input.data.fullName);
      if (!record) return fail('NOT_FOUND', 'Este app não foi removido por esta conta pelo Mago.');
      const r = await apps.restore(record);
      if (!r.ok) return r;
      if (r.data.restored) {
        removedApps.remove(userId, record.fullName);
        return ok({ restored: true, storeOpened: false });
      }
      // o Windows já apagou o pacote: a página oficial do app na Microsoft Store
      if (r.data.notStaged && /^[A-Za-z0-9._-]{3,120}$/.test(record.family)) {
        await deps.openExternal(`ms-windows-store://pdp/?PFN=${record.family}`);
        return ok({ restored: false, storeOpened: true });
      }
      return fail('INTERNAL', 'Não foi possível reinstalar este app.');
    }),

    // Modo Jogo: só ids do catálogo fixo; nada de administrador (só processos da sessão de quem usa o PC).
    'boost:scan': authed('boost:scan', async () => boost.scan()),

    'boost:close': authed('boost:close', async (payload) => {
      const input = parse(boostCloseSchema, payload);
      if (!input.ok) return input;
      return boost.close(input.data);
    }),

    'boost:reopen': authed('boost:reopen', async (payload) => {
      const input = parse(boostReopenSchema, payload);
      if (!input.ok) return input;
      return boost.reopen(input.data);
    }),

    // Limpeza: leituras livres; o que altera o Windows espera a análise e a otimização terminarem.
    'cleanup:temp-scan': authed('cleanup:temp-scan', async () => cleanup.tempScan()),

    'cleanup:temp-clean': authed('cleanup:temp-clean', async (payload) => {
      const input = parse(tempCleanSchema, payload);
      if (!input.ok) return input;
      const busy = busyReason();
      return busy ? fail('BUSY', busy) : cleanup.tempClean(input.data);
    }),

    'cleanup:devices': authed('cleanup:devices', async () => cleanup.deviceScan()),

    'cleanup:devices-remove': authed('cleanup:devices-remove', async (payload) => {
      const input = parse(deviceRemoveSchema, payload);
      if (!input.ok) return input;
      const busy = busyReason();
      return busy ? fail('BUSY', busy) : cleanup.deviceRemove(input.data);
    }),

    'cleanup:programs': authed('cleanup:programs', async () => cleanup.programList()),

    'cleanup:uninstall': authed('cleanup:uninstall', async (payload) => {
      const input = parse(programKeySchema, payload);
      if (!input.ok) return input;
      const busy = busyReason();
      return busy ? fail('BUSY', busy) : cleanup.uninstall(input.data);
    }),

    'cleanup:program-status': authed('cleanup:program-status', async (payload) => {
      const input = parse(programKeySchema, payload);
      if (!input.ok) return input;
      return cleanup.programStatus(input.data);
    }),

    'cleanup:leftovers': authed('cleanup:leftovers', async (payload) => {
      const input = parse(programKeySchema, payload);
      if (!input.ok) return input;
      return cleanup.leftovers(input.data);
    }),

    'cleanup:leftovers-clean': authed('cleanup:leftovers-clean', async (payload) => {
      const input = parse(leftoversCleanSchema, payload);
      if (!input.ok) return input;
      const busy = busyReason();
      return busy ? fail('BUSY', busy) : cleanup.cleanLeftovers(input.data);
    }),

    // Instalação limpa: o Rufus fixado e as páginas oficiais (lista fixa; a interface só escolhe a chave).
    'media:state': authed('media:state', async () => media.state()),

    'media:download-rufus': authed('media:download-rufus', async () => media.downloadRufus(new AbortController().signal)),

    'media:download-iso': authed('media:download-iso', async () => media.downloadIso()),

    'media:cancel-iso': authed('media:cancel-iso', async () => media.cancelIso()),

    'media:open-rufus': authed('media:open-rufus', async () => media.openRufus()),

    'media:open-folder': authed('media:open-folder', async () => media.openFolder()),

    'media:open-link': authed('media:open-link', async (payload) => {
      const input = parse(mediaLinkSchema, payload);
      if (!input.ok) return input;
      return media.openLink(input.data.link);
    }),

    // Placar de FPS: a tela manda só o nome e os tempos; o PresentMon, os argumentos e as pastas são do processo principal.
    'fps:state': authed('fps:state', async (_payload, userId) => ok(await fps.state(userId))),

    'fps:measure': authed('fps:measure', async (payload, userId) => {
      const input = parse(fpsMeasureSchema, payload);
      if (!input.ok) return input;
      return fps.measure(userId, input.data);
    }),

    'fps:delete': authed('fps:delete', async (payload, userId) => {
      const input = parse(fpsIdSchema, payload);
      if (!input.ok) return input;
      return ok(await fps.remove(userId, input.data.id));
    }),

    'fps:export': authed('fps:export', async (_payload, userId) => {
      const file = fps.exportFile(userId);
      if (file.results.length === 0) return fail('VALIDATION', 'Ainda não há medições para salvar.');
      return ok(await deps.fpsFiles.save(JSON.stringify(file, null, 2)));
    }),

    'fps:import': authed('fps:import', async (_payload, userId) => {
      const picked = await deps.fpsFiles.open();
      if (picked.canceled) return ok({ added: 0, state: await fps.state(userId) });
      return fps.importFile(userId, picked.data);
    }),

    'oc:guide': authed('oc:guide', async (_payload, userId) => engine.overclockGuide(userId)),

    'tutorials:list': authed('tutorials:list', async (_payload, userId) => tutorials.list(userId)),

    'tutorials:get': authed('tutorials:get', async (payload, userId) => {
      const input = parse(tutorialIdSchema, payload);
      if (!input.ok) return input;
      return tutorials.get(userId, input.data.id);
    }),

    'app:open-external': authed('app:open-external', async (payload) => {
      const input = parse(openExternalSchema, payload);
      if (!input.ok) return input;
      // Só abrimos páginas do catálogo de fontes oficiais: o endereço nunca é "livre".
      if (!isKnownSourceUrl(input.data.url)) return fail('VALIDATION', 'Esse endereço não faz parte das fontes oficiais do Mago.');
      await deps.openExternal(input.data.url);
      return ok(null);
    }),

    // O endereço "ms-settings:" sai da lista fixa do Mago, nunca da interface.
    'app:open-settings': authed('app:open-settings', async (payload) => {
      const input = parse(openSettingsSchema, payload);
      if (!input.ok) return input;
      await deps.openExternal(SETTINGS_PAGES[input.data.page].uri);
      return ok(null);
    })
  };
}
