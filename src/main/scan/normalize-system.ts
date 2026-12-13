import { MANAGED_SERVICE_NAMES, SERVICE_START_TYPES } from '@shared/managed-services';
import { VISUAL_EFFECT_IDS, type VisualEffectId } from '@shared/visual-effects';
import type {
  DriverEntry,
  Fact,
  SoftwareInfo,
  GpuInfo,
  GpuSensors,
  OsInfo,
  PowerInfo,
  ProcessesInfo,
  SecurityInfo,
  SensorsInfo,
  ServicesInfo,
  StartupEntry
} from '@shared/scan';
import { estimated, unavailable, verified } from './fact';
import { POWER_PLANS, scrubRegistryLocation, scrubUserPath } from './knowledge';
import { isoDate } from './normalize-hardware';
import type { NvidiaGpu, NvidiaResult } from './nvidia-smi';
import { arr, flag, num, obj, sectionError, str, type RawObj } from './raw';

const SRC_OS = 'Windows (Win32_OperatingSystem)';
const SRC_REG = 'Registro do Windows';
const DAY_MS = 86_400_000;
const round1 = (n: number) => Math.round(n * 10) / 10;

function whyMissing(root: RawObj | null, section: string, fallback: string): string {
  return sectionError(root, section) ?? fallback;
}

/* ───────── Windows ───────── */
export function normalizeOs(root: RawObj | null, rootWhy: string, now: number): OsInfo {
  const raw = obj(root?.['os']);
  const why = whyMissing(root, 'os', rootWhy);
  if (!raw) {
    const none = <T extends string | number | boolean>(source = SRC_OS) => unavailable<T>(source, why);
    return {
      name: none(),
      edition: none(),
      displayVersion: none(),
      build: none(),
      architecture: none(),
      installDate: none(),
      lastBoot: none(),
      uptimeDays: none(),
      fastStartup: none(),
      lastBootDurationSec: none(),
      language: none()
    };
  }

  const caption = str(raw['caption'])?.replace(/^Microsoft\s+/i, '') ?? null;
  const buildNumber = str(raw['buildNumber']);
  const ubr = str(raw['ubr']);
  const lastBootIso = str(raw['lastBoot']);
  const lastBootMs = lastBootIso ? Date.parse(lastBootIso) : NaN;
  const eventIso = str(raw['bootEventAt']);
  const eventMs = eventIso ? Date.parse(eventIso) : NaN;
  const bootSeconds = num(raw['bootSeconds']);

  // O tempo de boot só vale se o evento pertence à inicialização ATUAL (registrado logo após ela).
  const bootSource = 'Windows (log Diagnostics-Performance, evento 100)';
  let lastBootDurationSec;
  if (bootSeconds === null || Number.isNaN(eventMs)) {
    lastBootDurationSec = unavailable<number>(
      bootSource,
      'O Windows não registrou a duração da inicialização (diagnóstico de desempenho desativado ou sem permissão para ler o log).'
    );
  } else if (Number.isNaN(lastBootMs) || eventMs < lastBootMs || eventMs - lastBootMs > 30 * 60_000) {
    lastBootDurationSec = unavailable<number>(
      bootSource,
      `O último registro do Windows (${new Date(eventMs).toLocaleDateString('pt-BR')}) é de outra inicialização, não da atual; por isso não é usado.`
    );
  } else {
    lastBootDurationSec = verified(bootSeconds, bootSource);
  }

  return {
    name: verified(caption, SRC_OS),
    edition: verified(str(raw['editionId']), SRC_REG),
    displayVersion: verified(str(raw['displayVersion']), SRC_REG),
    build: verified(buildNumber ? (ubr ? `${buildNumber}.${ubr}` : buildNumber) : null, `${SRC_OS} + registro`),
    architecture: verified(str(raw['architecture']), SRC_OS),
    installDate: verified(isoDate(raw['installDate']), SRC_OS),
    lastBoot: verified(lastBootIso, SRC_OS),
    uptimeDays: Number.isNaN(lastBootMs)
      ? unavailable(SRC_OS, 'Sem a data da última inicialização não dá para calcular.')
      : verified(round1(Math.max(0, now - lastBootMs) / DAY_MS), SRC_OS, 'Calculado a partir da data da última inicialização.'),
    fastStartup: verified(
      flag(raw['fastStartup']),
      SRC_REG,
      'Com a inicialização rápida, "Desligar" hiberna o núcleo do Windows em vez de reiniciá-lo por completo.',
      'A chave HiberbootEnabled não existe neste sistema.'
    ),
    lastBootDurationSec,
    language: verified(str(raw['locale']), 'Windows (idioma da interface)')
  };
}

/* ───────── Energia e jogos ───────── */
export function normalizePower(root: RawObj | null, rootWhy: string): PowerInfo {
  const raw = obj(root?.['power']);
  const why = whyMissing(root, 'power', rootWhy);
  if (!raw) {
    const none = <T extends string | number | boolean>() => unavailable<T>('Windows (powercfg / registro)', why);
    return {
      planName: none(),
      planKind: none(),
      cpuMinPctAC: none(),
      cpuMaxPctAC: none(),
      hags: none(),
      gameMode: none(),
      gameDvr: none(),
      usbSelectiveSuspendAC: none(),
      mouseAccelerationLevel: none(),
      effects: Object.fromEntries(VISUAL_EFFECT_IDS.map((id) => [id, none<boolean>()])) as Record<VisualEffectId, Fact<boolean>>
    };
  }

  const guid = str(raw['planGuid']);
  const known = guid ? POWER_PLANS[guid] : undefined;
  const hags = num(raw['hwSchMode']);
  const missingKey = 'A chave não existe: o Windows não registrou uma escolha explícita.';
  return {
    planName: verified(str(raw['planName']), 'Windows (Win32_PowerPlan)'),
    planKind: guid
      ? verified(known?.kind ?? 'personalizado', 'Windows (GUID do plano de energia)', known ? undefined : 'Plano que não é um dos quatro planos padrão do Windows (criado por fabricante, ferramenta ou usuário).')
      : unavailable('Windows (GUID do plano de energia)', 'O Windows não informou o plano ativo.'),
    cpuMinPctAC: verified(num(raw['cpuMinPctAC']), 'Windows (powercfg)'),
    cpuMaxPctAC: verified(num(raw['cpuMaxPctAC']), 'Windows (powercfg)'),
    hags:
      hags === 2
        ? verified(true, `${SRC_REG} (HwSchMode)`)
        : hags === 1
          ? verified(false, `${SRC_REG} (HwSchMode)`)
          : unavailable(`${SRC_REG} (HwSchMode)`, `${missingKey} O estado efetivo depende do driver e da GPU.`),
    gameMode: verified(flag(raw['gameMode']), `${SRC_REG} (GameBar)`, undefined, missingKey),
    gameDvr: verified(flag(raw['gameDvr']), `${SRC_REG} (GameConfigStore)`, undefined, missingKey),
    usbSelectiveSuspendAC: verified(usbIndex(raw['usbSelectiveSuspendAC']), 'Windows (powercfg)', undefined, 'O powercfg não informou o valor desta configuração no plano ativo.'),
    mouseAccelerationLevel: verified(mouseLevel(raw['mouseAccelerationLevel']), `${SRC_REG} (Control Panel\\Mouse)`, undefined, 'O Windows não registrou o nível de aceleração do mouse.'),
    effects: Object.fromEntries(VISUAL_EFFECT_IDS.map((id) => [id, verified(flag(obj(raw['effects'])?.[id]), EFFECT_SOURCE[id], undefined, 'O Windows não informou este efeito visual.')])) as Record<
      VisualEffectId,
      Fact<boolean>
    >
  };
}

/**
 * De onde vem cada efeito visual. A animação de minimizar e restaurar sai do registro (MinAnimate, o valor que SPI_SETANIMATION
 * guarda), porque SystemInformation.IsMinimizeRestoreAnimationEnabled respondeu "desligada" com ela ligada (ver collect-system.ps1).
 */
const SRC_SYSINFO = '.NET (System.Windows.Forms.SystemInformation, que consulta SystemParametersInfo)';
const EFFECT_SOURCE: Record<VisualEffectId, string> = {
  minimizeRestore: `${SRC_REG} (Control Panel\\Desktop\\WindowMetrics, MinAnimate)`,
  menu: SRC_SYSINFO,
  tooltip: SRC_SYSINFO,
  comboBox: SRC_SYSINFO,
  listBox: SRC_SYSINFO,
  selectionFade: SRC_SYSINFO
};

/** Índice da suspensão seletiva de USB: só 0 (desativada) e 1 (ativada) existem; qualquer outro valor é tratado como não lido. */
const usbIndex = (v: unknown): number | null => {
  const n = num(v);
  return n === 0 || n === 1 ? n : null;
};
/** Nível de aceleração do mouse: 0, 1 ou 2 (a Microsoft descreve os três no mouse_event). */
const mouseLevel = (v: unknown): number | null => {
  const n = num(v);
  return n === 0 || n === 1 || n === 2 ? n : null;
};

/* ───────── Segurança ───────── */
export function normalizeSecurity(root: RawObj | null, rootWhy: string): SecurityInfo {
  const raw = obj(root?.['security']);
  const why = whyMissing(root, 'security', rootWhy);
  if (!raw) {
    const none = <T extends string | number | boolean>() => unavailable<T>('Windows', why);
    return {
      defender: none(),
      defenderRealtime: none(),
      firewall: none(),
      uac: none(),
      tpm: none(),
      vbs: none(),
      hvci: none(),
      antivirus: none(),
      antivirusNames: []
    };
  }

  const defender = obj(raw['defender']);
  const firewall = obj(raw['firewall']);
  const guard = obj(raw['deviceGuard']);
  const tpm = obj(raw['tpm']);
  const defenderWhy =
    'Não foi possível consultar o Defender: ele pode estar desinstalado, desativado por política ou exigir administrador.';
  // Códigos dos serviços de segurança em execução (2 = integridade de memória/HVCI). O PowerShell
  // pode devolver um número solto em vez de uma lista de um item.
  const runningRaw = guard?.['running'];
  const runningCodes = (Array.isArray(runningRaw) ? runningRaw : runningRaw != null ? [runningRaw] : []).map(Number);
  const vbsStatus = guard ? num(guard['vbsStatus']) : null;
  const avSrc = 'Windows (Centro de Segurança, AntiVirusProduct)';
  const avRaw = raw['antivirusProducts'];
  const antivirusNames = (Array.isArray(avRaw) ? avRaw : typeof avRaw === 'string' ? [avRaw] : []).filter(
    (n): n is string => typeof n === 'string' && n.trim() !== ''
  );
  const avQueried = Array.isArray(avRaw) || typeof avRaw === 'string';

  return {
    defender: defender ? verified(flag(defender['antivirusEnabled']), 'Windows (Get-MpComputerStatus)') : unavailable('Windows (Get-MpComputerStatus)', defenderWhy),
    defenderRealtime: defender ? verified(flag(defender['realtime']), 'Windows (Get-MpComputerStatus)') : unavailable('Windows (Get-MpComputerStatus)', defenderWhy),
    firewall: firewall
      ? verified(flag(firewall['allEnabled']), 'Windows (Get-NetFirewallProfile)', 'Verdadeiro quando os perfis de domínio, privado e público estão ativos.')
      : unavailable('Windows (Get-NetFirewallProfile)', 'Não foi possível consultar o Firewall do Windows.'),
    uac: verified(flag(raw['uac']), `${SRC_REG} (EnableLUA)`),
    tpm: tpm
      ? verified(`TPM ${(str(tpm['specVersion']) ?? '').split(',')[0] ?? ''}`.trim(), 'Windows (Win32_Tpm)')
      : unavailable('Windows (Win32_Tpm)', 'Ler o TPM exige administrador, ou este computador não tem TPM.'),
    vbs: guard && vbsStatus !== null ? verified(vbsStatus === 2, 'Windows (Win32_DeviceGuard)') : unavailable('Windows (Win32_DeviceGuard)', 'Não foi possível consultar a segurança baseada em virtualização.'),
    antivirus: avQueried
      ? verified(
          antivirusNames.length > 0 ? antivirusNames.join('; ') : 'nenhum registrado',
          avSrc,
          'Produtos registrados no Centro de Segurança; isso não informa se estão ativos e atualizados.'
        )
      : unavailable(avSrc, 'Não foi possível consultar o Centro de Segurança do Windows.'),
    antivirusNames,
    hvci: guard ? verified(runningCodes.includes(2), 'Windows (Win32_DeviceGuard)', 'Verdadeiro quando o serviço de integridade de memória (HVCI) está em execução.') : unavailable('Windows (Win32_DeviceGuard)', 'Não foi possível consultar a integridade de memória.')
  };
}

/* ───────── Inicialização, serviços e processos ───────── */
export function normalizeStartup(root: RawObj | null, homeDir: string): StartupEntry[] {
  const seen = new Set<string>();
  const entries: StartupEntry[] = [];
  for (const e of arr(root?.['startup'])) {
    const entry: StartupEntry = {
      name: str(e['name']) ?? '(sem nome)',
      exePath: scrubUserPath(str(e['exePath']) ?? '', homeDir),
      publisher: str(e['publisher']),
      location: scrubRegistryLocation(str(e['location']) ?? ''),
      enabled: flag(e['enabled']) ?? true
    };
    // Contas de sistema diferentes registram a mesma entrada; depois de anonimizar elas ficam idênticas.
    const key = `${entry.name}|${entry.exePath}|${entry.location}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
  }
  return entries;
}

export function normalizeServices(root: RawObj | null, rootWhy: string, homeDir: string): ServicesInfo {
  const raw = obj(root?.['services']);
  const why = whyMissing(root, 'services', rootWhy);
  const src = 'Windows (Win32_Service)';
  if (!raw) {
    return {
      total: unavailable(src, why),
      autoStart: unavailable(src, why),
      autoStartRunning: unavailable(src, why),
      thirdParty: [],
      managed: []
    };
  }
  // Só entram os serviços da lista fixa do Mago e só tipos de início conhecidos; qualquer outra coisa é descartada (nunca vira argumento).
  const seenManaged = new Set<string>();
  const managed: ServicesInfo['managed'] = [];
  for (const m of arr(raw['managed'])) {
    const name = str(m['name']);
    const startType = str(m['startType']);
    if (name === null || !MANAGED_SERVICE_NAMES.includes(name) || seenManaged.has(name)) continue;
    seenManaged.add(name);
    managed.push({
      name,
      startType: (SERVICE_START_TYPES as readonly string[]).includes(startType ?? '') ? (startType as string) : 'Unknown',
      state: (str(m['state']) ?? 'Unknown').slice(0, 30)
    });
  }
  return {
    total: verified(num(raw['total']), src),
    autoStart: verified(num(raw['autoStart']), src),
    autoStartRunning: verified(num(raw['autoStartRunning']), src),
    thirdParty: arr(raw['thirdParty']).map((s) => ({
      name: str(s['name']) ?? '',
      displayName: str(s['displayName']) ?? str(s['name']) ?? '',
      state: str(s['state']) ?? '',
      startMode: str(s['startMode']) ?? '',
      exePath: scrubUserPath(str(s['exePath']) ?? '', homeDir)
    })),
    managed
  };
}

export function normalizeProcesses(root: RawObj | null, rootWhy: string): ProcessesInfo {
  const raw = obj(root?.['processes']);
  const why = whyMissing(root, 'processes', rootWhy);
  const src = 'Windows (Get-Process)';
  if (!raw) return { count: unavailable(src, why), topMemory: [] };
  return {
    count: verified(num(raw['count']), src),
    topMemory: arr(raw['topMemory']).map((p) => ({
      name: str(p['name']) ?? '',
      instances: num(p['instances']) ?? 1,
      memoryMB: num(p['memoryMB']) ?? 0
    }))
  };
}

/* ───────── Drivers ───────── */
export function normalizeDrivers(driversRoot: RawObj | null, now: number): DriverEntry[] {
  return arr(driversRoot?.['drivers'])
    .filter((d) => str(d['device']) !== null)
    .map((d) => {
      const iso = str(d['date']);
      const ms = iso ? Date.parse(iso) : NaN;
      return {
        device: str(d['device']) ?? '',
        category: str(d['category']) ?? '',
        manufacturer: str(d['manufacturer']) ?? '—',
        version: str(d['version']) ?? '—',
        dateISO: Number.isNaN(ms) ? null : (iso ?? null),
        ageDays: Number.isNaN(ms) ? null : Math.max(0, Math.floor((now - ms) / DAY_MS)),
        inf: str(d['inf']) ?? ''
      };
    });
}

/* ───────── Sensores e uso ───────── */
const SRC_PERF = 'Windows (WMI Win32_PerfFormattedData)';
const SRC_NVSMI = 'nvidia-smi';

function nvidiaSensors(gpuId: string, g: NvidiaGpu): GpuSensors {
  return {
    gpuId,
    temperatureC: verified(g.temperatureC, SRC_NVSMI),
    utilizationPct: verified(g.utilizationPct, SRC_NVSMI),
    coreClockMHz: verified(g.coreClockMHz, SRC_NVSMI),
    memoryClockMHz: verified(g.memoryClockMHz, SRC_NVSMI),
    powerW: verified(g.powerW, SRC_NVSMI),
    fanPct: verified(g.fanPct, SRC_NVSMI, undefined, 'A GPU não informou a rotação da ventoinha (ou não tem ventoinha própria).'),
    memoryUsedMB: verified(g.memoryUsedMB, SRC_NVSMI)
  };
}

export function normalizeSensors(
  sensorsRoot: RawObj | null,
  sensorsWhy: string,
  totalMemoryKB: number | null,
  gpus: GpuInfo[],
  nvidia: NvidiaResult
): SensorsInfo {
  const sample = num(sensorsRoot?.['seconds']) ?? 0;
  const none = <T extends string | number | boolean>(note = sensorsWhy) => unavailable<T>(SRC_PERF, note);
  const has = sensorsRoot !== null;

  const utility = num(sensorsRoot?.['cpuUtilityPct']);
  const performance = num(sensorsRoot?.['cpuPerformancePct']);
  const nominal = num(sensorsRoot?.['cpuNominalMHz']);
  const available = num(sensorsRoot?.['memoryAvailableMB']);

  const memoryUsed =
    available !== null && totalMemoryKB !== null && totalMemoryKB > 0
      ? round1(Math.max(0, 100 - (available * 1024 * 100) / totalMemoryKB))
      : null;

  const gpuSensors: GpuSensors[] = gpus.map((gpu, i) => {
    if (gpu.vendor.value === 'NVIDIA' && nvidia.found) {
      const ordinal = gpus.slice(0, i).filter((g) => g.vendor.value === 'NVIDIA').length;
      const name = typeof gpu.name.value === 'string' ? gpu.name.value.toLowerCase() : '';
      const hit = nvidia.gpus.find((g) => g.name.toLowerCase() === name) ?? nvidia.gpus[ordinal];
      if (hit) return nvidiaSensors(gpu.id, hit);
    }
    const reason =
      gpu.vendor.value === 'NVIDIA' && !nvidia.found
        ? nvidia.reason
        : 'Os sensores desta GPU ainda não são lidos: esta versão só lê sensores de GPUs NVIDIA (nvidia-smi).';
    const na = <T extends string | number | boolean>() => unavailable<T>('Sensores da GPU', reason);
    return {
      gpuId: gpu.id,
      temperatureC: na(),
      utilizationPct: na(),
      coreClockMHz: na(),
      memoryClockMHz: na(),
      powerW: na(),
      fanPct: na(),
      memoryUsedMB: na()
    };
  });

  return {
    sampleSeconds: sample,
    cpuLoadPct: has ? verified(utility, SRC_PERF, `Média de ${sample} amostras de 1 s (% Processor Utility).`) : none(),
    cpuFrequencyMHz:
      has && nominal !== null && performance !== null
        ? estimated(
            Math.round((nominal * performance) / 100),
            SRC_PERF,
            'Calculado: frequência nominal x % de desempenho do processador. Aproxima o clock médio; não é uma leitura direta.'
          )
        : none('Sem as duas leituras (frequência nominal e % de desempenho) não dá para estimar o clock.'),
    cpuTemperatureC: unavailable(
      'Windows',
      'O Windows não expõe a temperatura da CPU sem um driver de sensor. Uma integração opcional com ferramenta de sensores está planejada.'
    ),
    memoryUsedPct:
      memoryUsed !== null
        ? verified(memoryUsed, SRC_PERF, 'Calculado: memória física total menos a disponível.')
        : none('Faltou o total de memória ou a memória disponível.'),
    memoryAvailableMB: has ? verified(available, SRC_PERF) : none(),
    diskBusyPct: has ? verified(num(sensorsRoot?.['diskBusyPct']), SRC_PERF) : none(),
    gpus: gpuSensors,
    topCpu: arr(sensorsRoot?.['topCpu']).map((p) => ({ name: str(p['name']) ?? '', cpuPct: num(p['cpuPct']) ?? 0 }))
  };
}

/* ───────── Software de plataforma de fabricante ───────── */
export function normalizeSoftware(root: RawObj | null, rootWhy: string): SoftwareInfo {
  const raw = obj(root?.['software']);
  const why = whyMissing(root, 'software', rootWhy);
  const src = 'Registro do Windows (lista de programas instalados)';
  if (!raw) return { amdChipset: unavailable(src, why), amdAdrenalin: unavailable(src, why) };
  const note =
    'Procura o pacote na lista de programas instalados. A ausência do pacote não prova a ausência do driver: o Windows ou o fabricante da placa podem ter instalado componentes equivalentes.';
  const present = (key: string) => {
    const value = flag(raw[key]);
    // Só "instalado" é uma certeza; "não encontrado" carrega a ressalva.
    return value === true ? verified(true, src) : value === false ? verified(false, src, note) : unavailable<boolean>(src, 'Não foi possível ler a lista de programas.');
  };
  return { amdChipset: present('amdChipset'), amdAdrenalin: present('amdAdrenalin') };
}
