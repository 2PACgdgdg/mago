/**
 * Modelo da análise do computador (Fase 1). Regra central do projeto: todo dado
 * carrega um selo de confiança. Nada é "chutado" em silêncio.
 */

/**
 * - verified: lido diretamente do Windows ou de uma ferramenta oficial no momento da análise.
 * - estimated: deduzido de outros dados (a nota diz como e quais os limites).
 * - unavailable: não foi possível obter (a nota diz por quê).
 */
export type Confidence = 'verified' | 'estimated' | 'unavailable';

export interface Fact<T = string | number | boolean> {
  value: T | null;
  confidence: Confidence;
  /** De onde veio, por exemplo "Windows (Win32_Processor)" ou "nvidia-smi". */
  source: string;
  /** Por que é estimado/indisponível, ou um limite do dado. */
  note?: string;
}

/* ───────── Placa-mãe e firmware ───────── */
export interface BoardInfo {
  manufacturer: Fact<string>;
  model: Fact<string>;
  version: Fact<string>;
  chipset: Fact<string>;
  biosVendor: Fact<string>;
  biosVersion: Fact<string>;
  biosDate: Fact<string>;
  firmware: Fact<string>;
  secureBoot: Fact<boolean>;
  systemManufacturer: Fact<string>;
  systemModel: Fact<string>;
}

/* ───────── Processador ───────── */
export interface CpuInfo {
  vendor: Fact<string>;
  name: Fact<string>;
  family: Fact<number>;
  model: Fact<number>;
  stepping: Fact<number>;
  architecture: Fact<string>;
  generation: Fact<string>;
  socket: Fact<string>;
  cores: Fact<number>;
  threads: Fact<number>;
  baseClockMHz: Fact<number>;
  l2CacheKB: Fact<number>;
  l3CacheKB: Fact<number>;
  virtualization: Fact<boolean>;
  microcode: Fact<string>;
}

/* ───────── Placas de vídeo ───────── */
export interface GpuInfo {
  id: string;
  vendor: Fact<string>;
  name: Fact<string>;
  kind: Fact<string>;
  driverVersion: Fact<string>;
  driverDate: Fact<string>;
  vramMB: Fact<number>;
  pciIds: Fact<string>;
  display: Fact<string>;
  pcieLink: Fact<string>;
  resizableBar: Fact<boolean>;
  vbios: Fact<string>;
}

/* ───────── Memória RAM ───────── */
export interface MemoryModule {
  slot: string;
  capacityGB: number;
  manufacturer: string;
  partNumber: string;
  type: Fact<string>;
  ratedSpeedMHz: Fact<number>;
  configuredSpeedMHz: Fact<number>;
}

export interface MemoryInfo {
  totalGB: Fact<number>;
  type: Fact<string>;
  slotsUsed: Fact<number>;
  slotsTotal: Fact<number>;
  maxCapacityGB: Fact<number>;
  ratedSpeedMHz: Fact<number>;
  configuredSpeedMHz: Fact<number>;
  profileHint: Fact<string>;
  channels: Fact<string>;
  modules: MemoryModule[];
}

/* ───────── Plataforma (tipo de equipamento) e software de fabricante ───────── */
export interface PlatformInfo {
  chassis: Fact<string>;
  /** true = notebook/portátil; false = desktop. */
  portable: Fact<boolean>;
}

export interface SoftwareInfo {
  amdChipset: Fact<boolean>;
  amdAdrenalin: Fact<boolean>;
}

/* ───────── Armazenamento ───────── */
export interface DiskInfo {
  id: string;
  name: Fact<string>;
  mediaType: Fact<string>;
  bus: Fact<string>;
  sizeGB: Fact<number>;
  health: Fact<string>;
  temperatureC: Fact<number>;
  wearPct: Fact<number>;
  powerOnHours: Fact<number>;
  partitionStyle: Fact<string>;
  isSystemDisk: Fact<boolean>;
}

export interface VolumeInfo {
  letter: string;
  fileSystem: string;
  sizeGB: number;
  freeGB: number;
  freePct: number;
  health: string;
}

export interface TempInfo {
  userMB: Fact<number>;
  /** Parte da pasta temporária do usuário com arquivos modificados há mais de 7 dias. */
  userOldMB: Fact<number>;
  windowsMB: Fact<number>;
  /** Itens na Lixeira do usuário (todas as unidades). */
  recycleBinItems: Fact<number>;
  /** Tamanho que o Windows informa para os itens da Lixeira: aproximado (pastas podem aparecer com 0). */
  recycleBinMB: Fact<number>;
}

export interface StorageInfo {
  disks: DiskInfo[];
  volumes: VolumeInfo[];
  trim: Fact<boolean>;
  temp: TempInfo;
}

/* ───────── Windows ───────── */
export interface OsInfo {
  name: Fact<string>;
  edition: Fact<string>;
  displayVersion: Fact<string>;
  build: Fact<string>;
  architecture: Fact<string>;
  installDate: Fact<string>;
  lastBoot: Fact<string>;
  uptimeDays: Fact<number>;
  fastStartup: Fact<boolean>;
  lastBootDurationSec: Fact<number>;
  language: Fact<string>;
}

export interface DriverEntry {
  device: string;
  category: string;
  manufacturer: string;
  version: string;
  dateISO: string | null;
  ageDays: number | null;
  inf: string;
}

export interface StartupEntry {
  name: string;
  /** Somente o caminho do executável; argumentos de linha de comando não são guardados. */
  exePath: string;
  publisher: string | null;
  location: string;
  enabled: boolean;
}

export interface ServiceEntry {
  name: string;
  displayName: string;
  state: string;
  startMode: string;
  exePath: string;
}

/** Estado de um dos serviços que o Mago pode propor desativar (lista fixa em shared/managed-services.ts). */
export interface ManagedServiceState {
  name: string;
  /** Auto, AutoDelayed (automático com atraso), Manual, Disabled, Boot, System ou Unknown. */
  startType: string;
  /** Running, Stopped... */
  state: string;
}

export interface ServicesInfo {
  total: Fact<number>;
  autoStart: Fact<number>;
  autoStartRunning: Fact<number>;
  /** Serviços automáticos cujo executável não está na pasta do Windows (terceiros). */
  thirdParty: ServiceEntry[];
  /** Os serviços da lista fixa do Mago que existem neste Windows, com o tipo de início e o estado. */
  managed: ManagedServiceState[];
}

export interface ProcessGroup {
  name: string;
  instances: number;
  memoryMB: number;
}

export interface ProcessesInfo {
  count: Fact<number>;
  topMemory: ProcessGroup[];
}

import type { VisualEffectId } from './visual-effects';

export interface PowerInfo {
  planName: Fact<string>;
  planKind: Fact<string>;
  cpuMinPctAC: Fact<number>;
  cpuMaxPctAC: Fact<number>;
  hags: Fact<boolean>;
  gameMode: Fact<boolean>;
  gameDvr: Fact<boolean>;
  /** Suspensão seletiva de USB na tomada do plano ativo: 1 = ativada, 0 = desativada. */
  usbSelectiveSuspendAC: Fact<number>;
  /** Nível de aceleração do mouse do usuário (0 = sem aceleração, 1 ou 2 = com aceleração; ver mouse_event). */
  mouseAccelerationLevel: Fact<number>;
  /** Os seis efeitos visuais que o Mago sabe desligar: true = ligado (ver shared/visual-effects.ts). */
  effects: Record<VisualEffectId, Fact<boolean>>;
}

export interface SecurityInfo {
  defender: Fact<boolean>;
  defenderRealtime: Fact<boolean>;
  firewall: Fact<boolean>;
  uac: Fact<boolean>;
  tpm: Fact<string>;
  vbs: Fact<boolean>;
  hvci: Fact<boolean>;
  /** Antivírus registrados no Centro de Segurança do Windows (nomes em antivirusNames). */
  antivirus: Fact<string>;
  antivirusNames: string[];
}

/* ───────── Sensores e uso ───────── */
export interface GpuSensors {
  gpuId: string;
  temperatureC: Fact<number>;
  utilizationPct: Fact<number>;
  coreClockMHz: Fact<number>;
  memoryClockMHz: Fact<number>;
  powerW: Fact<number>;
  fanPct: Fact<number>;
  memoryUsedMB: Fact<number>;
}

export interface TopProcessCpu {
  name: string;
  cpuPct: number;
}

export interface SensorsInfo {
  sampleSeconds: number;
  cpuLoadPct: Fact<number>;
  cpuFrequencyMHz: Fact<number>;
  cpuTemperatureC: Fact<number>;
  memoryUsedPct: Fact<number>;
  memoryAvailableMB: Fact<number>;
  diskBusyPct: Fact<number>;
  gpus: GpuSensors[];
  topCpu: TopProcessCpu[];
}

/* ───────── Resultado ───────── */
export interface Observation {
  id: string;
  area: 'placa-mae' | 'cpu' | 'gpu' | 'memoria' | 'armazenamento' | 'windows' | 'energia' | 'seguranca' | 'inicializacao' | 'analise';
  /** "attention" só para estados objetivamente notáveis; nunca é uma recomendação de alteração. */
  severity: 'info' | 'attention';
  title: string;
  detail: string;
  /** Dados em que a observação se baseia, em texto legível. */
  evidence: string[];
}

export interface SectionStatus {
  id: 'hardware' | 'system' | 'drivers' | 'sensors' | 'nvidia';
  label: string;
  status: 'ok' | 'partial' | 'failed' | 'skipped';
  durationMs: number;
  /** Mensagem legível quando status != ok. */
  message?: string;
  errors: string[];
}

export interface UnavailableItem {
  area: string;
  field: string;
  reason: string;
}

export interface Completeness {
  verified: number;
  estimated: number;
  unavailable: number;
  unavailableItems: UnavailableItem[];
}

export interface ScanContext {
  appVersion: string;
  isElevated: boolean;
  powershellVersion: string | null;
}

/** Versão do formato da análise. Análises mais antigas não têm todos os dados que as recomendações usam. */
export const SCAN_SCHEMA = 6;

export interface ScanResult {
  /** Ausente nas análises da Fase 1 (esquema 1). */
  schema?: number;
  id: string;
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  context: ScanContext;
  board: BoardInfo;
  platform: PlatformInfo;
  software: SoftwareInfo;
  cpu: CpuInfo;
  gpus: GpuInfo[];
  memory: MemoryInfo;
  storage: StorageInfo;
  os: OsInfo;
  drivers: DriverEntry[];
  startup: StartupEntry[];
  services: ServicesInfo;
  processes: ProcessesInfo;
  power: PowerInfo;
  security: SecurityInfo;
  sensors: SensorsInfo;
  observations: Observation[];
  sections: SectionStatus[];
  completeness: Completeness;
}

/** Resumo leve para listas e para o painel. */
export interface ScanSummary {
  id: string;
  createdAt: number;
  durationMs: number;
  cpu: string | null;
  gpus: string[];
  memoryGB: number | null;
  completeness: Pick<Completeness, 'verified' | 'estimated' | 'unavailable'>;
  attentionCount: number;
}

export type ScanStepId = SectionStatus['id'];

/** Nome legível de cada etapa da análise, usado pelo processo principal e pela interface. */
export const SCAN_STEP_LABELS: Record<ScanStepId, string> = {
  hardware: 'Hardware (placa-mãe, CPU, memória, vídeo e discos)',
  system: 'Windows (sistema, energia, segurança e inicialização)',
  drivers: 'Drivers instalados',
  sensors: 'Uso e sensores (amostra de 3 s)',
  nvidia: 'GPU NVIDIA (nvidia-smi)'
};

export const SCAN_STEP_ORDER: readonly ScanStepId[] = ['hardware', 'system', 'drivers', 'sensors', 'nvidia'];

export interface ScanProgress {
  scanId: string;
  step: ScanStepId | 'saving';
  label: string;
  state: 'running' | 'done' | 'failed' | 'skipped';
  /** 0 a 1 */
  progress: number;
}

/* ───────── Descrição dos campos para a interface ───────── */
export interface FieldSpec {
  key: string;
  label: string;
  unit?: string;
}

export const BOARD_FIELDS: readonly FieldSpec[] = [
  { key: 'manufacturer', label: 'Fabricante da placa-mãe' },
  { key: 'model', label: 'Modelo da placa-mãe' },
  { key: 'version', label: 'Revisão' },
  { key: 'chipset', label: 'Chipset' },
  { key: 'biosVendor', label: 'Fabricante da BIOS/UEFI' },
  { key: 'biosVersion', label: 'Versão da BIOS/UEFI' },
  { key: 'biosDate', label: 'Data da BIOS/UEFI' },
  { key: 'firmware', label: 'Tipo de firmware' },
  { key: 'secureBoot', label: 'Secure Boot' },
  { key: 'systemManufacturer', label: 'Fabricante do sistema' },
  { key: 'systemModel', label: 'Modelo do sistema' }
];

export const CPU_FIELDS: readonly FieldSpec[] = [
  { key: 'vendor', label: 'Fabricante' },
  { key: 'name', label: 'Modelo' },
  { key: 'architecture', label: 'Arquitetura' },
  { key: 'generation', label: 'Geração/série' },
  { key: 'family', label: 'Família (CPUID)' },
  { key: 'model', label: 'Modelo (CPUID)' },
  { key: 'stepping', label: 'Stepping (CPUID)' },
  { key: 'socket', label: 'Soquete' },
  { key: 'cores', label: 'Núcleos' },
  { key: 'threads', label: 'Threads' },
  { key: 'baseClockMHz', label: 'Clock base', unit: 'MHz' },
  { key: 'l2CacheKB', label: 'Cache L2', unit: 'KB' },
  { key: 'l3CacheKB', label: 'Cache L3', unit: 'KB' },
  { key: 'virtualization', label: 'Virtualização no firmware' },
  { key: 'microcode', label: 'Revisão do microcódigo' }
];

export const GPU_FIELDS: readonly FieldSpec[] = [
  { key: 'vendor', label: 'Fabricante' },
  { key: 'name', label: 'Modelo' },
  { key: 'kind', label: 'Tipo' },
  { key: 'vramMB', label: 'Memória de vídeo', unit: 'MB' },
  { key: 'driverVersion', label: 'Versão do driver' },
  { key: 'driverDate', label: 'Data do driver' },
  { key: 'pciIds', label: 'ID PCI (fabricante:dispositivo)' },
  { key: 'display', label: 'Saída de vídeo atual' },
  { key: 'pcieLink', label: 'Link PCIe' },
  { key: 'resizableBar', label: 'Resizable BAR' },
  { key: 'vbios', label: 'VBIOS' }
];

export const PLATFORM_FIELDS: readonly FieldSpec[] = [
  { key: 'chassis', label: 'Tipo de chassi' },
  { key: 'portable', label: 'Equipamento portátil (notebook)' }
];

export const SOFTWARE_FIELDS: readonly FieldSpec[] = [
  { key: 'amdChipset', label: 'Pacote "AMD Chipset Software" instalado' },
  { key: 'amdAdrenalin', label: 'Pacote "AMD Software: Adrenalin Edition" instalado' }
];

export const TEMP_FIELDS: readonly FieldSpec[] = [
  { key: 'userMB', label: 'Temporários do usuário', unit: 'MB' },
  { key: 'userOldMB', label: 'Temporários do usuário com mais de 7 dias', unit: 'MB' },
  { key: 'windowsMB', label: 'Temporários do Windows', unit: 'MB' },
  { key: 'recycleBinItems', label: 'Itens na Lixeira' },
  { key: 'recycleBinMB', label: 'Tamanho da Lixeira (aproximado)', unit: 'MB' }
];

export const MEMORY_FIELDS: readonly FieldSpec[] = [
  { key: 'totalGB', label: 'Capacidade instalada', unit: 'GB' },
  { key: 'type', label: 'Tipo' },
  { key: 'slotsUsed', label: 'Slots em uso' },
  { key: 'slotsTotal', label: 'Slots na placa' },
  { key: 'maxCapacityGB', label: 'Capacidade máxima suportada', unit: 'GB' },
  { key: 'configuredSpeedMHz', label: 'Velocidade configurada', unit: 'MT/s' },
  { key: 'ratedSpeedMHz', label: 'Velocidade nominal informada pelo módulo', unit: 'MT/s' },
  { key: 'profileHint', label: 'Perfil XMP/EXPO' },
  { key: 'channels', label: 'Canais' }
];

export const DISK_FIELDS: readonly FieldSpec[] = [
  { key: 'name', label: 'Modelo' },
  { key: 'mediaType', label: 'Tipo de mídia' },
  { key: 'bus', label: 'Interface' },
  { key: 'sizeGB', label: 'Capacidade', unit: 'GB' },
  { key: 'health', label: 'Saúde (Windows)' },
  { key: 'temperatureC', label: 'Temperatura', unit: '°C' },
  { key: 'wearPct', label: 'Desgaste', unit: '%' },
  { key: 'powerOnHours', label: 'Horas ligado', unit: 'h' },
  { key: 'partitionStyle', label: 'Estilo de partição' },
  { key: 'isSystemDisk', label: 'Disco do sistema' }
];

export const OS_FIELDS: readonly FieldSpec[] = [
  { key: 'name', label: 'Sistema' },
  { key: 'edition', label: 'Edição' },
  { key: 'displayVersion', label: 'Versão' },
  { key: 'build', label: 'Build' },
  { key: 'architecture', label: 'Arquitetura' },
  { key: 'language', label: 'Idioma' },
  { key: 'installDate', label: 'Instalado em' },
  { key: 'lastBoot', label: 'Última inicialização' },
  { key: 'uptimeDays', label: 'Tempo desde a inicialização', unit: 'dias' },
  { key: 'fastStartup', label: 'Inicialização rápida' },
  { key: 'lastBootDurationSec', label: 'Duração da última inicialização', unit: 's' }
];

export const POWER_FIELDS: readonly FieldSpec[] = [
  { key: 'planName', label: 'Plano de energia ativo' },
  { key: 'planKind', label: 'Tipo do plano' },
  { key: 'cpuMinPctAC', label: 'Estado mínimo do processador (na tomada)', unit: '%' },
  { key: 'cpuMaxPctAC', label: 'Estado máximo do processador (na tomada)', unit: '%' },
  { key: 'hags', label: 'Agendamento de GPU acelerado por hardware' },
  { key: 'gameMode', label: 'Modo de Jogo do Windows' },
  { key: 'gameDvr', label: 'Captura em segundo plano (Game DVR)' },
  { key: 'usbSelectiveSuspendAC', label: 'Suspensão seletiva de USB (na tomada)' },
  { key: 'mouseAccelerationLevel', label: 'Nível de aceleração do mouse' }
];

export const SECURITY_FIELDS: readonly FieldSpec[] = [
  { key: 'defender', label: 'Antivírus do Windows (Defender)' },
  { key: 'defenderRealtime', label: 'Proteção em tempo real' },
  { key: 'firewall', label: 'Firewall (todos os perfis)' },
  { key: 'uac', label: 'Controle de Conta de Usuário' },
  { key: 'tpm', label: 'TPM' },
  { key: 'vbs', label: 'Segurança baseada em virtualização' },
  { key: 'hvci', label: 'Integridade de memória (HVCI)' },
  { key: 'antivirus', label: 'Antivírus registrados no Windows' }
];

export const SENSOR_FIELDS: readonly FieldSpec[] = [
  { key: 'cpuLoadPct', label: 'Uso da CPU', unit: '%' },
  { key: 'cpuFrequencyMHz', label: 'Frequência da CPU', unit: 'MHz' },
  { key: 'cpuTemperatureC', label: 'Temperatura da CPU', unit: '°C' },
  { key: 'memoryUsedPct', label: 'Memória em uso', unit: '%' },
  { key: 'memoryAvailableMB', label: 'Memória disponível', unit: 'MB' },
  { key: 'diskBusyPct', label: 'Atividade do disco', unit: '%' }
];

export const GPU_SENSOR_FIELDS: readonly FieldSpec[] = [
  { key: 'temperatureC', label: 'Temperatura', unit: '°C' },
  { key: 'utilizationPct', label: 'Uso', unit: '%' },
  { key: 'coreClockMHz', label: 'Clock do núcleo', unit: 'MHz' },
  { key: 'memoryClockMHz', label: 'Clock da memória', unit: 'MHz' },
  { key: 'powerW', label: 'Consumo', unit: 'W' },
  { key: 'fanPct', label: 'Ventoinha', unit: '%' },
  { key: 'memoryUsedMB', label: 'VRAM em uso', unit: 'MB' }
];

export const CONFIDENCE_LABEL: Record<Confidence, string> = {
  verified: 'Verificado',
  estimated: 'Estimado',
  unavailable: 'Indisponível'
};

export function isFact(value: unknown): value is Fact<unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return 'confidence' in v && 'source' in v && 'value' in v;
}
