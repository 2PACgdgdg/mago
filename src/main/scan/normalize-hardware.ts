import type {
  BoardInfo,
  CpuInfo,
  DiskInfo,
  GpuInfo,
  MemoryInfo,
  MemoryModule,
  PlatformInfo,
  StorageInfo,
  TempInfo,
  VolumeInfo
} from '@shared/scan';
import { estimated, unavailable, verified } from './fact';
import {
  amdArchitecture,
  amdSeriesFromName,
  chassisKind,
  chassisName,
  chipsetFromBoardName,
  cpuVendor,
  gpuKind,
  intelArchitecture,
  intelGenerationFromName,
  isPlaceholder,
  parseCpuDescription,
  parseMicrocode,
  parsePciIds,
  PCI_VENDORS,
  SMBIOS_MEMORY_TYPES
} from './knowledge';
import type { NvidiaGpu, NvidiaMemoryInfo, NvidiaResult } from './nvidia-smi';
import { arr, flag, num, obj, sectionError, str, type RawObj } from './raw';

const SRC_BOARD = 'Windows (Win32_BaseBoard)';
const SRC_BIOS = 'Windows (Win32_BIOS)';
const SRC_SYSTEM = 'Windows (Win32_ComputerSystem)';
const SRC_CPU = 'Windows (Win32_Processor)';
const SRC_GPU = 'Windows (Win32_VideoController)';
const SRC_RAM = 'Windows (Win32_PhysicalMemory)';
const SRC_DISK = 'Windows (Storage: Get-PhysicalDisk)';
const GB = 1024 ** 3;

/** Motivo para mostrar quando uma seção inteira não veio. */
function whyMissing(root: RawObj | null, section: string, fallback: string): string {
  return sectionError(root, section) ?? fallback;
}

/** "2025-07-14T00:00:00.0000000Z" → "2025-07-14". */
export function isoDate(value: unknown): string | null {
  const s = str(value);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

const PLACEHOLDER_NOTE = 'O fabricante gravou um texto genérico no firmware, que não identifica o equipamento.';

function textOrPlaceholder(value: string | null, source: string) {
  if (isPlaceholder(value)) return unavailable<string>(source, PLACEHOLDER_NOTE);
  return verified(value, source);
}

/* ───────── Placa-mãe ───────── */
export function normalizeBoard(root: RawObj | null, rootWhy: string): BoardInfo {
  const raw = obj(root?.['board']);
  const why = whyMissing(root, 'board', rootWhy);
  if (!raw) {
    const none = <T extends string | number | boolean>(source: string) => unavailable<T>(source, why);
    return {
      manufacturer: none(SRC_BOARD),
      model: none(SRC_BOARD),
      version: none(SRC_BOARD),
      chipset: none('Nome da placa-mãe'),
      biosVendor: none(SRC_BIOS),
      biosVersion: none(SRC_BIOS),
      biosDate: none(SRC_BIOS),
      firmware: none('Registro do Windows'),
      secureBoot: none('Registro do Windows'),
      systemManufacturer: none(SRC_SYSTEM),
      systemModel: none(SRC_SYSTEM)
    };
  }

  const model = str(raw['product']);
  const chipset = isPlaceholder(model) ? null : chipsetFromBoardName(model);
  const secureBootFlag = flag(raw['secureBoot']);
  const firmwareType = num(raw['firmwareType']);

  let firmware;
  if (firmwareType === 2) firmware = verified('UEFI', 'Registro do Windows (PEFirmwareType)');
  else if (firmwareType === 1) firmware = verified('BIOS legado', 'Registro do Windows (PEFirmwareType)');
  else if (secureBootFlag !== null) {
    firmware = estimated(
      'UEFI',
      'Registro do Windows (SecureBoot\\State)',
      'A chave do Secure Boot só existe em sistemas UEFI; o Windows não informou o tipo de firmware diretamente.'
    );
  } else {
    firmware = unavailable<string>('Registro do Windows', 'O Windows não informou o tipo de firmware.');
  }

  return {
    manufacturer: textOrPlaceholder(str(raw['manufacturer']), SRC_BOARD),
    model: textOrPlaceholder(model, SRC_BOARD),
    version: textOrPlaceholder(str(raw['version']), SRC_BOARD),
    chipset: estimated(
      chipset,
      'Nome da placa-mãe',
      chipset
        ? 'Deduzido do nome da placa; o Windows não informa o chipset diretamente.'
        : 'O Windows não informa o chipset e o nome da placa não permite deduzi-lo.'
    ),
    biosVendor: textOrPlaceholder(str(raw['biosVendor']), SRC_BIOS),
    biosVersion: textOrPlaceholder(str(raw['biosVersion']), SRC_BIOS),
    biosDate: verified(isoDate(raw['biosReleaseDate']), SRC_BIOS),
    firmware,
    secureBoot: verified(
      secureBootFlag,
      'Registro do Windows (SecureBoot\\State)',
      undefined,
      'A chave do Secure Boot não existe neste sistema (BIOS legado ou recurso indisponível).'
    ),
    systemManufacturer: textOrPlaceholder(str(raw['systemManufacturer']), SRC_SYSTEM),
    systemModel: textOrPlaceholder(str(raw['systemModel']), SRC_SYSTEM)
  };
}

/* ───────── Processador ───────── */
export function normalizeCpu(root: RawObj | null, rootWhy: string): CpuInfo {
  const raw = arr(root?.['cpu'])[0] ?? null;
  const why = whyMissing(root, 'cpu', rootWhy);
  if (!raw) {
    const none = <T extends string | number | boolean>(source = SRC_CPU) => unavailable<T>(source, why);
    return {
      vendor: none(),
      name: none(),
      family: none(),
      model: none(),
      stepping: none(),
      architecture: none('Tabela interna do Mago'),
      generation: none('Nome do processador'),
      socket: none(),
      cores: none(),
      threads: none(),
      baseClockMHz: none(),
      l2CacheKB: none(),
      l3CacheKB: none(),
      virtualization: none(),
      microcode: none()
    };
  }

  const name = str(raw['name']);
  const vendor = cpuVendor(str(raw['manufacturer']), name);
  const ids = parseCpuDescription(str(raw['description']));
  const arch = ids
    ? vendor === 'AMD'
      ? amdArchitecture(ids.family, ids.model)
      : vendor === 'Intel'
        ? intelArchitecture(ids.family, ids.model)
        : null
    : null;
  const generation = name ? (vendor === 'Intel' ? intelGenerationFromName(name) : vendor === 'AMD' ? amdSeriesFromName(name) : null) : null;

  const cpuIdNote = 'Lido da descrição do processador informada pelo Windows.';
  const cacheNote = 'Valor total somado de todos os núcleos, como o Windows informa.';

  return {
    vendor: verified(vendor, SRC_CPU),
    name: verified(name, SRC_CPU),
    family: verified(ids?.family, SRC_CPU, cpuIdNote),
    model: verified(ids?.model, SRC_CPU, cpuIdNote),
    stepping: verified(ids?.stepping, SRC_CPU, cpuIdNote),
    architecture: estimated(
      arch,
      'Tabela interna do Mago (família/modelo do CPUID)',
      arch
        ? `Deduzido da família ${ids?.family} e do modelo ${ids?.model}; tabela baseada em documentação pública (AMD PPR, kernel Linux).`
        : ids
          ? `Família ${ids.family}, modelo ${ids.model} não estão catalogados na tabela interna; o Mago não adivinha a arquitetura.`
          : 'Não foi possível ler a família e o modelo do processador.'
    ),
    generation: estimated(
      generation,
      'Nome do processador',
      generation
        ? 'Deduzido do nome comercial; a série nem sempre define a arquitetura (há renomeações em modelos móveis).'
        : 'O nome do processador não permite identificar a geração com segurança.'
    ),
    socket: verified(str(raw['socket']), SRC_CPU),
    cores: verified(num(raw['cores']), SRC_CPU),
    threads: verified(num(raw['logical']), SRC_CPU),
    baseClockMHz: verified(num(raw['maxClockMHz']), SRC_CPU, 'Clock nominal informado pelo Windows; não é o clock de boost.'),
    l2CacheKB: verified(num(raw['l2KB']), SRC_CPU, cacheNote),
    l3CacheKB: verified(num(raw['l3KB']), SRC_CPU, cacheNote),
    virtualization: verified(flag(raw['virtualization']), SRC_CPU, 'Indica se o firmware deixa a virtualização habilitada.'),
    microcode: ((): CpuInfo['microcode'] => {
      const bytes = Array.isArray(raw['microcodeBytes']) ? (raw['microcodeBytes'] as unknown[]).map(Number) : null;
      const parsed = parseMicrocode(vendor === 'Intel' || vendor === 'AMD' ? vendor : null, bytes);
      return estimated(
        parsed ? `0x${parsed.value.toString(16).toUpperCase().padStart(8, '0')}` : null,
        'Registro do Windows (Update Revision)',
        parsed
          ? `A Microsoft não documenta o formato deste registro; interpretado como ${parsed.layout}.`
          : 'O Windows não expôs a revisão do microcódigo, ou o formato dela não é reconhecido para este fabricante.'
      );
    })()
  };
}

/* ───────── Plataforma (desktop ou notebook) ───────── */
export function normalizePlatform(root: RawObj | null, rootWhy: string): PlatformInfo {
  const raw = obj(root?.['platform']);
  const why = whyMissing(root, 'platform', rootWhy);
  const src = 'Windows (Win32_SystemEnclosure e Win32_Battery)';
  if (!raw) return { chassis: unavailable(src, why), portable: unavailable(src, why) };

  const rawTypes = raw['chassisTypes'];
  const codes = (Array.isArray(rawTypes) ? rawTypes : rawTypes != null ? [rawTypes] : []).map(Number).filter(Number.isFinite);
  const batteries = num(raw['batteryCount']) ?? 0;
  const names = codes.map((c) => chassisName(c) ?? `código ${c}`);
  const kinds = new Set(codes.map(chassisKind));

  const chassis =
    names.length > 0
      ? verified(names.join(' / '), 'Windows (Win32_SystemEnclosure)')
      : unavailable<string>('Windows (Win32_SystemEnclosure)', 'O firmware não informou o tipo de chassi.');

  let portable;
  if (batteries > 0) {
    portable = verified(true, 'Windows (Win32_Battery)', 'Há bateria instalada: equipamento portátil.');
  } else if (kinds.has('portable')) {
    portable = estimated(true, src, 'O firmware declara um chassi portátil, mas nenhuma bateria foi encontrada.');
  } else if (kinds.has('desktop')) {
    portable = estimated(
      false,
      src,
      'Sem bateria e com chassi de desktop. É uma dedução: placas de montagem própria informam o chassi padrão do fabricante da placa.'
    );
  } else {
    portable = unavailable<boolean>(src, 'Sem bateria e com tipo de chassi desconhecido, não dá para saber se é desktop ou notebook.');
  }
  return { chassis, portable };
}

/* ───────── Arquivos temporários ───────── */
export function normalizeTemp(systemRoot: RawObj | null, rootWhy: string): TempInfo {
  const raw = obj(systemRoot?.['temp']);
  const why = whyMissing(systemRoot, 'temp', rootWhy);
  const src = 'Windows (leitura das pastas temporárias)';
  if (!raw) {
    return { userMB: unavailable(src, why), userOldMB: unavailable(src, why), windowsMB: unavailable(src, why), recycleBinItems: unavailable(src, why), recycleBinMB: unavailable(src, why) };
  }

  const toMB = (bytes: number | null) => (bytes === null ? null : Math.round((bytes / 1024 ** 2) * 10) / 10);
  const user = obj(raw['user']);
  const windows = obj(raw['windows']);
  const partial = (f: RawObj | null) =>
    f?.['truncated'] === true ? 'Medição interrompida por limite de arquivos ou de tempo: o valor real é igual ou maior.' : undefined;
  const missing = 'A pasta não pôde ser lida.';
  const bin = obj(raw['recycleBin']);
  const binMissing = 'A Lixeira não pôde ser lida.';
  const binItems = bin?.['available'] === true ? num(bin['items']) : null;
  return {
    userMB: user?.['exists'] === true ? verified(toMB(num(user['bytes'])), src, partial(user), missing) : unavailable(src, missing),
    userOldMB: user?.['exists'] === true ? verified(toMB(num(user['oldBytes'])), src, partial(user), missing) : unavailable(src, missing),
    windowsMB:
      windows?.['exists'] === true
        ? verified(toMB(num(windows['bytes'])), src, partial(windows) ?? 'Sem administrador, partes desta pasta podem não ser lidas.', missing)
        : unavailable(src, missing),
    recycleBinItems: binItems !== null ? verified(binItems, 'Windows (Lixeira, pelo Shell.Application)', undefined, binMissing) : unavailable('Windows (Lixeira, pelo Shell.Application)', binMissing),
    recycleBinMB:
      binItems !== null
        ? estimated(toMB(num(bin?.['bytes'] ?? null)), 'Windows (Lixeira, pelo Shell.Application)', 'O Windows informa o tamanho de cada item; pastas podem aparecer com tamanho 0, então o valor real pode ser maior.')
        : unavailable('Windows (Lixeira, pelo Shell.Application)', binMissing)
  };
}

/* ───────── Placas de vídeo ───────── */
function matchNvidia(
  controllerName: string,
  nvidiaOrdinal: number,
  gpus: NvidiaGpu[]
): { gpu: NvidiaGpu; memory: NvidiaMemoryInfo | undefined } | null {
  const byName = gpus.findIndex((g) => g.name.toLowerCase() === controllerName.toLowerCase());
  const index = byName !== -1 ? byName : nvidiaOrdinal < gpus.length ? nvidiaOrdinal : -1;
  return index === -1 ? null : { gpu: gpus[index] as NvidiaGpu, memory: undefined };
}

const SRC_NVSMI = 'nvidia-smi';

export function normalizeGpus(root: RawObj | null, rootWhy: string, nvidia: NvidiaResult): GpuInfo[] {
  const controllers = arr(root?.['gpu']);
  const why = whyMissing(root, 'gpu', rootWhy);
  if (controllers.length === 0) {
    const none = <T extends string | number | boolean>(source = SRC_GPU) => unavailable<T>(source, why);
    return [
      {
        id: 'gpu0',
        vendor: none(),
        name: none(),
        kind: none(),
        driverVersion: none(),
        driverDate: none(),
        vramMB: none(),
        pciIds: none(),
        display: none(),
        pcieLink: none(),
        resizableBar: none(),
        vbios: none()
      }
    ];
  }

  let nvidiaOrdinal = 0;
  return controllers.map((c, index): GpuInfo => {
    const name = str(c['name']) ?? 'Adaptador de vídeo';
    const ids = parsePciIds(str(c['pnpDeviceId']));
    const vendorFromId = ids ? (PCI_VENDORS[ids.vendor] ?? null) : null;
    const vendorFromName = /NVIDIA|GeForce|Quadro|RTX/i.test(name) ? 'NVIDIA' : /AMD|Radeon/i.test(name) ? 'AMD' : /Intel/i.test(name) ? 'Intel' : null;
    const vendor = vendorFromId ?? vendorFromName;

    const nv =
      vendor === 'NVIDIA' && nvidia.found
        ? (() => {
            const ordinal = nvidiaOrdinal++;
            const hit = matchNvidia(name, ordinal, nvidia.gpus);
            return hit ? { gpu: hit.gpu, memory: nvidia.memory[hit.gpu.index] } : null;
          })()
        : null;

    const kind = gpuKind(vendor, name);

    // Memória de vídeo: nvidia-smi > registro do driver (64 bits) > WMI (que trava em ~4 GB).
    const registryBytes = num(c['registryVramBytes']);
    const wmiBytes = num(c['adapterRamBytes']);
    let vramMB;
    if (nv?.gpu.memoryTotalMB != null) {
      vramMB = verified(Math.round(nv.gpu.memoryTotalMB), SRC_NVSMI);
    } else if (registryBytes !== null && registryBytes > 0) {
      vramMB = verified(
        Math.round(registryBytes / 1024 ** 2),
        'Registro do driver (HardwareInformation.qwMemorySize)',
        kind === 'integrada' ? 'Memória dedicada reservada; a GPU integrada também usa memória compartilhada do sistema.' : undefined
      );
    } else if (wmiBytes !== null && wmiBytes >= 4_000_000_000) {
      vramMB = unavailable<number>(SRC_GPU, 'O WMI limita este valor a 4 GB e o driver não registrou o tamanho real.');
    } else {
      vramMB = verified(wmiBytes !== null ? Math.round(wmiBytes / 1024 ** 2) : null, SRC_GPU);
    }

    const h = num(c['horizontal']);
    const v = num(c['vertical']);
    const hz = num(c['refreshRate']);
    const display =
      h && v
        ? verified(`${h}x${v}${hz ? ` @ ${hz} Hz` : ''}`, SRC_GPU)
        : unavailable<string>(SRC_GPU, 'Nenhuma saída de vídeo ativa neste adaptador (ou o Windows não informou).');

    let pcieLink = unavailable<string>(SRC_NVSMI, 'Disponível apenas para GPUs NVIDIA, pelo nvidia-smi.');
    let resizableBar = unavailable<boolean>(SRC_NVSMI, 'Esta versão só deduz o Resizable BAR em GPUs NVIDIA.');
    let vbios = unavailable<string>(SRC_NVSMI, 'Disponível apenas para GPUs NVIDIA, pelo nvidia-smi.');

    if (vendor === 'NVIDIA') {
      if (!nvidia.found) {
        const reason = nvidia.reason;
        pcieLink = unavailable(SRC_NVSMI, reason);
        resizableBar = unavailable(SRC_NVSMI, reason);
        vbios = unavailable(SRC_NVSMI, reason);
      } else if (nv) {
        const g = nv.gpu;
        pcieLink =
          g.pcieGenCurrent !== null && g.pcieWidthCurrent !== null
            ? verified(
                `PCIe ${g.pcieGenCurrent}.0 x${g.pcieWidthCurrent} (máximo: ${g.pcieGenMax ?? '?'}.0 x${g.pcieWidthMax ?? '?'})`,
                SRC_NVSMI,
                'Em repouso a GPU pode reduzir a geração do link para economizar energia.'
              )
            : unavailable(SRC_NVSMI, 'O nvidia-smi não informou o link PCIe.');
        vbios = verified(g.vbios, SRC_NVSMI);
        const fb = nv.memory?.fbTotalMB ?? null;
        const bar1 = nv.memory?.bar1TotalMB ?? null;
        if (fb !== null && bar1 !== null) {
          if (bar1 >= fb * 0.95) {
            resizableBar = estimated(
              true,
              'nvidia-smi (janela BAR1 comparada com a VRAM)',
              `A janela BAR1 tem ${bar1} MiB e cobre a VRAM (${fb} MiB): comportamento de Resizable BAR ativo.`
            );
          } else if (bar1 <= 256) {
            resizableBar = estimated(
              false,
              'nvidia-smi (janela BAR1 comparada com a VRAM)',
              `A janela BAR1 tem apenas ${bar1} MiB para ${fb} MiB de VRAM: tamanho padrão sem Resizable BAR.`
            );
          } else {
            resizableBar = unavailable(
              'nvidia-smi (janela BAR1 comparada com a VRAM)',
              `A janela BAR1 (${bar1} MiB) é parcial em relação à VRAM (${fb} MiB); não dá para concluir com segurança.`
            );
          }
        } else {
          resizableBar = unavailable(SRC_NVSMI, 'O nvidia-smi não informou o tamanho da janela BAR1.');
        }
      } else {
        const reason = 'Esta GPU não foi encontrada na lista do nvidia-smi.';
        pcieLink = unavailable(SRC_NVSMI, reason);
        resizableBar = unavailable(SRC_NVSMI, reason);
        vbios = unavailable(SRC_NVSMI, reason);
      }
    }

    const windowsVersion = str(c['driverVersion']);
    return {
      id: `gpu${index}`,
      vendor: verified(vendor, ids ? 'Windows (ID PCI do dispositivo)' : SRC_GPU),
      name: verified(name, SRC_GPU),
      kind: estimated(
        kind,
        'Nome do adaptador',
        kind
          ? 'Deduzido do nome do adaptador; o Windows não informa se a GPU é integrada ou dedicada.'
          : 'O nome do adaptador não permite saber se a GPU é integrada ou dedicada.'
      ),
      driverVersion: nv?.gpu.driverVersion
        ? verified(nv.gpu.driverVersion, SRC_NVSMI, windowsVersion ? `Versão no Windows: ${windowsVersion}.` : undefined)
        : verified(windowsVersion, SRC_GPU),
      driverDate: verified(isoDate(c['driverDate']), SRC_GPU),
      vramMB,
      pciIds: verified(ids ? `${ids.vendor}:${ids.device}` : null, 'Windows (ID PCI do dispositivo)'),
      display,
      pcieLink,
      resizableBar,
      vbios
    };
  });
}

/* ───────── Memória RAM ───────── */
const round1 = (n: number) => Math.round(n * 10) / 10;

function channelLabels(modules: RawObj[]): string[] {
  const labels = new Set<string>();
  for (const m of modules) {
    const hit = /CHANNEL\s*([A-Z0-9]+)/i.exec(`${str(m['bank']) ?? ''} ${str(m['locator']) ?? ''}`);
    if (hit?.[1]) labels.add(hit[1].toUpperCase());
  }
  return [...labels];
}

export function normalizeMemory(root: RawObj | null, rootWhy: string): MemoryInfo {
  const raw = obj(root?.['memory']);
  const why = whyMissing(root, 'memory', rootWhy);
  if (!raw) {
    const none = <T extends string | number | boolean>(source = SRC_RAM) => unavailable<T>(source, why);
    return {
      totalGB: none(),
      type: none(),
      slotsUsed: none(),
      slotsTotal: none(),
      maxCapacityGB: none(),
      ratedSpeedMHz: none(),
      configuredSpeedMHz: none(),
      profileHint: none(),
      channels: none(),
      modules: []
    };
  }

  const rawModules = arr(raw['modules']);
  const modules: MemoryModule[] = rawModules.map((m, i) => {
    const typeCode = num(m['smbiosType']);
    const typeName = typeCode !== null ? SMBIOS_MEMORY_TYPES[typeCode] : undefined;
    const slot = [str(m['locator']), str(m['bank'])].filter(Boolean).join(' · ') || `Módulo ${i + 1}`;
    return {
      slot,
      capacityGB: round1((num(m['capacityBytes']) ?? 0) / GB),
      manufacturer: str(m['manufacturer']) ?? '—',
      partNumber: str(m['partNumber']) ?? '—',
      type:
        typeCode !== null && typeName === undefined
          ? unavailable(SRC_RAM, `Código de tipo de memória ${typeCode} não catalogado.`)
          : verified(typeName ?? null, SRC_RAM),
      ratedSpeedMHz: verified(num(m['speed']), SRC_RAM),
      configuredSpeedMHz: verified(num(m['configuredSpeed']), SRC_RAM)
    };
  });

  const installedGB = modules.reduce((sum, m) => sum + m.capacityGB, 0);
  const visibleKB = num(raw['totalVisibleKB']);
  const types = [...new Set(modules.map((m) => m.type.value).filter((t): t is string => typeof t === 'string'))];
  const rated = modules.map((m) => m.ratedSpeedMHz.value).filter((n): n is number => typeof n === 'number');
  const configured = modules.map((m) => m.configuredSpeedMHz.value).filter((n): n is number => typeof n === 'number');
  const ratedMin = rated.length ? Math.min(...rated) : null;
  const configuredMin = configured.length ? Math.min(...configured) : null;
  const speedNote =
    'O Windows rotula como "MHz", mas para DDR o valor é a taxa de transferência (MT/s). Com vários módulos, vale o mais lento.';

  const profileSource = 'Windows (velocidade configurada x velocidade informada pelo módulo)';
  let profileHint;
  if (ratedMin === null || configuredMin === null) {
    profileHint = unavailable<string>(profileSource, 'O Windows não informou as duas velocidades.');
  } else if (configuredMin > ratedMin) {
    profileHint = estimated(
      'provavelmente ativo',
      profileSource,
      `Configurada a ${configuredMin} contra ${ratedMin} informada pelo módulo: indica um perfil de memória (XMP/EXPO) em uso. É uma dedução, não uma leitura direta do perfil.`
    );
  } else if (configuredMin < ratedMin) {
    profileHint = estimated(
      'provavelmente inativo',
      profileSource,
      `Configurada a ${configuredMin}, abaixo dos ${ratedMin} informados pelo módulo: a memória pode estar numa velocidade padrão menor.`
    );
  } else {
    profileHint = unavailable<string>(
      profileSource,
      'Velocidade configurada igual à informada. O Windows não diz se o módulo tem um perfil XMP/EXPO mais rápido disponível.'
    );
  }

  const labels = channelLabels(rawModules);
  let channels;
  if (labels.length >= 2) {
    channels = estimated(
      `${labels.length} canais (${labels.join(', ')})`,
      'Rótulos de banco dos módulos (SMBIOS)',
      'Deduzido dos rótulos "CHANNEL" que o firmware grava em cada módulo; não é uma medição.'
    );
  } else if (rawModules.length === 1) {
    channels = estimated('canal único (1 módulo)', 'Quantidade de módulos', 'Há apenas um módulo instalado.');
  } else {
    channels = unavailable<string>(
      'Rótulos de banco dos módulos (SMBIOS)',
      'O firmware não identifica o canal de cada módulo; o Windows não informa a configuração de canais.'
    );
  }

  return {
    totalGB: verified(
      modules.length ? round1(installedGB) : visibleKB !== null ? round1(visibleKB / 1024 ** 2) : null,
      SRC_RAM,
      visibleKB !== null ? `O Windows enxerga ${round1(visibleKB / 1024 ** 2)} GB utilizáveis (parte fica reservada ao hardware).` : undefined
    ),
    type: types.length === 1 ? verified(types[0], SRC_RAM) : types.length > 1 ? estimated(types.join(' + '), SRC_RAM, 'Módulos de tipos diferentes.') : unavailable(SRC_RAM, 'O Windows não informou o tipo de memória.'),
    slotsUsed: verified(modules.length || null, SRC_RAM),
    slotsTotal: verified(num(raw['slots']), 'Windows (Win32_PhysicalMemoryArray)'),
    maxCapacityGB: verified(num(raw['maxCapacityKB']) !== null ? Math.round((num(raw['maxCapacityKB']) as number) / 1024 ** 2) : null, 'Windows (Win32_PhysicalMemoryArray)'),
    ratedSpeedMHz: verified(ratedMin, SRC_RAM, speedNote),
    configuredSpeedMHz: verified(configuredMin, SRC_RAM, speedNote),
    profileHint,
    channels,
    modules
  };
}

/* ───────── Armazenamento ───────── */
const HEALTH_PT: Record<string, string> = { Healthy: 'Saudável', Warning: 'Atenção', Unhealthy: 'Com problemas' };

export function normalizeStorage(root: RawObj | null, rootWhy: string, temp: TempInfo): StorageInfo {
  const raw = obj(root?.['storage']);
  const why = whyMissing(root, 'storage', rootWhy);
  if (!raw) return { disks: [], volumes: [], trim: unavailable('fsutil (DisableDeleteNotify)', why), temp };

  const adminNote = 'O Windows só informa este contador com privilégios de administrador ou se o disco o expõe.';
  const disks: DiskInfo[] = arr(raw['disks']).map((d, i) => {
    const media = str(d['mediaType']);
    const health = str(d['healthStatus']);
    return {
      id: `disk${str(d['deviceId']) ?? i}`,
      name: verified(str(d['friendlyName']), SRC_DISK),
      mediaType:
        media === 'SSD' || media === 'HDD'
          ? verified(media, SRC_DISK)
          : unavailable(SRC_DISK, 'O Windows não identificou se o disco é SSD ou HDD.'),
      bus: verified(str(d['busType']), SRC_DISK),
      sizeGB: verified(num(d['sizeBytes']) !== null ? Math.round((num(d['sizeBytes']) as number) / 1e9) : null, SRC_DISK, 'Capacidade em GB decimais, como no rótulo do fabricante.'),
      health: verified(health ? (HEALTH_PT[health] ?? health) : null, SRC_DISK),
      temperatureC: verified(num(d['temperature']), 'Windows (Get-StorageReliabilityCounter)', undefined, adminNote),
      wearPct: verified(num(d['wear']), 'Windows (Get-StorageReliabilityCounter)', undefined, adminNote),
      powerOnHours: verified(num(d['powerOnHours']), 'Windows (Get-StorageReliabilityCounter)', undefined, adminNote),
      partitionStyle: verified(str(d['partitionStyle']), 'Windows (Get-Disk)'),
      isSystemDisk: verified(flag(d['isSystem']), 'Windows (Get-Disk)')
    };
  });

  const volumes: VolumeInfo[] = arr(raw['volumes']).map((v) => {
    const size = num(v['sizeBytes']) ?? 0;
    const free = num(v['freeBytes']) ?? 0;
    return {
      letter: str(v['letter']) ?? '?',
      fileSystem: str(v['fileSystem']) ?? '—',
      sizeGB: round1(size / 1e9),
      freeGB: round1(free / 1e9),
      freePct: size > 0 ? round1((free / size) * 100) : 0,
      health: HEALTH_PT[str(v['health']) ?? ''] ?? str(v['health']) ?? '—'
    };
  });

  const trimDisabled = num(raw['trimDisabled']);
  return {
    disks,
    volumes,
    temp,
    trim:
      trimDisabled === null
        ? unavailable('fsutil (DisableDeleteNotify)', 'Não foi possível consultar o estado do TRIM.')
        : verified(trimDisabled === 0, 'fsutil (DisableDeleteNotify)', 'Estado do TRIM em NTFS.')
  };
}
