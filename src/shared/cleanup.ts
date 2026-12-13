/**
 * LIMPEZA: as três ferramentas da pasta "cleaners", dentro do app.
 *  - Arquivos temporários: a mesma limpeza do "Limpar Arquivos Temporarios.bat" (script extreme-clean.ps1), alvo por alvo.
 *  - Dispositivos fantasmas: o que o Device Cleanup faz (tool-devices.ps1).
 *  - Programas: o que o Geek Uninstaller faz: desinstalar pelo desinstalador oficial e limpar as sobras (tool-programs.ps1).
 * A interface só manda ids e chaves; os scripts procuram tudo de novo antes de mexer.
 */
import { z } from 'zod';

/* ───────── Arquivos temporários ───────── */

export const TEMP_TARGET_IDS = ['temp-user', 'temp-win', 'prefetch', 'recent', 'nv-dxcache', 'nv-glcache', 'recycle-bin'] as const;
export type TempTargetId = (typeof TEMP_TARGET_IDS)[number];

export interface TempTarget {
  id: TempTargetId;
  label: string;
  /** Onde fica, em linguagem simples. */
  where: string;
  /** Precisa de administrador (pastas do Windows). */
  needsAdmin: boolean;
  /** Efeito colateral honesto, quando há. */
  caveat: string | null;
}

export const TEMP_TARGETS: readonly TempTarget[] = [
  { id: 'temp-user', label: 'Temporários do usuário', where: '%TEMP%', needsAdmin: false, caveat: null },
  { id: 'temp-win', label: 'Temporários do Windows', where: 'C:\\Windows\\Temp', needsAdmin: true, caveat: null },
  { id: 'prefetch', label: 'Prefetch', where: 'C:\\Windows\\Prefetch', needsAdmin: true, caveat: 'Os programas abrem um pouco mais devagar nas primeiras vezes, até o Windows refazer o Prefetch.' },
  { id: 'recent', label: 'Arquivos recentes', where: 'Lista de "Recentes" do Explorador', needsAdmin: false, caveat: 'Some a lista de arquivos recentes do Explorador e das listas de atalhos.' },
  { id: 'nv-dxcache', label: 'Cache de shaders da NVIDIA (DX)', where: '%LOCALAPPDATA%\\NVIDIA\\DXCache', needsAdmin: false, caveat: 'Os primeiros minutos de cada jogo podem engasgar enquanto a placa refaz os shaders.' },
  { id: 'nv-glcache', label: 'Cache de shaders da NVIDIA (GL)', where: '%LOCALAPPDATA%\\NVIDIA\\GLCache', needsAdmin: false, caveat: 'Mesmo efeito do cache DX, nos jogos OpenGL e Vulkan.' },
  { id: 'recycle-bin', label: 'Lixeira', where: 'Todas as unidades', needsAdmin: false, caveat: 'O que sai da Lixeira não volta.' }
];

export interface TempTargetState {
  id: TempTargetId;
  label: string;
  files: number | null;
  bytes: number | null;
  /** O alvo não pôde ser lido (não existe, fora do lugar esperado, é um atalho): o motivo. */
  skipped: string | null;
}

export interface TempScan {
  targets: TempTargetState[];
  isElevated: boolean | null;
}

export interface TempCleanResult {
  targets: Array<{ id: TempTargetId; label: string; deletedFiles: number; deletedBytes: number; skipped: number }>;
  freedBytes: number;
  recycleEmptied: boolean | null;
  declined: boolean;
}

export const tempCleanSchema = z.object({
  targets: z.array(z.enum(TEMP_TARGET_IDS)).min(1, 'Escolha ao menos um alvo.').max(TEMP_TARGET_IDS.length),
  confirm: z.literal(true, { error: 'Confirme que entendeu que isto não tem desfazer.' })
});
export type TempCleanInput = z.infer<typeof tempCleanSchema>;

/* ───────── Dispositivos fantasmas ───────── */

const hex16 = z.string().regex(/^[0-9a-f]{16}$/, 'Identificador inválido.');

export interface GhostDevice {
  key: string;
  name: string;
  className: string;
  enumerator: string;
  instanceId: string;
  /** Última vez que o Windows viu o aparelho conectado (ISO), quando ele informa. */
  lastSeen: string | null;
}

export interface DeviceScan {
  devices: GhostDevice[];
  /** Windows 10 2004 (compilação 19041) ou mais novo: o pnputil sabe remover. */
  canRemove: boolean;
  isElevated: boolean | null;
}

export const deviceRemoveSchema = z.object({
  keys: z.array(hex16).max(1000),
  all: z.boolean(),
  restorePoint: z.boolean()
});
export type DeviceRemoveInput = z.infer<typeof deviceRemoveSchema>;

export interface DeviceRemoveResult {
  removed: number;
  failed: number;
  remaining: number;
  declined: boolean;
}

/* ───────── Programas ───────── */

export interface InstalledProgram {
  key: string;
  kind: 'exe' | 'msi' | 'store';
  name: string;
  publisher: string | null;
  version: string | null;
  /** Data de instalação (AAAA-MM-DD), quando o programa informa. */
  installed: string | null;
  sizeKB: number | null;
  location: string | null;
  scope: 'machine' | 'user';
  /** O desinstalador não existe mais: só dá para "forçar a remoção" (sobras + a entrada da lista). */
  broken: boolean;
}

export interface Leftover {
  key: string;
  kind: 'folder' | 'registry' | 'entry';
  path: string;
  bytes: number | null;
  /** Maior que 4 GB: a Lixeira não guardaria; o Mago não remove. */
  tooBig: boolean;
  /** Fica na parte da máquina (Arquivos de Programas, ProgramData, HKLM): exige administrador. */
  machine: boolean;
}

export const programKeySchema = z.object({ key: hex16 });
export type ProgramKeyInput = z.infer<typeof programKeySchema>;

export const leftoversCleanSchema = z.object({
  key: hex16,
  keys: z.array(hex16).min(1, 'Escolha ao menos uma sobra.').max(40)
});
export type LeftoversCleanInput = z.infer<typeof leftoversCleanSchema>;

export interface UninstallStart {
  /** O desinstalador abriu numa janela própria (a pessoa segue nela). */
  launched: boolean;
  /** Já foi removido (apps da Store saem na hora). */
  removed: boolean;
}

export interface LeftoversCleanResult {
  removed: number;
  failed: Array<{ path: string; note: string }>;
  declined: boolean;
}
