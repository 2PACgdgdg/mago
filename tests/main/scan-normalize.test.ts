import { describe, expect, it } from 'vitest';
import { SCAN_SCHEMA, type ScanResult } from '../../src/shared/scan';
import { ScriptError } from '../../src/main/scan/runner';
import { Scanner } from '../../src/main/scan/scanner';
import { fixtureNvidia, HOME, NOW, runFixtureScan, type Raw } from './helpers/scan-fixtures';

describe('análise do computador de referência (AMD Ryzen 9 7900X + RTX 5060, ASUS TUF B650M)', () => {
  let scan: ScanResult;
  let progress: number[];
  it('executa', async () => {
    ({ scan, progress } = await runFixtureScan());
    expect(scan.sections.map((s) => s.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  });

  it('placa-mãe: lê o que o Windows informa e marca como estimado o que é dedução', () => {
    expect(scan.board.manufacturer).toMatchObject({ value: 'ASUSTeK COMPUTER INC.', confidence: 'verified' });
    expect(scan.board.model.value).toBe('TUF GAMING B650M-E WIFI');
    expect(scan.board.chipset).toMatchObject({ value: 'B650', confidence: 'estimated' });
    expect(scan.board.chipset.note).toMatch(/nome da placa/);
    expect(scan.board.firmware).toMatchObject({ value: 'UEFI', confidence: 'estimated' });
    expect(scan.board.secureBoot).toMatchObject({ value: true, confidence: 'verified' });
    expect(scan.board.biosDate.value).toBe('2025-07-14');
  });

  it('placa-mãe: texto genérico do firmware não é tratado como dado', () => {
    // O fixture traz "System Product Name" como modelo do sistema.
    expect(scan.board.systemModel).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(scan.board.systemModel.note).toMatch(/genérico/);
  });

  it('CPU: família/modelo lidos, arquitetura deduzida de tabela', () => {
    expect(scan.cpu.vendor.value).toBe('AMD');
    expect(scan.cpu.family).toMatchObject({ value: 25, confidence: 'verified' });
    expect(scan.cpu.model.value).toBe(97);
    expect(scan.cpu.architecture).toMatchObject({ value: 'Zen 4 (Raphael)', confidence: 'estimated' });
    expect(scan.cpu.generation).toMatchObject({ value: 'Ryzen 7000', confidence: 'estimated' });
    expect(scan.cpu.cores.value).toBe(12);
    expect(scan.cpu.threads.value).toBe(24);
    expect(scan.cpu.socket.value).toBe('AM5');
  });

  it('GPUs: integrada AMD + dedicada NVIDIA, cada uma com as suas regras', () => {
    expect(scan.gpus).toHaveLength(2);
    const [igpu, dgpu] = scan.gpus;
    expect(igpu?.vendor.value).toBe('AMD');
    expect(igpu?.kind).toMatchObject({ value: 'integrada', confidence: 'estimated' });
    expect(dgpu?.vendor.value).toBe('NVIDIA');
    expect(dgpu?.kind.value).toBe('dedicada');
    // recursos que só existem para NVIDIA não são "inventados" para a integrada
    expect(igpu?.resizableBar.confidence).toBe('unavailable');
    expect(igpu?.pcieLink.confidence).toBe('unavailable');
  });

  it('GPU NVIDIA: VRAM do nvidia-smi (o WMI trava em 4 GB) e driver no formato da NVIDIA', () => {
    const dgpu = scan.gpus[1]!;
    expect(dgpu.vramMB).toMatchObject({ value: 8151, confidence: 'verified', source: 'nvidia-smi' });
    expect(dgpu.driverVersion.value).toBe('617.42');
    expect(dgpu.driverVersion.note).toMatch(/32\.0\.16\.1742/);
    expect(dgpu.pciIds.value).toBe('10DE:2D05');
    expect(dgpu.display.value).toBe('1920x1080 @ 143 Hz');
  });

  it('GPU NVIDIA: Resizable BAR é deduzido do BAR1 e rotulado como estimado', () => {
    expect(scan.gpus[1]!.resizableBar).toMatchObject({ value: true, confidence: 'estimated' });
    expect(scan.gpus[1]!.resizableBar.note).toMatch(/8192 MiB.*8151 MiB/);
  });

  it('GPU integrada: VRAM vem do registro do driver (64 bits), com a ressalva da memória compartilhada', () => {
    const igpu = scan.gpus[0]!;
    expect(igpu.vramMB.value).toBe(512);
    expect(igpu.vramMB.source).toMatch(/Registro do driver/);
    expect(igpu.vramMB.note).toMatch(/compartilhada/);
  });

  it('memória: DDR5 2x16 GB, dual channel deduzido dos rótulos e perfil XMP/EXPO deduzido das velocidades', () => {
    const m = scan.memory;
    expect(m.type.value).toBe('DDR5');
    expect(m.totalGB.value).toBe(32);
    expect(m.slotsUsed.value).toBe(2);
    expect(m.slotsTotal.value).toBe(4);
    expect(m.configuredSpeedMHz.value).toBe(5200);
    expect(m.ratedSpeedMHz.value).toBe(4800);
    expect(m.profileHint).toMatchObject({ value: 'provavelmente ativo', confidence: 'estimated' });
    expect(m.channels).toMatchObject({ value: '2 canais (A, B)', confidence: 'estimated' });
    expect(m.modules).toHaveLength(2);
    expect(m.modules[0]).toMatchObject({ capacityGB: 16, manufacturer: 'Kingston', partNumber: 'KF552C40-16' });
  });

  it('armazenamento: 2 NVMe, TRIM ativo, contadores de saúde lidos', () => {
    expect(scan.storage.disks).toHaveLength(2);
    expect(scan.storage.disks[0]).toMatchObject({
      mediaType: { value: 'SSD' },
      bus: { value: 'NVMe' },
      health: { value: 'Saudável' },
      isSystemDisk: { value: true }
    });
    expect(scan.storage.disks[0]!.sizeGB.value).toBe(1000);
    expect(scan.storage.trim).toMatchObject({ value: true, confidence: 'verified' });
    expect(scan.storage.volumes.map((v) => v.letter).sort()).toEqual(['C', 'D', 'J']);
    // contador que o disco/Windows não entregou → indisponível, com a explicação
    expect(scan.storage.disks[0]!.powerOnHours).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(scan.storage.disks[0]!.powerOnHours.note).toMatch(/administrador/);
  });

  it('Windows: versão e idioma da interface; tempo de boot de outra sessão é recusado', () => {
    expect(scan.os.name.value).toBe('Windows 11 Pro');
    expect(scan.os.displayVersion.value).toBe('25H2');
    expect(scan.os.build.value).toBe('26200.8457');
    expect(scan.os.language.value).toBe('pt-BR');
    expect(scan.os.fastStartup.value).toBe(false);
    expect(scan.os.uptimeDays.value).toBeCloseTo(0.01, 1);
    expect(scan.os.lastBootDurationSec).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(scan.os.lastBootDurationSec.note).toMatch(/outra inicialização/);
  });

  it('energia: plano personalizado é reconhecido como tal, sem presumir o seu conteúdo', () => {
    expect(scan.power.planName.value).toBe('Revision - Ultra Performance');
    expect(scan.power.planKind.value).toBe('personalizado');
    expect(scan.power.cpuMaxPctAC.value).toBe(100);
    expect(scan.power.hags.confidence).toBe('unavailable');
  });

  it('segurança: o que o Windows não respondeu fica indisponível, o que respondeu fica verificado', () => {
    expect(scan.security.defender).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(scan.security.uac).toMatchObject({ value: false, confidence: 'verified' });
    expect(scan.security.firewall.value).toBe(true);
    expect(scan.security.tpm.value).toBe('TPM 2.0');
    expect(scan.security.vbs.value).toBe(true);
    expect(scan.security.hvci.value).toBe(false);
  });

  it('inicialização: sem duplicatas, sem SID e sem o nome de usuário', () => {
    const names = scan.startup.map((s) => `${s.name}|${s.location}`);
    expect(new Set(names).size).toBe(names.length);
    expect(scan.startup.find((s) => s.name === 'OneDriveSetup')?.location).toBe('HKU\\(conta de sistema)\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run');
    const discord = scan.startup.find((s) => s.name === 'Chat App');
    expect(discord?.exePath).toBe('%USERPROFILE%\\AppData\\Local\\ChatApp\\Update.exe');
    expect(discord?.location.startsWith('HKCU\\')).toBe(true);
    expect(discord?.enabled).toBe(false);
    expect(JSON.stringify(scan)).not.toMatch(/tester|S-1-5-21/i);
  });

  it('sensores: cargas medidas; temperatura da CPU é declarada indisponível; GPU NVIDIA lida pelo nvidia-smi', () => {
    expect(scan.sensors.cpuLoadPct.confidence).toBe('verified');
    expect(scan.sensors.cpuFrequencyMHz.confidence).toBe('estimated');
    expect(scan.sensors.cpuTemperatureC).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(scan.sensors.cpuTemperatureC.note).toMatch(/driver de sensor/);
    const [igpu, dgpu] = scan.sensors.gpus;
    expect(igpu?.temperatureC.confidence).toBe('unavailable');
    expect(dgpu?.temperatureC).toMatchObject({ confidence: 'verified', source: 'nvidia-smi' });
    expect(dgpu?.powerW.value).toBeGreaterThan(0);
  });

  it('completude: soma coerente e todo indisponível com motivo', () => {
    const c = scan.completeness;
    expect(c.unavailableItems).toHaveLength(c.unavailable);
    expect(c.verified).toBeGreaterThan(c.estimated);
    expect(c.unavailableItems.every((i) => i.reason.length > 10)).toBe(true);
    expect(c.unavailableItems.map((i) => i.field)).toContain('Temperatura da CPU');
  });

  it('observações: fatos neutros, e "atenção" só para estados objetivamente notáveis', () => {
    const ids = scan.observations.map((o) => o.id);
    expect(ids).toContain('gpu.multiplas');
    expect(ids).toContain('gpu.rebar-ativo.gpu1');
    expect(ids).toContain('memoria.perfil-ativo');
    expect(ids).toContain('seguranca.uac-off');
    expect(scan.observations.find((o) => o.id === 'seguranca.uac-off')?.severity).toBe('attention');
    // o volume D: tem 47% livre: não é "pouco espaço"
    expect(ids.some((id) => id.startsWith('armazenamento.espaco'))).toBe(false);
    // nenhuma observação dá ordem de alteração
    expect(scan.observations.every((o) => !/\b(desative|ative|altere|remova|instale)\b/i.test(`${o.title} ${o.detail}`))).toBe(true);
  });

  it('progresso: nunca regride e termina em 100%', () => {
    expect(progress.at(-1)).toBe(1);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
  });

  it('o resultado é serializável sem perdas', () => {
    expect(JSON.parse(JSON.stringify(scan))).toEqual(scan);
  });
});

describe('quando coletas falham ou trazem dados incompletos', () => {
  it('uma coleta que falha não derruba a análise: vira "indisponível" com o motivo', async () => {
    const { scan } = await runFixtureScan({
      mutations: { 'collect-hardware.ps1': new ScriptError('timeout', 'O script collect-hardware.ps1 excedeu o tempo limite.') }
    });
    expect(scan.sections.find((s) => s.id === 'hardware')).toMatchObject({ status: 'failed' });
    expect(scan.cpu.name).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(scan.cpu.name.note).toMatch(/tempo limite/);
    expect(scan.memory.totalGB.confidence).toBe('unavailable');
    expect(scan.storage.disks).toEqual([]);
    // as demais coletas seguem valendo
    expect(scan.os.name.value).toBe('Windows 11 Pro');
    expect(scan.observations.some((o) => o.id === 'analise.hardware' && o.severity === 'attention')).toBe(true);
  });

  it('erro parcial dentro do script: só a seção afetada fica indisponível', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-hardware.ps1': (raw: Raw) => {
          delete raw['memory'];
          raw['errors'] = [{ section: 'memory', message: 'Acesso negado' }];
        }
      }
    });
    expect(scan.sections.find((s) => s.id === 'hardware')).toMatchObject({ status: 'partial' });
    expect(scan.memory.totalGB.confidence).toBe('unavailable');
    expect(scan.memory.totalGB.note).toBe('Acesso negado');
    expect(scan.cpu.name.confidence).toBe('verified');
  });

  it('script que devolve formato inesperado é tratado como falha, sem exceção', async () => {
    const scanner = new Scanner({
      runner: { run: async () => ({ json: ['não é um objeto'], durationMs: 1 }) },
      nvidia: fixtureNvidia(),
      appVersion: 't',
      now: () => NOW,
      homeDir: HOME
    });
    const scan = await scanner.run();
    expect(scan.sections.filter((s) => s.id !== 'nvidia').every((s) => s.status === 'failed')).toBe(true);
    expect(scan.cpu.name.confidence).toBe('unavailable');
  });

  it('cancelar interrompe a análise (nada é devolvido)', async () => {
    const controller = new AbortController();
    const scanner = new Scanner({
      runner: {
        run: (_script, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () => reject(new ScriptError('cancelled', 'Análise cancelada.')));
          })
      },
      nvidia: fixtureNvidia(),
      appVersion: 't'
    });
    const pending = scanner.run(undefined, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: 'cancelled' });
  });

  it('sem nvidia-smi instalado: campos exclusivos da NVIDIA ficam indisponíveis, com o motivo; VRAM cai para o registro', async () => {
    const { scan } = await runFixtureScan({
      result: { found: false, reason: 'nvidia-smi não encontrado (driver NVIDIA não instalado ou sem o utilitário).' }
    });
    const dgpu = scan.gpus[1]!;
    expect(dgpu.resizableBar).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(dgpu.resizableBar.note).toMatch(/nvidia-smi não encontrado/);
    expect(dgpu.driverVersion.value).toBe('32.0.16.1742'); // volta para a versão do Windows
    expect(dgpu.vramMB).toMatchObject({ value: 8151, confidence: 'verified' }); // registro do driver: 8546942976 B
    expect(scan.sections.find((s) => s.id === 'nvidia')?.status).toBe('failed');
  });

  it('VRAM: sem nvidia-smi e sem registro, o valor capado em 4 GB do WMI NÃO é mostrado como real', async () => {
    const { scan } = await runFixtureScan({
      result: { found: false, reason: 'sem nvidia-smi' },
      mutations: {
        'collect-hardware.ps1': (raw: Raw) => {
          for (const g of raw['gpu']) g['registryVramBytes'] = null;
        }
      }
    });
    const dgpu = scan.gpus[1]!;
    expect(dgpu.vramMB).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(dgpu.vramMB.note).toMatch(/4 GB/);
  });
});

describe('Resizable BAR (dedução a partir do nvidia-smi)', () => {
  const withBar1 = (fb: number, bar1: number) => (xml: string) =>
    xml.replace(/(<fb_memory_usage>\s*<total>)[\d.]+/, `$1${fb}`).replace(/(<bar1_memory_usage>\s*<total>)[\d.]+/, `$1${bar1}`);

  it('BAR1 de 256 MiB para 8 GB de VRAM → desativado', async () => {
    const { scan } = await runFixtureScan({ mutateXml: withBar1(8151, 256) });
    expect(scan.gpus[1]!.resizableBar).toMatchObject({ value: false, confidence: 'estimated' });
    expect(scan.observations.find((o) => o.id === 'gpu.rebar-inativo.gpu1')?.severity).toBe('attention');
  });

  it('BAR1 parcial (4 GB para 16 GB) → não conclui', async () => {
    const { scan } = await runFixtureScan({ mutateXml: withBar1(16376, 4096) });
    expect(scan.gpus[1]!.resizableBar).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(scan.gpus[1]!.resizableBar.note).toMatch(/parcial/);
  });

  it('sem os dados de BAR1 → não conclui', async () => {
    const { scan } = await runFixtureScan({ mutateXml: () => '<nvidia_smi_log></nvidia_smi_log>' });
    expect(scan.gpus[1]!.resizableBar.confidence).toBe('unavailable');
  });
});

describe('memória: perfil XMP/EXPO e canais', () => {
  const setSpeeds = (rated: number, configured: number) => (raw: Raw) => {
    for (const m of raw['memory']['modules']) {
      m['speed'] = rated;
      m['configuredSpeed'] = configured;
    }
  };

  it('configurada abaixo da informada → "provavelmente inativo" + observação de atenção', async () => {
    const { scan } = await runFixtureScan({ mutations: { 'collect-hardware.ps1': setSpeeds(6000, 4800) } });
    expect(scan.memory.profileHint).toMatchObject({ value: 'provavelmente inativo', confidence: 'estimated' });
    expect(scan.observations.find((o) => o.id === 'memoria.perfil-inativo')?.severity).toBe('attention');
  });

  it('velocidades iguais → indeterminado (o Windows não diz se há perfil mais rápido)', async () => {
    const { scan } = await runFixtureScan({ mutations: { 'collect-hardware.ps1': setSpeeds(4800, 4800) } });
    expect(scan.memory.profileHint).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(scan.memory.profileHint.note).toMatch(/não diz se o módulo tem um perfil/);
  });

  it('um único módulo → canal único e observação', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-hardware.ps1': (raw: Raw) => {
          raw['memory']['modules'] = [raw['memory']['modules'][0]];
        }
      }
    });
    expect(scan.memory.channels).toMatchObject({ value: 'canal único (1 módulo)', confidence: 'estimated' });
    expect(scan.memory.totalGB.value).toBe(16);
    expect(scan.observations.some((o) => o.id === 'memoria.canal-unico')).toBe(true);
  });

  it('PowerShell que devolve um módulo "solto" (sem lista) também funciona', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-hardware.ps1': (raw: Raw) => {
          raw['memory']['modules'] = raw['memory']['modules'][0]; // objeto no lugar de lista de um item
        }
      }
    });
    expect(scan.memory.modules).toHaveLength(1);
  });
});

describe('outros equipamentos (Intel + NVIDIA em notebook, CPU desconhecida)', () => {
  it('Intel 12ª geração móvel com GPU integrada Intel + NVIDIA dedicada', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-hardware.ps1': (raw: Raw) => {
          raw['board'] = { manufacturer: 'LENOVO', product: '82JW', version: 'SDK0T76530 WIN', biosVendor: 'LENOVO', biosVersion: 'GKCN55WW', biosReleaseDate: '2023-03-02T00:00:00Z', systemManufacturer: 'LENOVO', systemModel: 'Legion 5 15IAH7H', firmwareType: 2, secureBoot: 1 };
          raw['cpu'] = [{ name: '12th Gen Intel(R) Core(TM) i7-12700H', manufacturer: 'GenuineIntel', description: 'Intel64 Family 6 Model 154 Stepping 3', cores: 14, logical: 20, maxClockMHz: 2300, l2KB: 11776, l3KB: 24576, socket: 'U3E1', virtualization: true }];
          raw['gpu'] = [
            { name: 'Intel(R) UHD Graphics', pnpDeviceId: 'PCI\\VEN_8086&DEV_46A6&SUBSYS_00000000&REV_0C\\0', driverVersion: '31.0.101.4146', driverDate: '2023-01-10T00:00:00Z', adapterRamBytes: 2147483648, registryVramBytes: null, horizontal: null, vertical: null, refreshRate: null },
            { name: 'NVIDIA GeForce RTX 3060 Laptop GPU', pnpDeviceId: 'PCI\\VEN_10DE&DEV_2560&SUBSYS_00000000&REV_A1\\0', driverVersion: '31.0.15.3623', driverDate: '2023-03-01T00:00:00Z', adapterRamBytes: 4293918720, registryVramBytes: 6442450944, horizontal: 2560, vertical: 1440, refreshRate: 165 }
          ];
        }
      },
      mutateCsv: (csv) => csv.replace('NVIDIA GeForce RTX 5060', 'NVIDIA GeForce RTX 3060 Laptop GPU').replace('8151', '6144')
    });
    expect(scan.board.firmware).toMatchObject({ value: 'UEFI', confidence: 'verified' }); // PEFirmwareType lido
    expect(scan.board.chipset.confidence).toBe('unavailable'); // notebook: sem chipset no nome
    expect(scan.cpu.vendor.value).toBe('Intel');
    expect(scan.cpu.architecture.value).toBe('Alder Lake-P/H (12ª geração, móvel)');
    expect(scan.cpu.generation.value).toBe('12ª geração');
    expect(scan.gpus.map((g) => [g.vendor.value, g.kind.value])).toEqual([['Intel', 'integrada'], ['NVIDIA', 'dedicada']]);
    expect(scan.gpus[1]!.vramMB.value).toBe(6144);
  });

  it('CPU que não está na tabela: a arquitetura fica indisponível, sem chute', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-hardware.ps1': (raw: Raw) => {
          // com uma única CPU o PowerShell devolve um objeto (não uma lista de um item)
          raw['cpu']['description'] = 'AMD64 Family 26 Model 68 Stepping 0';
        }
      }
    });
    expect(scan.cpu.architecture).toMatchObject({ value: null, confidence: 'unavailable' });
    expect(scan.cpu.architecture.note).toMatch(/não estão catalogados/);
    expect(scan.observations.some((o) => o.id === 'cpu.arquitetura-nao-catalogada')).toBe(true);
  });

  it('computador sem GPU NVIDIA: a etapa do nvidia-smi é "pulada", não "falha"', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-hardware.ps1': (raw: Raw) => {
          raw['gpu'] = [raw['gpu'][0]];
        }
      },
      result: { found: false, reason: 'nvidia-smi não encontrado' }
    });
    expect(scan.sections.find((s) => s.id === 'nvidia')).toMatchObject({ status: 'skipped' });
    // nenhuma observação de "coleta falhou" (a de carga alta da CPU descreve a medição, não uma falha)
    expect(scan.observations.some((o) => /^analise\.(hardware|system|drivers|sensors|nvidia)$/.test(o.id))).toBe(false);
  });
});

describe('evidências novas da Fase 2 (plataforma, microcódigo, software, temporários, antivírus)', () => {
  it('o resultado declara a versão do esquema', async () => {
    const { scan } = await runFixtureScan();
    expect(scan.schema).toBe(SCAN_SCHEMA);
  });

  it('desktop sem bateria é dedução; bateria presente é leitura', async () => {
    const { scan } = await runFixtureScan();
    expect(scan.platform.chassis).toMatchObject({ value: 'Desktop', confidence: 'verified' });
    expect(scan.platform.portable).toMatchObject({ value: false, confidence: 'estimated' });
    expect(scan.platform.portable.note).toMatch(/dedução/);

    const laptop = await runFixtureScan({
      mutations: { 'collect-hardware.ps1': (raw: Raw) => void (raw['platform'] = { chassisTypes: [10], batteryCount: 1 }) }
    });
    expect(laptop.scan.platform.chassis.value).toBe('Notebook');
    expect(laptop.scan.platform.portable).toMatchObject({ value: true, confidence: 'verified' });
  });

  it('chassi desconhecido sem bateria não vira "desktop"', async () => {
    const { scan } = await runFixtureScan({
      mutations: { 'collect-hardware.ps1': (raw: Raw) => void (raw['platform'] = { chassisTypes: 2, batteryCount: 0 }) } // número solto, como o PowerShell devolve
    });
    expect(scan.platform.portable).toMatchObject({ value: null, confidence: 'unavailable' });
  });

  it('microcódigo: lido do registro e sempre rotulado como estimado', async () => {
    const { scan } = await runFixtureScan();
    expect(scan.cpu.microcode).toMatchObject({ value: '0x0A60120C', confidence: 'estimated' });
    expect(scan.cpu.microcode.note).toMatch(/não documenta/);
    const none = await runFixtureScan({
      mutations: { 'collect-hardware.ps1': (raw: Raw) => void (raw['cpu']['microcodeBytes'] = null) }
    });
    expect(none.scan.cpu.microcode).toMatchObject({ value: null, confidence: 'unavailable' });
  });

  it('pacote de chipset AMD: "instalado" é certeza; "não encontrado" carrega a ressalva', async () => {
    const { scan } = await runFixtureScan();
    expect(scan.software.amdChipset).toMatchObject({ value: false, confidence: 'verified' });
    expect(scan.software.amdChipset.note).toMatch(/não prova a ausência do driver/);
    const installed = await runFixtureScan({
      mutations: { 'collect-system.ps1': (raw: Raw) => void (raw['software']['amdChipset'] = true) }
    });
    expect(installed.scan.software.amdChipset).toEqual({
      value: true,
      confidence: 'verified',
      source: 'Registro do Windows (lista de programas instalados)'
    });
    const broken = await runFixtureScan({
      mutations: { 'collect-system.ps1': (raw: Raw) => void delete raw['software'] }
    });
    expect(broken.scan.software.amdChipset.confidence).toBe('unavailable');
  });

  it('temporários: converte para MB e avisa quando a medição foi interrompida', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-system.ps1': (raw: Raw) => {
          raw['temp'] = {
            user: { exists: true, bytes: 3 * 1024 ** 3, oldBytes: 1024 ** 3, files: 60000, truncated: true },
            windows: { exists: false, bytes: 0, oldBytes: 0, files: 0, truncated: false }
          };
        }
      }
    });
    expect(scan.storage.temp.userMB.value).toBe(3072);
    expect(scan.storage.temp.userMB.note).toMatch(/igual ou maior/);
    expect(scan.storage.temp.userOldMB.value).toBe(1024);
    expect(scan.storage.temp.windowsMB).toMatchObject({ value: null, confidence: 'unavailable' });
  });

  it('antivírus: lista os registrados; "nenhum" é diferente de "não consegui consultar"', async () => {
    const { scan } = await runFixtureScan();
    expect(scan.security.antivirus).toMatchObject({ value: 'Windows Defender', confidence: 'verified' });
    expect(scan.security.antivirusNames).toEqual(['Windows Defender']);

    const none = await runFixtureScan({
      mutations: { 'collect-system.ps1': (raw: Raw) => void (raw['security']['antivirusProducts'] = []) }
    });
    expect(none.scan.security.antivirus.value).toBe('nenhum registrado');
    expect(none.scan.security.antivirusNames).toEqual([]);

    const failed = await runFixtureScan({
      mutations: { 'collect-system.ps1': (raw: Raw) => void (raw['security']['antivirusProducts'] = null) }
    });
    expect(failed.scan.security.antivirus).toMatchObject({ value: null, confidence: 'unavailable' });
  });
});

describe('regras das observações', () => {
  it('tempo de boot do mesmo boot é aceito como verificado', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-system.ps1': (raw: Raw) => {
          raw['os']['bootEventAt'] = '2026-10-11T22:42:00.0000000Z'; // 2 min depois do boot
          raw['os']['bootSeconds'] = 28.4;
        }
      }
    });
    expect(scan.os.lastBootDurationSec).toMatchObject({ value: 28.4, confidence: 'verified' });
  });

  it('pouco espaço: <10% livres ou (<20 GB e <20%), mas não um volume pequeno com metade livre', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-hardware.ps1': (raw: Raw) => {
          raw['storage']['volumes'] = [
            { letter: 'C', fileSystem: 'NTFS', sizeBytes: 500e9, freeBytes: 30e9, health: 'Healthy' }, // 6% livre
            { letter: 'D', fileSystem: 'NTFS', sizeBytes: 100e9, freeBytes: 15e9, health: 'Healthy' }, // 15 GB e 15%
            { letter: 'E', fileSystem: 'NTFS', sizeBytes: 16e9, freeBytes: 8e9, health: 'Healthy' }, // pequeno, 50% livre
            { letter: 'F', fileSystem: 'NTFS', sizeBytes: 2000e9, freeBytes: 300e9, health: 'Healthy' } // 15% mas 300 GB
          ];
        }
      }
    });
    const flagged = scan.observations.filter((o) => o.id.startsWith('armazenamento.espaco')).map((o) => o.id);
    expect(flagged.sort()).toEqual(['armazenamento.espaco.C', 'armazenamento.espaco.D']);
  });

  it('segurança: Defender e firewall desativados geram atenção; nada é alterado pelo app', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-system.ps1': (raw: Raw) => {
          raw['security']['defender'] = { antivirusEnabled: false, realtime: false };
          raw['security']['firewall'] = { allEnabled: false, profiles: 3 };
        }
      }
    });
    const ids = scan.observations.filter((o) => o.severity === 'attention').map((o) => o.id);
    expect(ids).toEqual(expect.arrayContaining(['seguranca.defender-off', 'seguranca.firewall-off', 'seguranca.uac-off']));
  });

  it('SSD com desgaste alto, disco com problema e TRIM desligado geram atenção', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-hardware.ps1': (raw: Raw) => {
          raw['storage']['disks'][0]['wear'] = 85;
          raw['storage']['disks'][1]['healthStatus'] = 'Warning';
          raw['storage']['trimDisabled'] = 1;
        }
      }
    });
    const ids = scan.observations.map((o) => o.id);
    expect(ids).toEqual(expect.arrayContaining(['armazenamento.desgaste.disk0', 'armazenamento.saude.disk1', 'armazenamento.trim-off']));
  });

  it('CPU ocupada durante a medição vira um aviso sobre comparabilidade', async () => {
    const { scan } = await runFixtureScan({
      mutations: {
        'collect-sensors.ps1': (raw: Raw) => {
          raw['cpuUtilityPct'] = 72;
          raw['topCpu'] = [{ name: 'jogo', cpuPct: 60 }];
        }
      }
    });
    const o = scan.observations.find((x) => x.id === 'analise.carga-alta');
    expect(o?.detail).toMatch(/comparáveis/);
    expect(o?.evidence[0]).toMatch(/jogo/);
  });

  it('plano de energia com máximo do processador abaixo de 100% gera atenção', async () => {
    const { scan } = await runFixtureScan({
      mutations: { 'collect-system.ps1': (raw: Raw) => void (raw['power']['cpuMaxPctAC'] = 80) }
    });
    expect(scan.observations.find((o) => o.id === 'energia.cpu-max-limitado')?.severity).toBe('attention');
  });
});

describe('drivers', () => {
  it('calcula a idade do pacote e mantém a categoria', async () => {
    const { scan } = await runFixtureScan();
    const nvidia = scan.drivers.find((d) => d.device === 'NVIDIA GeForce RTX 5060');
    expect(nvidia).toMatchObject({ category: 'DISPLAY', version: '32.0.16.1742' });
    expect(nvidia?.ageDays).toBe(11); // 2026-09-30 → 2026-10-11
    expect(scan.drivers.length).toBeGreaterThan(10);
  });
});
