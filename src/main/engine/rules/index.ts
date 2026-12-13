import type { RuleDefinition } from '../types';
import { amdChipsetDriver, intelRaptorMicrocode, memProfile } from './cpu-memory';
import { gamePlatformSecurity, gameRequirements } from './games';
import {
  gpuAntiLag,
  gpuDriverOld,
  gpuNoVendorDriver,
  gpuNvidiaPowerMode,
  gpuReflex,
  gpuResizableBar
} from './gpu';
import {
  powerCpuMaxLimited,
  powerHighPerformance,
  powerSaverPlan,
  startupReview,
  storageDiskHealth,
  storageLowSpace,
  storageRecycleBin,
  storageTempCleanup,
  storageTrimOff
} from './storage-startup-power';
import { inputFullscreenOptimizations, inputHags, inputMouseAcceleration, inputUsbSelectiveSuspend } from './input-lag';
import { servicesFax, servicesTelemetry, servicesXbox } from './services';
import { noRecHvci, secAntivirus, secFirewallOff, secUacOff, winEol, winGameMode } from './system-security';
import { visualEffects, gamingGameDvr } from './visual-guides';
import { appsBackground, workHeavyProcesses, workRestart } from './work';
import { personalizeWallpaper } from './personalize';

/**
 * Catálogo de regras. Adicionar uma regra exige: id único, fonte oficial em sources.ts, as sete
 * informações obrigatórias, evidências com selo de confiança e testes (tests/main/engine-rules.test.ts).
 */
export const RULES: readonly RuleDefinition[] = [
  // Básico
  winEol,
  secAntivirus,
  secFirewallOff,
  secUacOff,
  storageDiskHealth,
  storageTrimOff,
  storageLowSpace,
  storageTempCleanup,
  storageRecycleBin,
  startupReview,
  gpuNoVendorDriver,
  amdChipsetDriver,
  gpuDriverOld,
  // Básico, por perfil: jogo escolhido (requisitos oficiais) e Trabalho
  gameRequirements,
  workHeavyProcesses,
  workRestart,
  // Intermediário
  gamePlatformSecurity,
  intelRaptorMicrocode,
  powerCpuMaxLimited,
  powerSaverPlan,
  powerHighPerformance,
  memProfile,
  gpuResizableBar,
  gpuReflex,
  gpuAntiLag,
  winGameMode,
  // Input lag: perfis de jogos
  inputMouseAcceleration,
  // Etapa 3: efeitos visuais (jogos e Uso geral), Game DVR (jogos) e apps em segundo plano (jogos e Uso geral)
  visualEffects,
  gamingGameDvr,
  appsBackground,
  // Avançado
  gpuNvidiaPowerMode,
  noRecHvci,
  servicesTelemetry,
  servicesFax,
  servicesXbox,
  // Input lag, avançado (perfis de jogos)
  inputUsbSelectiveSuspend,
  inputHags,
  inputFullscreenOptimizations,
  // Fecha a otimização (a ação roda por último na execução)
  personalizeWallpaper
];
