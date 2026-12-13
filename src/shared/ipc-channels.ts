import type {
  ChangePasswordInput,
  ConfirmPasswordInput,
  LoginInput,
  LoginResult,
  PublicUser,
  RegisterInput,
  RememberInfo,
  ResetPasswordInput
} from './auth';
import type { AdminStatus, AdminUnlockInput } from './admin';
import type { CareContent } from './care';
import type { ExtremeApplyTweaksInput, ExtremeReviosInput, ExtremeRevertInput, ExtremeState } from './extreme';
import type { BoostCloseInput, BoostReopenInput, BoostResult, BoostScan } from './game-boost';
import type {
  DeviceRemoveInput,
  DeviceRemoveResult,
  DeviceScan,
  InstalledProgram,
  Leftover,
  LeftoversCleanInput,
  LeftoversCleanResult,
  ProgramKeyInput,
  TempCleanInput,
  TempCleanResult,
  TempScan,
  UninstallStart
} from './cleanup';
import type { FpsMeasureInput, FpsResult, FpsState } from './fps';
import type { MediaLinkInput, MediaState } from './install-media';
import type { WindowsAppsRemoveInput, WindowsAppsRemoveResult, WindowsAppsRestoreInput, WindowsAppsScan } from './windows-apps';
import type { OnboardingFinishRequest, OnboardingState } from './onboarding';
import type {
  ChangeRecord,
  ExecutionPreview,
  RunRecord,
  RunSummary,
  ScriptSource,
  StartExecutionInput
} from './optimization';
import type {
  MeasureRequest,
  Measurement,
  MeasurementComparison,
  MonitorSample,
  MonitorSnapshot,
  MonitorState
} from './monitor';
import type { NetworkLogEntry, NetworkSetRequest, NetworkState } from './network';
import type { OverclockGuide } from './overclock';
import type { SettingsPageId } from './settings-pages';
import type {
  CheckResult,
  UpdateCheckRequest,
  UpdatesOverview,
  UpgradePreview,
  UpgradePreviewRequest,
  UpgradeRun,
  UpgradeStartRequest
} from './updates';
import type { PatchGame, PatchNotesGetRequest, PatchNotesOpenRequest, PatchNotesView } from './patchnotes';
import type { PrivacySummary } from './privacy';
import type { Preferences, RecommendationPlan } from './recommendations';
import type { Result } from './result';
import type { ResolvedTutorial, TutorialList } from './tutorials';
import type { ScanProgress, ScanResult } from './scan';

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  node: string;
  chrome: string;
  platform: string;
  isDev: boolean;
}

/**
 * Contrato único entre a interface e o processo principal (pedido e resposta).
 * Quais canais exigem sessão iniciada é definido por `PUBLIC_CHANNELS` (os demais exigem).
 */
export interface IpcContract {
  'app:info': { req: void; res: AppInfo };
  'auth:session': { req: void; res: PublicUser | null };
  'auth:register': { req: RegisterInput; res: { user: PublicUser; recoveryCode: string } };
  'auth:login': { req: LoginInput; res: LoginResult };
  'auth:logout': { req: void; res: null };
  'auth:reset-password': { req: ResetPasswordInput; res: { recoveryCode: string } };
  'auth:change-password': { req: ChangePasswordInput; res: null };
  'auth:new-recovery-code': { req: ConfirmPasswordInput; res: { recoveryCode: string } };
  /** "Manter-me conectado" (Fase 11): o estado da sessão mantida neste computador. Pública: a tela de login precisa saber se o Windows oferece o cofre. */
  'auth:remember-info': { req: void; res: RememberInfo };
  /** Esquece a sessão mantida deste computador sem encerrar a sessão atual. */
  'auth:remember-revoke': { req: void; res: RememberInfo };
  /** Apresentação inicial (Fase 11): mostrada uma vez por conta, antes da tela principal. */
  'onboarding:get': { req: void; res: OnboardingState };
  'onboarding:finish': { req: OnboardingFinishRequest; res: OnboardingState };
  /** Aba "Cuidados com o PC" (Fase 11): conteúdo estático, com as fontes oficiais de cada item. */
  'care:get': { req: void; res: CareContent };
  'privacy:summary': { req: void; res: PrivacySummary };
  'privacy:export': { req: void; res: { saved: boolean; path: string | null } };
  'privacy:delete-account': { req: ConfirmPasswordInput; res: null };
  /** Executa a análise (somente leitura) e devolve o resultado; o andamento chega por `scan:progress`. */
  'scan:start': { req: void; res: ScanResult };
  'scan:cancel': { req: void; res: { cancelled: boolean } };
  'scan:latest': { req: void; res: ScanResult | null };
  /** Objetivo de uso e nível de otimização escolhidos pela pessoa. */
  'prefs:get': { req: void; res: Preferences };
  'prefs:set': { req: Preferences; res: Preferences };
  /** Recomendações para a última análise, com o objetivo e o nível salvos. */
  'engine:plan': { req: void; res: RecommendationPlan };
  /** Overclock e undervolt: avaliação de compatibilidade e avisos oficiais. SOMENTE leitura; exige o nível Avançado. */
  'oc:guide': { req: void; res: OverclockGuide };
  /** Tutoriais (BIOS, Windows, drivers e painéis de GPU), com a variante certa para este computador. SOMENTE leitura. */
  'tutorials:list': { req: void; res: TutorialList };
  'tutorials:get': { req: { id: string }; res: ResolvedTutorial };
  /** Abre uma fonte oficial do catálogo no navegador padrão. Qualquer outro endereço é recusado. */
  'app:open-external': { req: { url: string }; res: null };
  /** Abre uma página das Configurações do Windows (ms-settings:) da lista fixa do Mago; a interface só envia o id. */
  'app:open-settings': { req: { page: SettingsPageId }; res: null };
  /** Estado real (somente leitura) de cada alteração automática do plano atual, para aprovação. */
  'exec:preview': { req: void; res: ExecutionPreview };
  /** Conteúdo e hash do script de uma ação, para a pessoa ler antes de aprovar. */
  'exec:script': { req: { actionId: string }; res: ScriptSource };
  /** Executa as alterações aprovadas. O andamento chega por `exec:progress`; a resposta é o registro final. */
  'exec:start': { req: StartExecutionInput; res: RunRecord };
  'exec:cancel': { req: void; res: { cancelled: boolean } };
  /** Execução em andamento (para a tela voltar a mostrá-la), ou null. */
  'exec:status': { req: void; res: RunRecord | null };
  'history:list': { req: void; res: RunSummary[] };
  'history:get': { req: { runId: string }; res: RunRecord };
  /** Desfaz uma alteração aplicada, restaurando o valor que o Mago guardou antes. */
  'history:revert': { req: { runId: string; changeId: string }; res: ChangeRecord };
  'history:delete': { req: { runId: string }; res: null };
  /** Monitoramento em tempo real (Fase 8). SOMENTE leitura. Só lê enquanto a página está aberta; as leituras ao vivo não são guardadas. */
  'monitor:start': { req: void; res: MonitorSnapshot };
  'monitor:stop': { req: void; res: null };
  /** Mede por 30 s e guarda o resumo (médias, mínimos e máximos). O resultado chega por `monitor:state`. */
  'monitor:measure': { req: MeasureRequest | void; res: MonitorState };
  'monitor:measure-cancel': { req: void; res: MonitorState };
  'measurements:list': { req: void; res: Measurement[] };
  'measurements:compare': { req: { beforeId: string; afterId: string }; res: MeasurementComparison };
  'measurements:delete': { req: { id: string }; res: null };
  /** Consulta à internet (Fase 9): desligada por padrão. Só o processo principal se conecta, e só a endereços oficiais fixos. */
  'network:get': { req: void; res: NetworkState };
  'network:set': { req: NetworkSetRequest; res: NetworkState };
  /** As consultas que o Mago fez nesta sessão (só na memória). */
  'network:log': { req: void; res: NetworkLogEntry[] };
  /** Notas de atualização dos jogos: o catálogo não usa a internet; `get` só consulta com a chave ligada. */
  'patchnotes:catalog': { req: void; res: PatchGame[] };
  'patchnotes:get': { req: PatchNotesGetRequest; res: PatchNotesView };
  /** Abre uma publicação oficial no navegador. O endereço nunca vem da interface: o processo principal o reconstrói. */
  'patchnotes:open': { req: PatchNotesOpenRequest; res: null };
  'patchnotes:clear': { req: void; res: null };
  /** Atualizações (Fase 10): no Windows Update e nos drivers o Mago só detecta e guia. A visão geral lê só o computador (sem rede). */
  'updates:overview': { req: void; res: UpdatesOverview };
  /** Verificação sob demanda (winget ou Windows Update). Exige a permissão para acionar as ferramentas da Microsoft. */
  'updates:check': { req: UpdateCheckRequest; res: CheckResult };
  'updates:cancel': { req: void; res: null };
  /** Abre a página "Windows Update" das Configurações do Windows (endereço fixo do Mago). */
  'updates:open-windows-update': { req: void; res: null };
  /**
   * "Atualizar tudo" (Fase 11), passo 1: lista o que o winget atualizaria, para a pessoa ver e confirmar. Não instala nada. Com
   * `{ packageId }` (o ▶ de uma linha da tabela), a lista é só aquele programa.
   */
  'updates:upgrade-preview': { req: UpgradePreviewRequest; res: UpgradePreview };
  /** Passo 2: roda o winget (`upgrade --all` ou `upgrade --id`) depois da confirmação. Responde logo; o andamento chega pelo evento "updates:upgrade-progress". */
  'updates:upgrade-start': { req: UpgradeStartRequest; res: UpgradeRun };
  /** A operação em andamento ou, se não há, o resultado da última (guardado na conta). */
  'updates:upgrade-status': { req: void; res: UpgradeRun | null };
  /**
   * Modo Extremo (Etapa 5): replica a otimização "pesada" (ReviOS + ajustes + limpeza). SEPARADO do resto, atrás de
   * aviso forte e frase digitada. O andamento chega por `extreme:progress`.
   */
  'extreme:state': { req: void; res: ExtremeState };
  /** Lê (somente leitura) as quatro chaves da Segurança do Windows, a elevação e se há Defender ativo. */
  'extreme:refresh-toggles': { req: void; res: ExtremeState };
  /** Baixa os três arquivos oficiais fixados, conferindo tamanho e hash. */
  'extreme:download': { req: void; res: ExtremeState };
  /** Extrai o ReviOS e o AME (não dispara nada). Exige a frase de confirmação. */
  'extreme:prepare-revios': { req: ExtremeReviosInput; res: ExtremeState };
  /** Dispara o AME num console próprio (só faz sentido num PC comum; o AME reinicia e retoma sozinho). */
  'extreme:launch-revios': { req: ExtremeReviosInput; res: { launched: boolean } };
  /** Aplica os ajustes extras escolhidos (registro + limpeza). Não toca no ReviOS. */
  'extreme:apply-tweaks': { req: ExtremeApplyTweaksInput; res: ExtremeState };
  /** Desfaz um ajuste de registro aplicado. */
  'extreme:revert-tweak': { req: ExtremeRevertInput; res: ExtremeState };
  /** Lê (somente leitura) se a receita Mago Tweaks está valendo neste PC (ReviOS e os ajustes de registro). */
  'extreme:refresh-recipe': { req: void; res: ExtremeState };
  /** Lê (somente leitura) o que muda a receita adaptada deste PC e qual ReviOS este Windows aceita. */
  'extreme:refresh-facts': { req: void; res: ExtremeState };

  /* Acesso de administrador (o dono): libera a receita exata do Mago Tweaks nesta conta, neste PC. */
  'admin:status': { req: void; res: AdminStatus };
  'admin:unlock': { req: AdminUnlockInput; res: AdminStatus };
  'admin:lock': { req: void; res: AdminStatus };
  /** A conta do dono (instalador pessoal) religa o próprio acesso, sem senha. */
  'admin:owner-on': { req: void; res: AdminStatus };

  /* Modo Jogo: fecha navegadores e apps que pesam, menos os de conversa (catálogo fixo em shared/game-boost.ts). */
  /** O que do catálogo está aberto agora. Somente leitura. */
  'boost:scan': { req: void; res: BoostScan };
  /** Fecha os apps escolhidos (ids do catálogo) depois da confirmação. */
  'boost:close': { req: BoostCloseInput; res: BoostResult };
  /** Reabre apps fechados nesta sessão, pelo caminho lido antes de fechar. */
  'boost:reopen': { req: BoostReopenInput; res: { reopened: string[]; failed: string[] } };

  /* Limpeza: as ferramentas da pasta "cleaners" (temporários, dispositivos fantasmas e programas). */
  'cleanup:temp-scan': { req: void; res: TempScan };
  'cleanup:temp-clean': { req: TempCleanInput; res: TempCleanResult };
  'cleanup:devices': { req: void; res: DeviceScan };
  'cleanup:devices-remove': { req: DeviceRemoveInput; res: DeviceRemoveResult };
  'cleanup:programs': { req: void; res: InstalledProgram[] };
  /** Abre o desinstalador oficial do programa (ou remove o app da Store). */
  'cleanup:uninstall': { req: ProgramKeyInput; res: UninstallStart };
  /** O programa ainda está instalado? (enquanto o desinstalador roda) */
  'cleanup:program-status': { req: ProgramKeyInput; res: { installed: boolean } };
  /** Sobras do programa (somente leitura). */
  'cleanup:leftovers': { req: ProgramKeyInput; res: Leftover[] };
  /** Remove as sobras escolhidas: pastas para a Lixeira, chaves com backup. */
  'cleanup:leftovers-clean': { req: LeftoversCleanInput; res: LeftoversCleanResult };
  /** Apps do Windows (Etapa 4): os do catálogo instalados nesta conta e os que ela já removeu pelo Mago. Somente leitura. */
  'apps:scan': { req: void; res: WindowsAppsScan };
  /** Remove os apps escolhidos, só desta conta, depois da confirmação. */
  'apps:remove': { req: WindowsAppsRemoveInput; res: WindowsAppsRemoveResult };
  /** Reinstala um app que esta conta removeu (registra de novo; se o Windows já apagou o pacote, abre a página na Microsoft Store). */
  'apps:restore': { req: WindowsAppsRestoreInput; res: { restored: boolean; storeOpened: boolean } };

  /* Instalação limpa: Rufus fixado (hash conferido) e as páginas oficiais da Microsoft. O andamento chega por `media:progress`. */
  'media:state': { req: void; res: MediaState };
  'media:download-rufus': { req: void; res: MediaState };
  /** Baixa a ISO oficial do Windows 11 (link pedido à Microsoft pelo Fido) e confere com o SHA-256 publicado por ela. */
  'media:download-iso': { req: void; res: MediaState };
  'media:cancel-iso': { req: void; res: MediaState };
  'media:open-rufus': { req: void; res: { opened: boolean } };
  'media:open-folder': { req: void; res: { opened: boolean } };
  'media:open-link': { req: MediaLinkInput; res: { opened: boolean } };

  /* Placar de FPS: mede com o PresentMon (somente leitura) enquanto a pessoa joga. O andamento chega por `fps:progress`. */
  'fps:state': { req: void; res: FpsState };
  /** Baixa o PresentMon (hash conferido) se preciso, espera a contagem, mede e guarda o resumo. Pede administrador. */
  'fps:measure': { req: FpsMeasureInput; res: FpsResult };
  'fps:delete': { req: { id: string }; res: FpsState };
  /** Salva o placar num arquivo escolhido pela pessoa (para levar para depois da formatação). */
  'fps:export': { req: void; res: { saved: boolean; path: string | null } };
  /** Lê um arquivo de placar escolhido pela pessoa e junta as medições que ainda não estão nesta conta. */
  'fps:import': { req: void; res: { added: number; state: FpsState } };
}

export type IpcChannel = keyof IpcContract;

/** Mensagens que o processo principal envia à interface por iniciativa própria. */
export interface IpcEvents {
  'scan:progress': ScanProgress;
  'exec:progress': RunRecord;
  'monitor:sample': MonitorSample;
  'monitor:state': MonitorState;
  'updates:upgrade-progress': UpgradeRun;
  'extreme:progress': ExtremeState;
  'media:progress': MediaState;
  'fps:progress': FpsState;
}

export type IpcEventChannel = keyof IpcEvents;

/** O que o preload expõe à interface em `window.mago`. */
export interface MagoApi {
  invoke<K extends IpcChannel>(channel: K, payload?: IpcContract[K]['req']): Promise<Result<IpcContract[K]['res']>>;
  /** Assina um evento do processo principal. Devolve a função que cancela a assinatura. */
  on<K extends IpcEventChannel>(channel: K, listener: (payload: IpcEvents[K]) => void): () => void;
}

/** Lista usada pelo preload para recusar qualquer canal que não seja do contrato. */
export const IPC_CHANNELS = [
  'app:info',
  'auth:session',
  'auth:register',
  'auth:login',
  'auth:logout',
  'auth:reset-password',
  'auth:change-password',
  'auth:new-recovery-code',
  'auth:remember-info',
  'auth:remember-revoke',
  'onboarding:get',
  'onboarding:finish',
  'care:get',
  'privacy:summary',
  'privacy:export',
  'privacy:delete-account',
  'scan:start',
  'scan:cancel',
  'scan:latest',
  'prefs:get',
  'prefs:set',
  'engine:plan',
  'oc:guide',
  'tutorials:list',
  'tutorials:get',
  'app:open-external',
  'app:open-settings',
  'exec:preview',
  'exec:script',
  'exec:start',
  'exec:cancel',
  'exec:status',
  'history:list',
  'history:get',
  'history:revert',
  'history:delete',
  'monitor:start',
  'monitor:stop',
  'monitor:measure',
  'monitor:measure-cancel',
  'measurements:list',
  'measurements:compare',
  'measurements:delete',
  'network:get',
  'network:set',
  'network:log',
  'patchnotes:catalog',
  'patchnotes:get',
  'patchnotes:open',
  'patchnotes:clear',
  'updates:overview',
  'updates:check',
  'updates:cancel',
  'updates:open-windows-update',
  'updates:upgrade-preview',
  'updates:upgrade-start',
  'updates:upgrade-status',
  'extreme:state',
  'extreme:refresh-toggles',
  'extreme:download',
  'extreme:prepare-revios',
  'extreme:launch-revios',
  'extreme:apply-tweaks',
  'extreme:revert-tweak',
  'extreme:refresh-recipe',
  'extreme:refresh-facts',
  'admin:status',
  'admin:unlock',
  'admin:lock',
  'admin:owner-on',
  'boost:scan',
  'boost:close',
  'boost:reopen',
  'cleanup:temp-scan',
  'cleanup:temp-clean',
  'cleanup:devices',
  'cleanup:devices-remove',
  'cleanup:programs',
  'cleanup:uninstall',
  'cleanup:program-status',
  'cleanup:leftovers',
  'cleanup:leftovers-clean',
  'apps:scan',
  'apps:remove',
  'apps:restore',
  'media:state',
  'media:download-rufus',
  'media:download-iso',
  'media:cancel-iso',
  'media:open-rufus',
  'media:open-folder',
  'media:open-link',
  'fps:state',
  'fps:measure',
  'fps:delete',
  'fps:export',
  'fps:import'
] as const satisfies readonly IpcChannel[];

export const IPC_EVENT_CHANNELS = ['scan:progress', 'exec:progress', 'monitor:sample', 'monitor:state', 'updates:upgrade-progress', 'extreme:progress', 'media:progress', 'fps:progress'] as const satisfies readonly IpcEventChannel[];

/** Canais que podem ser chamados sem sessão iniciada. */
export const PUBLIC_CHANNELS: ReadonlySet<IpcChannel> = new Set<IpcChannel>([
  'app:info',
  'auth:session',
  'auth:register',
  'auth:login',
  'auth:reset-password',
  'auth:remember-info'
]);
