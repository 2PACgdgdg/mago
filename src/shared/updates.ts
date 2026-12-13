import { z } from 'zod';
import type { SourceRef } from './recommendations';

/**
 * Atualizações do sistema, dos drivers e dos programas (Fase 10).
 *
 * Windows Update e drivers: o Mago só DETECTA e GUIA. Programas (winget): ele também pode rodar o winget para atualizar (todos de uma
 * vez, ou um programa por vez), mas só depois de mostrar a lista e de a pessoa confirmar (Fase 11). Quando o Mago não consegue saber a versão mais nova, diz isso (e por
 * quê) em vez de supor.
 */

/* ───────── Estado local (somente leitura, sem rede) ───────── */

export interface InstalledUpdate {
  hotfixId: string;
  /** Data de instalação (ms desde 1970), ou null se o Windows não informou. */
  installedAt: number | null;
  description: string;
}

export interface UpdateServiceState {
  name: string;
  status: string;
  startType: string;
}

/** Políticas documentadas da Microsoft sobre o Windows Update; null = não configurada neste PC. */
export interface UpdatePolicies {
  excludeDrivers: number | null;
  noAutoUpdate: number | null;
  auOptions: number | null;
  useWuServer: number | null;
  /** Há um servidor de atualizações da organização (WSUS) configurado? O endereço não é guardado nem mostrado. */
  wsusConfigured: boolean;
}

export interface WindowsLocalState {
  displayVersion: string | null;
  build: string | null;
  ubr: number | null;
  installedUpdates: InstalledUpdate[];
  services: UpdateServiceState[];
  policies: UpdatePolicies;
}

/* ───────── Verificações que usam ferramentas da Microsoft (com a permissão da pessoa) ───────── */

export type CheckId = 'windows-update' | 'winget';
export const CHECK_IDS = ['windows-update', 'winget'] as const satisfies readonly CheckId[];

export type CheckStatus =
  /** Nunca verificado nesta sessão. */
  | 'idle'
  | 'running'
  | 'ok'
  /** Verificado e não há nada a atualizar (ver `note`). */
  | 'none'
  | 'consent-required'
  | 'unavailable';

export interface WindowsUpdateItem {
  title: string;
  kb: string[];
  kind: 'software' | 'driver';
  categories: string[];
  sizeMB: number | null;
  downloaded: boolean;
  rebootRequired: boolean | null;
  driver: { class: string | null; manufacturer: string | null; provider: string | null; versionDate: number | null } | null;
}

export interface WingetItem {
  name: string;
  id: string;
  /** Versão instalada, exatamente como o winget a mostra (pode vir com "<"). */
  installed: string;
  available: string;
  /** Comando que a PESSOA pode rodar para atualizar este programa. O Mago só o executa pelo ▶ da linha ou pelo "Atualizar tudo", depois da confirmação. */
  command: string;
}

export interface CheckResult {
  id: CheckId;
  status: CheckStatus;
  /** Quando a verificação terminou (ms), ou null. */
  at: number | null;
  durationMs: number | null;
  /** Por que não deu para verificar (quando `status` é "unavailable"). */
  error: string | null;
  /** Observações honestas sobre o que o resultado quer e não quer dizer. */
  notes: string[];
  windowsUpdate: WindowsUpdateItem[];
  winget: WingetItem[];
  /** Linhas da saída do winget que o Mago não conseguiu interpretar. */
  skippedLines: number;
  /** Quando "Verificar de novo" volta a funcionar (ms), ou null. */
  refreshableAt: number | null;
}

/* ───────── Visão da página ───────── */

export interface GpuDriverGuide {
  id: string;
  name: string;
  vendor: string;
  installedVersion: string | null;
  /** Data do driver instalado (texto da análise), e quantos dias isso representa. */
  driverDate: string | null;
  ageDays: number | null;
  /** Por que o Mago não informa a versão mais nova (a mesma para toda GPU). */
  latestUnavailableReason: string;
  /** Página oficial de downloads do fabricante (do catálogo de fontes), ou null para fabricante desconhecido. */
  officialPage: { id: string; title: string; url: string; publisher: string } | null;
}

export interface DriverRow {
  device: string;
  category: string;
  manufacturer: string;
  version: string;
  dateISO: string | null;
  ageDays: number | null;
}

/** Uma página oficial e o que a tela afirma com base nela. */
export interface UpdatesSourceNote {
  topic: string;
  source: SourceRef;
}

export interface UpdatesOverview {
  /** Quando a análise usada para GPUs e drivers foi feita, ou null se não há análise. */
  scanAt: number | null;
  /** Leitura local do estado do Windows Update (sem rede); null se falhou. */
  local: WindowsLocalState | null;
  localError: string | null;
  gpus: GpuDriverGuide[];
  /** Quantos drivers a análise listou e os mais antigos (a idade sozinha não prova problema). */
  driverCount: number;
  oldestDrivers: DriverRow[];
  /** O winget existe neste PC? (Só verifica o arquivo; nada é executado.) */
  wingetAvailable: boolean;
  /** A permissão para acionar o winget e o Windows Update está ligada? */
  toolsEnabled: boolean;
  checks: Record<CheckId, CheckResult>;
  /** As páginas oficiais em que a tela se apoia. */
  sources: UpdatesSourceNote[];
}

/* ───────── Pedidos da interface ───────── */

export const updateCheckSchema = z.object({ id: z.enum(CHECK_IDS) });
export type UpdateCheckRequest = z.infer<typeof updateCheckSchema>;

/** Nome de pacote do winget: letras, números, ponto, hífen, mais e sublinhado (ex.: "Microsoft.PowerToys"). */
export const WINGET_ID = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,120}$/;

/* ───────── Atualizar tudo (winget upgrade --all) ou um programa só (--id), com a confirmação da pessoa (Fase 11) ───────── */

export type UpgradeStatus = 'pending' | 'running' | 'updated' | 'failed' | 'skipped';

export interface UpgradePackage {
  id: string;
  name: string;
  /** Versão instalada antes e versão que o winget ofereceu, como ele as mostra. */
  from: string;
  to: string;
  status: UpgradeStatus;
  /** Por que falhou ou foi ignorado (em português, com o que fazer); null quando deu certo. */
  message: string | null;
  /** O instalador pediu para reiniciar o computador. */
  needsRestart: boolean;
}

/** O que a pessoa vê e confirma antes de qualquer instalação. */
export interface UpgradePreview {
  previewId: string;
  at: number;
  packages: Array<{ id: string; name: string; installed: string; available: string }>;
  /** O comando exato (sem os contratos de licença; a opção de aceitá-los é escolhida na confirmação). */
  command: string;
  /** O id do programa quando a atualização é de UM programa só (o ▶ da linha); null no "Atualizar tudo". */
  target: string | null;
  /** Por que não dá para atualizar (winget ausente, permissão desligada, nada a atualizar...), ou null. */
  unavailableReason: string | null;
  skippedLines: number;
  notes: string[];
}

export type UpgradeRunStatus = 'running' | 'finished' | 'error';

export interface UpgradeRun {
  id: string;
  status: UpgradeRunStatus;
  startedAt: number;
  finishedAt: number | null;
  /** A pessoa aceitou os contratos de licença dos pacotes? (O winget recebe --accept-package-agreements.) */
  acceptedAgreements: boolean;
  /** O comando que foi executado, exatamente. */
  command: string;
  /** O id do programa quando a atualização foi de UM programa só; null no "Atualizar tudo". */
  target: string | null;
  packages: UpgradePackage[];
  /** O programa que o winget está processando agora. */
  currentId: string | null;
  /** O que o winget está fazendo (baixando, instalando...), em português. */
  activity: string | null;
  exitCode: number | null;
  /** Por que a operação não rodou ou não terminou (winget ausente, tempo esgotado...). */
  error: string | null;
  /** O resultado de cada programa foi conferido por uma nova listagem do winget depois da execução? */
  verified: boolean;
  /** As últimas linhas da saída do winget, sem as barras de progresso (no máximo 400, de 200 caracteres). */
  log: string[];
  /** Totais por resultado; null enquanto está rodando. */
  summary: { updated: number; failed: number; skipped: number } | null;
}

export const upgradeStartSchema = z.object({
  previewId: z.string().uuid({ error: 'Pré-visualização inválida.' }),
  acceptPackageAgreements: z.boolean({ error: 'Informe se aceita os contratos de licença.' })
});
export type UpgradeStartRequest = z.infer<typeof upgradeStartSchema>;

/**
 * Passo 1 da atualização de UM programa (o ▶ da linha da tabela). A interface só diz qual linha foi; o processo principal só segue se o
 * id constar na listagem do winget que ele mesmo faz agora, e é ele que monta os argumentos. Sem corpo = "Atualizar tudo".
 */
export const upgradePreviewSchema = z
  .object({ packageId: z.string({ error: 'Informe o programa.' }).regex(WINGET_ID, 'Identificador de programa inválido.') })
  .strict()
  .optional();
export type UpgradePreviewRequest = z.infer<typeof upgradePreviewSchema>;
