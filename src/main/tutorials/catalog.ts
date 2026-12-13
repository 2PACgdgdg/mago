import { biosIntelMicrocodeUpdate, biosMemoryProfile, biosResizableBar } from './bios';
import { amdAntiLag, amdChipsetDriver, gpuInstallVendorDriver, gpuUpdateDriver, nvidiaPowerMode, nvidiaReflex } from './drivers-gpu';
import type { TutorialDef } from './types';
import {
  storageDiskHealth,
  windowsDefender,
  windowsFirewall,
  windowsFreeSpace,
  windowsFullscreenOptimizations,
  windowsGameMode,
  windowsHags,
  windowsGameDvr,
  windowsHeavyProcesses,
  windowsStartupApps,
  windowsUac,
  windowsUpgradeOrEsu,
  windowsVisualEffects
} from './windows';

/**
 * Catálogo de tutoriais. Todo `tutorialId` usado por uma recomendação manual precisa existir aqui (um teste confere),
 * e todo passo cita uma fonte oficial do catálogo de fontes.
 */
export const TUTORIALS: readonly TutorialDef[] = [
  windowsUac,
  windowsDefender,
  windowsFirewall,
  windowsFreeSpace,
  windowsGameMode,
  windowsHags,
  windowsFullscreenOptimizations,
  windowsVisualEffects,
  windowsGameDvr,
  windowsStartupApps,
  windowsHeavyProcesses,
  windowsUpgradeOrEsu,
  storageDiskHealth,
  amdChipsetDriver,
  gpuInstallVendorDriver,
  gpuUpdateDriver,
  nvidiaPowerMode,
  nvidiaReflex,
  amdAntiLag,
  biosMemoryProfile,
  biosResizableBar,
  biosIntelMicrocodeUpdate
];

export function getTutorial(id: string): TutorialDef | null {
  return TUTORIALS.find((t) => t.id === id) ?? null;
}
