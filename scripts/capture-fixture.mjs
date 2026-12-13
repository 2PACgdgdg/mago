// Captura a saída CRUA dos coletores deste computador e a grava, anonimizada, como fixture de teste.
// Uso: node scripts/capture-fixture.mjs <nome>      (grava em tests/fixtures/scan/<nome>/)
// Anonimização: nome de usuário → "tester", SID da conta → SID fictício, instância PCI → zeros.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const name = process.argv[2];
if (!name || !/^[a-z0-9-]+$/.test(name)) {
  console.error('Uso: node scripts/capture-fixture.mjs <nome-em-minusculas-com-hifen>');
  process.exit(2);
}

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'tests', 'fixtures', 'scan', name);
mkdirSync(outDir, { recursive: true });

const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
const powershell = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const options = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true };

const username = os.userInfo().username;
const scrubText = (text) =>
  text
    .replaceAll(new RegExp(username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), 'tester')
    .replace(/S-1-5-21-\d+-\d+-\d+-(\d+)/g, 'S-1-5-21-1111111111-2222222222-3333333333-$1');

function scrubJson(value) {
  if (typeof value === 'string') return scrubText(value);
  if (Array.isArray(value)) return value.map(scrubJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [
        key,
        key === 'pnpDeviceId' && typeof v === 'string' ? v.replace(/(REV_[0-9A-F]{2}\\).*$/, '$10000000000') : scrubJson(v)
      ])
    );
  }
  return value;
}

for (const [file, script, args] of [
  ['hardware.json', 'collect-hardware.ps1', []],
  ['system.json', 'collect-system.ps1', []],
  ['drivers.json', 'collect-drivers.ps1', []],
  ['sensors.json', 'collect-sensors.ps1', ['-Seconds', '2']]
]) {
  const raw = execFileSync(
    powershell,
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'resources', 'scripts', script), ...args],
    options
  )
    .replace(/^\uFEFF/, '')
    .trim();
  writeFileSync(path.join(outDir, file), JSON.stringify(scrubJson(JSON.parse(raw))) + '\n');
  console.log(`gravado ${file}`);
}

// nvidia-smi (opcional): CSV da GPU e só a parte de memória do XML (FB e BAR1).
const smi = path.join(systemRoot, 'System32', 'nvidia-smi.exe');
try {
  const query =
    'index,name,driver_version,memory.total,memory.used,temperature.gpu,utilization.gpu,clocks.gr,clocks.mem,power.draw,fan.speed,pcie.link.gen.current,pcie.link.gen.max,pcie.link.width.current,pcie.link.width.max,vbios_version';
  writeFileSync(path.join(outDir, 'nvidia.csv'), scrubText(execFileSync(smi, [`--query-gpu=${query}`, '--format=csv,noheader,nounits'], options)));
  const xml = execFileSync(smi, ['-q', '-x'], options);
  const pick = (tag) => new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`).exec(xml)?.[0] ?? '';
  writeFileSync(
    path.join(outDir, 'nvidia-memory.xml'),
    `<nvidia_smi_log>\n<gpu id="00000000:01:00.0">\n${pick('fb_memory_usage')}\n${pick('bar1_memory_usage')}\n</gpu>\n</nvidia_smi_log>\n`
  );
  console.log('gravado nvidia.csv e nvidia-memory.xml');
} catch {
  console.log('nvidia-smi indisponível: fixtures da NVIDIA não gravados.');
}
