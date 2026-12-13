import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';
import { HistoryRepo } from '../../src/main/actions/history-repo';
import { parseScriptResult } from '../../src/main/actions/script-result';
import { ExecutionService } from '../../src/main/actions/service';
import { openDatabase } from '../../src/main/db/database';
import { powershellPath } from '../../src/main/scan/runner';
import { MANAGED_SERVICES, MANAGED_SERVICE_NAMES, SERVICE_GROUP_IDS, servicesOf, type ServiceGroupId } from '../../src/shared/managed-services';
import type { RunRecord, StartExecutionInput } from '../../src/shared/optimization';
import type { RecommendationPlan } from '../../src/shared/recommendations';
import { ok } from '../../src/shared/result';
import { both, checkedIds, limitedIds, planFor, rec, sys } from './helpers/engine-fixtures';
import { FakeWindows } from './helpers/fake-windows';
import type { Raw } from './helpers/scan-fixtures';

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');
const read = (file: string) => readFileSync(path.join(scriptsDir, file), 'utf8');
const code = (file: string) =>
  read(file)
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');

const ACTIONS: Record<ServiceGroupId, string> = { telemetry: 'services.disable-telemetry', fax: 'services.disable-fax', xbox: 'services.disable-xbox' };
const RULES_OF: Record<ServiceGroupId, string> = { telemetry: 'services.telemetry', fax: 'services.fax', xbox: 'services.xbox' };
const spec = (g: ServiceGroupId) => ACTION_CATALOG[ACTIONS[g] as keyof typeof ACTION_CATALOG];

const svc = (name: string, startType: string | null, status: string | null, exists = true) => ({ name, exists, startType: exists ? startType : null, status: exists ? status : null });
const state = (group: ServiceGroupId, rows: Array<ReturnType<typeof svc>>): Raw => ({ group, services: rows });

describe('a lista fixa de serviços', () => {
  it('são exatamente 6 serviços em 3 grupos, sem SysMain nem Registro Remoto (a Microsoft os marca como "Don\'t disable")', () => {
    expect(MANAGED_SERVICE_NAMES).toEqual(['DiagTrack', 'Fax', 'XblAuthManager', 'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc']);
    expect(new Set(MANAGED_SERVICE_NAMES).size).toBe(6);
    expect(SERVICE_GROUP_IDS).toEqual(['telemetry', 'fax', 'xbox']);
    expect(servicesOf('telemetry').map((s) => s.name)).toEqual(['DiagTrack']);
    expect(servicesOf('fax').map((s) => s.name)).toEqual(['Fax']);
    expect(servicesOf('xbox').map((s) => s.name)).toEqual(['XblAuthManager', 'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc']);
    for (const banned of ['SysMain', 'RemoteRegistry', 'wuauserv', 'WinDefend', 'mpssvc', 'Audiosrv', 'Spooler', 'LanmanWorkstation']) expect(MANAGED_SERVICE_NAMES).not.toContain(banned);
    for (const s of MANAGED_SERVICES) {
      expect(s.does.length, s.name).toBeGreaterThan(20);
      expect(s.display.length, s.name).toBeGreaterThan(2);
    }
  });

  it('as três cópias da lista (TypeScript, coleta e ação) são idênticas, e nenhuma fala de SysMain ou Registro Remoto no código', () => {
    const collect = /\$managedNames\s*=\s*@\(([^)]*)\)/.exec(code('collect-system.ps1'))?.[1] ?? '';
    const collectNames = [...collect.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]);
    expect(collectNames).toEqual(MANAGED_SERVICE_NAMES);

    const block = /\$groups\s*=\s*@\{([\s\S]*?)\}/.exec(code('action-services.ps1'))?.[1] ?? '';
    const groups: Record<string, string[]> = {};
    for (const m of block.matchAll(/(\w+)\s*=\s*@\(([^)]*)\)/g)) groups[m[1]!] = [...m[2]!.matchAll(/'([A-Za-z]+)'/g)].map((x) => x[1]!);
    expect(groups).toEqual({ telemetry: ['DiagTrack'], fax: ['Fax'], xbox: ['XblAuthManager', 'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc'] });
    for (const file of ['collect-system.ps1', 'action-services.ps1']) expect(code(file), file).not.toMatch(/SysMain|RemoteRegistry/i);
  });
});

describe('o script action-services.ps1 (política estática)', () => {
  const text = code('action-services.ps1');

  it('só usa cmdlets documentados de serviço, nunca pelo nome vindo da linha de comando, e não mexe em registro nem em programas externos', () => {
    expect(text).toMatch(/\[ValidateSet\('telemetry', 'fax', 'xbox'\)\]/);
    expect(text).toMatch(/\[ValidateSet\('check', 'apply', 'revert'\)\]/);
    for (const cmd of text.matchAll(/\b(Set|Stop|Start)-Service\b[^\r\n]*/g)) expect(cmd[0], cmd[0]).toMatch(/-Name \$n\b/);
    expect(text).not.toMatch(/\b(New|Remove)-Service\b|\bsc(\.exe)?\b|\.exe\b|\bHK(LM|CU|CR|U|CC)\b|Registry::|\bnet(\.exe)?\s+(stop|start)|taskkill|Stop-Process|Restart-Service/i);
    // só desativa e só devolve Automatic ou Manual
    expect([...new Set([...text.matchAll(/-StartupType (\$?\w+)/g)].map((m) => m[1]))].sort()).toEqual(['$type', 'Disabled']);
  });

  it('valida o que recebe: tipos de início conhecidos, nomes só do grupo e conferência de tudo ANTES de alterar', () => {
    expect(text).toMatch(/\$Expect[^\r\n]*ValidatePattern|ValidatePattern\('\^\[A-Za-z\]\{1,30\}:\(Auto\|Manual\|Disabled\)/);
    expect(text).toMatch(/\(Auto\|Manual\):\[01\]/);
    expect(text).toContain("kind = 'state-changed'");
    expect(text).toContain("kind = 'service-not-allowed'");
    expect(text).toContain("kind = 'needs-admin'");
    // a conferência de todos os serviços vem antes do primeiro comando que altera algo
    expect(text.indexOf("kind = 'state-changed'")).toBeLessThan(text.indexOf('Invoke-Change ("Set-Service'));
  });
});

describe.skipIf(process.platform !== 'win32')('o script real, neste computador (só leitura e simulação: nenhum serviço é alterado)', () => {
  const run = (args: string[]) => {
    const out = execFileSync(powershellPath(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(scriptsDir, 'action-services.ps1'), ...args], { encoding: 'utf8', windowsHide: true });
    const parsed = parseScriptResult(JSON.parse(out));
    if (!parsed) throw new Error('formato inesperado: ' + out.slice(0, 200));
    return parsed;
  };
  const services = (g: ServiceGroupId) => (run(['-Mode', 'check', '-Group', g]).state?.['services'] as Array<Record<string, unknown>>) ?? [];

  it.each(SERVICE_GROUP_IDS)('check (%s): devolve um item por serviço do grupo, só com nomes da lista, e nenhum comando', (g) => {
    const r = run(['-Mode', 'check', '-Group', g]);
    expect(r.ok).toBe(true);
    expect(r.commands).toEqual([]);
    const rows = r.state?.['services'] as Array<Record<string, unknown>>;
    expect(rows.map((x) => x['name'])).toEqual(servicesOf(g).map((s) => s.name));
    for (const row of rows) {
      expect(typeof row['exists']).toBe('boolean');
      if (row['exists']) expect(['Auto', 'AutoDelayed', 'Manual', 'Disabled', 'Boot', 'System']).toContain(row['startType']);
    }
    // o catálogo interpreta a leitura real sem lançar erro
    expect(spec(g).interpret(r.state ?? {}).items.length).toBe(servicesOf(g).length);
  });

  it('simulação (-DryRun) do aplicar: lista só comandos do catálogo, não altera nada, e recusa nomes fora da lista e estado que mudou', () => {
    for (const g of SERVICE_GROUP_IDS) {
      const before = JSON.stringify(services(g));
      const eligible = services(g).filter((s) => s['exists'] === true && (s['startType'] === 'Auto' || s['startType'] === 'Manual'));
      if (eligible.length > 0) {
        const expectArg = eligible.map((s) => `${s['name']}:${s['startType']}`).join(',');
        const dry = run(['-Mode', 'apply', '-Group', g, '-Expect', expectArg, '-DryRun']);
        expect(dry.ok, g).toBe(true);
        expect(dry.dryRun).toBe(true);
        expect(dry.commands.length).toBeGreaterThan(0);
        for (const c of dry.commands) expect(spec(g).commands, c).toContain(c);
        const wrong = eligible.map((s) => `${s['name']}:${s['startType'] === 'Auto' ? 'Manual' : 'Auto'}`).join(',');
        expect(run(['-Mode', 'apply', '-Group', g, '-Expect', wrong, '-DryRun'])).toMatchObject({ ok: false, kind: 'state-changed', commands: [] });
      }
      expect(JSON.stringify(services(g)), `${g}: nada foi alterado`).toBe(before);
    }
    expect(run(['-Mode', 'apply', '-Group', 'telemetry', '-Expect', 'SysMain:Auto', '-DryRun'])).toMatchObject({ ok: false, kind: 'service-not-allowed', commands: [] });
    expect(run(['-Mode', 'apply', '-Group', 'telemetry', '-Expect', 'XblAuthManager:Manual', '-DryRun'])).toMatchObject({ ok: false, kind: 'service-not-allowed' });
    expect(run(['-Mode', 'revert', '-Group', 'fax', '-Restore', 'DiagTrack:Auto:1', '-DryRun'])).toMatchObject({ ok: false, kind: 'service-not-allowed' });
    expect(run(['-Mode', 'apply', '-Group', 'telemetry', '-DryRun'])).toMatchObject({ ok: false, kind: 'missing-expect' });
  });

  it('parâmetros fora do formato são recusados pelo próprio PowerShell antes de qualquer coisa (nada vira comando)', () => {
    for (const bad of [['-Expect', 'DiagTrack:Auto;calc'], ['-Expect', 'DiagTrack:Delayed'], ['-Restore', 'DiagTrack:Disabled:1'], ['-Restore', "DiagTrack:Auto:1'; calc"]]) {
      expect(() => run(['-Mode', bad[0] === '-Expect' ? 'apply' : 'revert', '-Group', 'telemetry', ...bad, '-DryRun'])).toThrow();
    }
  });
});

describe('ações de serviços: o catálogo', () => {
  it('três ações, o mesmo script, cada uma com o seu grupo; reversíveis, com administrador e com ponto de restauração obrigatório', () => {
    for (const g of SERVICE_GROUP_IDS) {
      const s = spec(g);
      expect(s).toMatchObject({ id: ACTIONS[g], script: 'action-services.ps1', checkArgs: ['-Group', g], requiresAdmin: true, irreversible: false, restorePointRequired: true });
      expect(s.commands).toEqual(servicesOf(g).flatMap((d) => [`Set-Service -Name ${d.name} -StartupType Disabled`, `Stop-Service -Name ${d.name} -Force`]));
      expect(s.notMeasured.join(' ')).toMatch(/ganho|efeito/i);
    }
    // só o Xbox pede a confirmação "não uso o Xbox"
    expect(spec('xbox').caution).toMatch(/não uso o app Xbox/);
    expect(spec('telemetry').caution).toBeUndefined();
    expect(spec('fax').caution).toBeUndefined();
  });

  it('só é aplicável com início Automático ou Manual; desativado, ausente, atrasado ou de sistema nunca gera um pedido', () => {
    const t = spec('telemetry');
    expect(t.interpret(state('telemetry', [svc('DiagTrack', 'Auto', 'Running')]))).toMatchObject({ applicable: true, reason: expect.stringMatching(/automático/) });
    expect(t.interpret(state('telemetry', [svc('DiagTrack', 'Manual', 'Stopped')])).applicable).toBe(true);
    expect(t.interpret(state('telemetry', [svc('DiagTrack', 'Disabled', 'Stopped')]))).toMatchObject({ applicable: false, reason: expect.stringMatching(/já está desativado/) });
    expect(t.interpret(state('telemetry', [svc('DiagTrack', null, null, false)]))).toMatchObject({ applicable: false, reason: expect.stringMatching(/não tem esse serviço/) });
    for (const odd of ['AutoDelayed', 'Boot', 'System', 'Unknown']) {
      const st = state('telemetry', [svc('DiagTrack', odd, 'Running')]);
      expect(t.interpret(st), odd).toMatchObject({ applicable: false, reason: expect.stringMatching(/não é Automático nem Manual/) });
      expect(t.applyArgs(st), odd).toBeNull();
      expect(t.undoData(st), odd).toBeNull();
    }
    expect(t.interpret({}).applicable).toBe(false);
    expect(t.interpret({ services: 'x' }).applicable).toBe(false);
  });

  it('o pedido leva só os serviços elegíveis do grupo, com o tipo lido; o que o script devolve fora da lista é ignorado', () => {
    const x = spec('xbox');
    const st = state('xbox', [svc('XblAuthManager', 'Manual', 'Running'), svc('XblGameSave', 'Disabled', 'Stopped'), svc('XboxNetApiSvc', 'Auto', 'Stopped'), svc('XboxGipSvc', null, null, false)]);
    expect(x.applyArgs(st)).toEqual(['-Mode', 'apply', '-Group', 'xbox', '-Expect', 'XblAuthManager:Manual_XboxNetApiSvc:Auto']);
    expect(x.undoData(st)).toEqual({ restore: 'XblAuthManager:Manual:1_XboxNetApiSvc:Auto:0' });
    // um serviço de outro grupo (ou desconhecido) no meio da resposta nunca entra
    const odd = { group: 'xbox', services: [...(st['services'] as unknown[]), { name: 'SysMain', exists: true, startType: 'Auto', status: 'Running' }, { name: 'wuauserv', exists: true, startType: 'Auto', status: 'Running' }] };
    expect(x.applyArgs(odd)).toEqual(x.applyArgs(st));
    expect(x.interpret(odd).items.map((i) => i.label).join(' ')).not.toMatch(/SysMain|wuauserv/);
  });

  it('a prévia diz o que seria feito e o que seria parado agora', () => {
    const r = spec('xbox').interpret(state('xbox', [svc('XblAuthManager', 'Manual', 'Running'), svc('XblGameSave', 'Manual', 'Stopped'), svc('XboxNetApiSvc', 'Manual', 'Stopped'), svc('XboxGipSvc', 'Manual', 'Stopped')]));
    expect(r.applicable).toBe(true);
    expect(r.items).toHaveLength(4);
    expect(r.items[0]).toMatchObject({ label: 'Xbox Live Auth Manager (XblAuthManager)', value: 'Início: Manual · em execução' });
    expect(r.preview.filter((l) => l.startsWith('Desativaria'))).toHaveLength(4);
    expect(r.preview.filter((l) => l.startsWith('E o pararia'))).toEqual(['E o pararia agora: Stop-Service -Name XblAuthManager -Force']);
  });

  it('desfazer: devolve o tipo de início e se rodava; um registro adulterado nunca vira argumento', () => {
    const x = spec('xbox');
    const good = { restore: 'XblAuthManager:Manual:1,XboxNetApiSvc:Auto:0' };
    // registro antigo (vírgula) continua valendo e é reenviado com "_", que passa pela linha elevada
    expect(x.revertArgs(good)).toEqual(['-Mode', 'revert', '-Group', 'xbox', '-Restore', 'XblAuthManager:Manual:1_XboxNetApiSvc:Auto:0']);
    for (const bad of [
      'DiagTrack:Auto:1', // serviço de outro grupo
      'SysMain:Auto:1',
      'XblAuthManager:Disabled:1',
      'XblAuthManager:AutoDelayed:1',
      "XblAuthManager:Manual:1'; calc",
      'XblAuthManager:Manual:1;XblGameSave:Manual:0',
      'XblAuthManager:Manual:2',
      '',
      'XblAuthManager:Manual'
    ]) {
      expect(x.revertArgs({ restore: bad }), bad).toBeNull();
    }
    expect(x.revertArgs({})).toBeNull();
    expect(x.revertArgs({ restore: 5 })).toBeNull();
  });

  it('a conferência é a nova leitura; desfazer só vale se continua como o Mago deixou', () => {
    const t = spec('telemetry');
    const before = state('telemetry', [svc('DiagTrack', 'Auto', 'Running')]);
    expect(t.verifyApply(before, state('telemetry', [svc('DiagTrack', 'Disabled', 'Stopped')])).ok).toBe(true);
    expect(t.verifyApply(before, state('telemetry', [svc('DiagTrack', 'Disabled', 'Running')]))).toMatchObject({ ok: true, message: expect.stringMatching(/ainda está em execução e para quando o computador for reiniciado/) });
    expect(t.verifyApply(before, before)).toMatchObject({ ok: false, message: expect.stringMatching(/não informa como desativado: DiagTrack/) });
    expect(t.verifyApply(before, state('telemetry', [svc('DiagTrack', null, null, false)])).ok).toBe(false);
    const undo = { restore: 'DiagTrack:Auto:1' };
    expect(t.verifyRevert(undo, before).ok).toBe(true);
    expect(t.verifyRevert(undo, state('telemetry', [svc('DiagTrack', 'Disabled', 'Stopped')])).ok).toBe(false);
    expect(t.verifyRevert({ restore: 'x' }, before).ok).toBe(false);
    expect(t.stillAsLeft(undo, state('telemetry', [svc('DiagTrack', 'Disabled', 'Stopped')]))).toBe(true);
    expect(t.stillAsLeft(undo, state('telemetry', [svc('DiagTrack', 'Manual', 'Stopped')]))).toBe(false); // a pessoa mexeu depois
    expect(t.summarize(before, state('telemetry', [svc('DiagTrack', 'Disabled', 'Stopped')]), null)).toMatch(/DiagTrack foi desativado.*botão Desfazer/);
  });
});

/* ───────── As regras ───────── */

const SERVICES_ON = (rows: Array<{ name: string; startType: string; state: string }>) => ({ mutations: both((raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }), (raw: Raw) => void (raw['services']['managed'] = rows)) });

describe('regras de serviços', () => {
  it('no computador de referência (telemetria já desativada, sem Fax, Xbox manual com um serviço rodando) só o Xbox é recomendado, e só no Avançado', async () => {
    const adv = await planFor({}, 'general', 'advanced');
    expect(rec(adv.plan, 'services.telemetry')).toBeUndefined();
    expect(checkedIds(adv.plan)).toContain('services.telemetry');
    expect(rec(adv.plan, 'services.fax')).toBeUndefined();
    expect(checkedIds(adv.plan)).not.toContain('services.fax'); // o Windows não tem o serviço: silencioso
    const x = rec(adv.plan, 'services.xbox')!;
    expect(x).toMatchObject({ category: 'automatic', level: 'advanced', area: 'sistema', requiresAdmin: true, reversible: 'yes', restart: 'no', action: { id: 'services.disable-xbox', executable: true } });
    expect(x.items.map((i) => i.label)).toEqual(['Xbox Live Auth Manager (XblAuthManager)', 'Xbox Live Game Save (XblGameSave)', 'Xbox Live Networking Service (XboxNetApiSvc)', 'Xbox Accessory Management Service (XboxGipSvc)']);
    expect(x.items[0]!.detail).toMatch(/Agora: início manual, em execução/);
    expect(x.risks).toMatch(/Por isso o Mago só executa depois que você marca/);
    expect(x.sources.map((s) => s.id)).toEqual(['msIotServices', 'msSetService', 'msStopService']);
    expect(x.caveats.join(' ')).toMatch(/Windows IoT Enterprise/);
    expect(x.benefit).toMatch(/pequeno/);
    expect(x.benefit).toMatch(/não é garantido|não foi medido/);
    for (const level of ['basic', 'intermediate'] as const) {
      const lower = await planFor({}, 'general', level);
      expect(rec(lower.plan, 'services.xbox'), level).toBeUndefined();
      expect(lower.plan.hiddenByLevel.map((h) => h.id)).toContain('services.xbox');
    }
  });

  it('serviço ativo vira recomendação automática; manual e parado, desativado, atrasado ou ausente não', async () => {
    const active = await planFor(SERVICES_ON([{ name: 'DiagTrack', startType: 'Auto', state: 'Running' }, { name: 'Fax', startType: 'Auto', state: 'Stopped' }]), 'general', 'advanced');
    expect(rec(active.plan, 'services.telemetry')).toMatchObject({ category: 'automatic', action: { id: 'services.disable-telemetry', executable: true } });
    expect(rec(active.plan, 'services.fax')).toMatchObject({ category: 'automatic', action: { id: 'services.disable-fax', executable: true } });
    expect(rec(active.plan, 'services.telemetry')!.benefit).toMatch(/pequeno/);

    const idle = await planFor(SERVICES_ON([{ name: 'DiagTrack', startType: 'Manual', state: 'Stopped' }, { name: 'Fax', startType: 'Manual', state: 'Stopped' }]), 'general', 'advanced');
    expect(rec(idle.plan, 'services.telemetry')).toBeUndefined();
    expect(rec(idle.plan, 'services.fax')).toBeUndefined();
    expect(idle.plan.checked.find((c) => c.ruleId === 'services.fax')?.detail).toMatch(/Desativar não mudaria nada agora/);

    const manualRunning = await planFor(SERVICES_ON([{ name: 'DiagTrack', startType: 'Manual', state: 'Running' }]), 'general', 'advanced');
    expect(rec(manualRunning.plan, 'services.telemetry')?.category).toBe('automatic');

    const delayed = await planFor(SERVICES_ON([{ name: 'DiagTrack', startType: 'AutoDelayed', state: 'Running' }]), 'general', 'advanced');
    expect(rec(delayed.plan, 'services.telemetry')).toBeUndefined();
    expect(delayed.plan.checked.find((c) => c.ruleId === 'services.telemetry')?.detail).toMatch(/não é Automático nem Manual/);

    const off = await planFor(SERVICES_ON([{ name: 'DiagTrack', startType: 'Disabled', state: 'Stopped' }]), 'general', 'advanced');
    expect(off.plan.checked.find((c) => c.ruleId === 'services.telemetry')?.detail).toMatch(/já está desativado/);
  });

  it('sem leitura dos serviços, é limitação declarada (nunca um palpite)', async () => {
    const blind = await planFor({ mutations: sys((raw: Raw) => void (raw['services'] = undefined)) }, 'general', 'advanced');
    expect(rec(blind.plan, 'services.telemetry')).toBeUndefined();
    expect(limitedIds(blind.plan)).toEqual(expect.arrayContaining(['services.telemetry', 'services.fax', 'services.xbox']));
  });

  it('o perfil Trabalho NUNCA recebe nada de serviços, em nenhum nível; os de jogos e o Uso geral recebem', async () => {
    const rows = [
      { name: 'DiagTrack', startType: 'Auto', state: 'Running' },
      { name: 'Fax', startType: 'Auto', state: 'Running' },
      { name: 'XblAuthManager', startType: 'Auto', state: 'Running' }
    ];
    for (const level of ['basic', 'intermediate', 'advanced'] as const) {
      const work = await planFor(SERVICES_ON(rows), 'work', level);
      expect(work.plan.recommendations.filter((r) => r.ruleId.startsWith('services.')), level).toEqual([]);
      expect(work.plan.recommendations.every((r) => !r.action?.id.startsWith('services.')), level).toBe(true);
    }
    for (const goal of ['general', 'gaming-fps', 'stutter', 'competitive'] as const) {
      const p = await planFor(SERVICES_ON(rows), goal, 'advanced');
      expect(p.plan.recommendations.filter((r) => r.ruleId.startsWith('services.')).map((r) => r.ruleId).sort(), goal).toEqual(['services.fax', 'services.telemetry', 'services.xbox']);
    }
  });

  it('cada recomendação de serviço tem o que o projeto exige: administrador, desfazer, fontes oficiais e nenhuma promessa de ganho', async () => {
    const p = await planFor(SERVICES_ON([{ name: 'DiagTrack', startType: 'Auto', state: 'Running' }, { name: 'Fax', startType: 'Auto', state: 'Running' }, { name: 'XblAuthManager', startType: 'Auto', state: 'Running' }]), 'general', 'advanced');
    for (const id of Object.values(RULES_OF)) {
      const r = rec(p.plan, id)!;
      expect(r.requiresAdmin, id).toBe(true);
      expect(r.reversible, id).toBe('yes');
      expect(r.revert, id).toMatch(/Desfazer/);
      expect(r.sources.length, id).toBeGreaterThanOrEqual(3);
      expect(r.what, id).toMatch(/Set-Service/);
      expect(`${r.benefit} ${r.why}`, id).not.toMatch(/garant(e|ido) (um )?ganho|melhora (o )?FPS|dobra/i);
      expect(r.evidence.every((e) => e.source === 'Windows (Win32_Service)'), id).toBe(true);
      expect(spec(id === 'services.telemetry' ? 'telemetry' : id === 'services.fax' ? 'fax' : 'xbox').requiresAdmin, id).toBe(r.requiresAdmin);
    }
  });
});

/* ───────── A execução inteira, no Windows simulado ───────── */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (recommendationId: string, confirmCaution = false) => ({ recommendationId, confirmIrreversible: false, confirmCaution });
const request = (items: ReturnType<typeof item>[], over: Partial<StartExecutionInput> = {}): StartExecutionInput => ({ items, restorePoint: true, dryRun: false, ...over });

function setup(forPlan: RecommendationPlan) {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('user-a', 'a@exemplo.com', 'Ana', 'h', 'r', 1);
  const fake = new FakeWindows();
  let tick = 0;
  let ids = 0;
  const service = new ExecutionService({
    steps: fake,
    repo: new HistoryRepo(db),
    plan: () => ok(forPlan),
    scriptsDir: 'C:\\inexistente',
    isScanBusy: () => false,
    emit: () => undefined,
    now: () => fake.clock + ++tick,
    newId: () => uuid(++ids)
  });
  const run = async (input: StartExecutionInput): Promise<RunRecord> => {
    const result = await service.start('user-a', input);
    if (!result.ok) throw new Error(result.error.message);
    return result.data;
  };
  return { fake, service, run };
}

describe('executar as ações de serviços (Windows simulado)', () => {
  let plan: RecommendationPlan;
  beforeAll(async () => {
    ({ plan } = await planFor(SERVICES_ON([{ name: 'DiagTrack', startType: 'Auto', state: 'Running' }, { name: 'Fax', startType: 'Auto', state: 'Stopped' }, { name: 'XblAuthManager', startType: 'Manual', state: 'Running' }, { name: 'XblGameSave', startType: 'Manual', state: 'Stopped' }, { name: 'XboxNetApiSvc', startType: 'Manual', state: 'Stopped' }, { name: 'XboxGipSvc', startType: 'Manual', state: 'Stopped' }]), 'general', 'advanced'));
  });

  it('a prévia lê cada grupo (com o -Group certo) e mostra a pergunta de cautela só do Xbox e o ponto de restauração obrigatório em todos', async () => {
    const s = setup(plan);
    const preview = await s.service.preview('user-a');
    expect(preview.ok).toBe(true);
    const items = preview.ok ? preview.data.items.filter((i) => i.recommendation.ruleId.startsWith('services.')) : [];
    expect(items.map((i) => i.recommendation.ruleId).sort()).toEqual(['services.fax', 'services.telemetry', 'services.xbox']);
    for (const i of items) {
      expect(i.action.restorePointRequired, i.recommendation.ruleId).toBe(true);
      expect(i.action.caution !== null, i.recommendation.ruleId).toBe(i.recommendation.ruleId === 'services.xbox');
      expect(i.check?.applicable, i.recommendation.ruleId).toBe(true);
    }
    const reads = s.fake.calls.filter((c) => c.kind === 'read' && c.script === 'action-services.ps1').map((c) => c.args.join(' '));
    expect(reads.sort()).toEqual(['-Mode check -Group fax', '-Mode check -Group telemetry', '-Mode check -Group xbox']);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('telemetria: ponto de restauração, aplica com administrador, confere pela nova leitura, guarda o anterior e o Desfazer restaura (inclusive "estava rodando")', async () => {
    const s = setup(plan);
    const result = await s.run(request([item('services.telemetry')]));
    expect(result.restorePoint.status).toBe('created');
    const change = result.changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.requiresAdmin).toBe(true);
    expect(change.canRevert).toBe(true);
    expect(change.undo).toEqual({ restore: 'DiagTrack:Auto:1' });
    expect(s.fake.services['DiagTrack']).toMatchObject({ startType: 'Disabled', status: 'Stopped' });
    expect(s.fake.changeCalls('action-services.ps1')[0]).toMatchObject({ elevate: true, args: ['-Mode', 'apply', '-Group', 'telemetry', '-Expect', 'DiagTrack:Auto'] });
    // nada fora do grupo foi tocado
    expect(s.fake.services['Fax']).toMatchObject({ startType: 'Auto' });
    expect(s.fake.services['XblAuthManager']).toMatchObject({ startType: 'Manual', status: 'Running' });

    const reverted = await s.service.revert('user-a', result.id, change.id);
    expect(reverted.ok).toBe(true);
    expect(s.fake.services['DiagTrack']).toMatchObject({ startType: 'Auto', status: 'Running' });
    expect(s.service.get('user-a', result.id)!.changes[0]!.status).toBe('reverted');
  });

  it('Xbox: sem marcar a confirmação, a execução real é recusada antes de qualquer leitura de alteração; com ela, só os serviços elegíveis do grupo mudam', async () => {
    const s = setup(plan);
    const refused = await s.service.start('user-a', request([item('services.xbox', false)]));
    expect(refused).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: expect.stringMatching(/exige que você marque a confirmação: Confirmo que não uso o app Xbox/) } });
    expect(s.fake.changeCalls()).toHaveLength(0);
    expect(s.fake.services['XblAuthManager']!.startType).toBe('Manual');

    const result = await s.run(request([item('services.xbox', true)]));
    expect(result.changes[0]!.status).toBe('applied');
    for (const name of ['XblAuthManager', 'XblGameSave', 'XboxNetApiSvc', 'XboxGipSvc']) expect(s.fake.services[name]!.startType, name).toBe('Disabled');
    expect(s.fake.services['DiagTrack']!.startType).toBe('Auto');
    expect(result.changes[0]!.undo).toEqual({ restore: 'XblAuthManager:Manual:1_XblGameSave:Manual:0_XboxNetApiSvc:Manual:0_XboxGipSvc:Manual:0' });

    await s.service.revert('user-a', result.id, result.changes[0]!.id);
    expect(s.fake.services['XblAuthManager']).toMatchObject({ startType: 'Manual', status: 'Running' });
    expect(s.fake.services['XblGameSave']).toMatchObject({ startType: 'Manual', status: 'Stopped' });
  });

  it('a simulação não exige confirmação nem ponto de restauração e não altera nada; ela lista os comandos exatos', async () => {
    const s = setup(plan);
    const sim = await s.run(request([item('services.xbox', false)], { dryRun: true, restorePoint: false }));
    expect(sim.dryRun).toBe(true);
    expect(sim.changes[0]!.status).toBe('simulated');
    expect(s.fake.changeCalls()).toHaveLength(0);
    expect(s.fake.services['XblAuthManager']!.startType).toBe('Manual');
  });

  it('o ponto de restauração é obrigatório: desmarcá-lo recusa o pedido (a interface não é a única barreira)', async () => {
    const s = setup(plan);
    const refused = await s.service.start('user-a', request([item('services.telemetry')], { restorePoint: false }));
    expect(refused).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: expect.stringMatching(/exige que o ponto de restauração do Windows seja criado antes/) } });
    expect(s.fake.calls.filter((c) => c.kind === 'change')).toHaveLength(0);
  });

  it('sem ponto de restauração (Proteção do Sistema desligada), o Mago PARA antes de alterar qualquer serviço e explica', async () => {
    const s = setup(plan);
    s.fake.quirks.add('restore-no-op'); // o Windows aceita o comando mas não cria o ponto, e não existe um recente
    const result = await s.run(request([item('services.telemetry')]));
    expect(result.restorePoint.status).toBe('not-created');
    expect(result.restorePoint.message).toMatch(/Proteção do Sistema/);
    expect(result.changes.every((c) => c.status === 'cancelled')).toBe(true);
    expect(s.fake.changeCalls('action-services.ps1')).toHaveLength(0);
    expect(s.fake.services['DiagTrack']).toMatchObject({ startType: 'Auto', status: 'Running' });
  });

  it('se o serviço mudou entre a leitura e a aplicação, nada é alterado (o script recusa); efeito nulo e falha do script não contam como aplicado', async () => {
    const changed = setup(plan);
    changed.fake.hook = (call) => {
      if (call.kind === 'change' && call.script === 'action-services.ps1') changed.fake.services['DiagTrack']!.startType = 'Manual';
    };
    const a = (await changed.run(request([item('services.telemetry')]))).changes[0]!;
    expect(a.status).toBe('failed');
    expect(a.summary).toMatch(/Nada foi alterado/);
    expect(a.canRevert).toBe(false);
    // o script recusou antes de tocar em qualquer coisa: o Mago NÃO "desfaz" por cima do que a pessoa mudou no meio-tempo
    expect(changed.fake.services['DiagTrack']!.startType).toBe('Manual');
    expect(changed.fake.changeCalls('action-services.ps1').map((c) => c.args[1])).toEqual(['apply']);

    const noEffect = setup(plan);
    noEffect.fake.quirks.add('services-no-effect');
    const b = (await noEffect.run(request([item('services.telemetry')]))).changes[0]!;
    expect(b.status).toBe('failed');
    expect(b.summary).toMatch(/não informa como desativado: DiagTrack/);
    expect(noEffect.fake.services['DiagTrack']).toMatchObject({ startType: 'Auto', status: 'Running' });

    const broken = setup(plan);
    broken.fake.quirks.add('services-script-fails');
    const c = (await broken.run(request([item('services.fax')]))).changes[0]!;
    expect(c.status).toBe('failed');
    expect(broken.fake.services['Fax']!.startType).toBe('Auto');
  });

  it('já desativado ou ausente: nada é alterado e a alteração aparece como "não era mais necessária"', async () => {
    const off = setup(plan);
    off.fake.services['DiagTrack']!.startType = 'Disabled';
    off.fake.services['DiagTrack']!.status = 'Stopped';
    expect((await off.run(request([item('services.telemetry')]))).changes[0]!.status).toBe('skipped');
    expect(off.fake.changeCalls('action-services.ps1')).toHaveLength(0);

    const missing = setup(plan);
    missing.fake.services['Fax'] = { exists: false, startType: null, status: null };
    expect((await missing.run(request([item('services.fax')]))).changes[0]!.status).toBe('skipped');
  });

  it('desfazer não sobrescreve uma escolha posterior: se a pessoa religou o serviço por conta própria, o Mago não mexe', async () => {
    const s = setup(plan);
    const applied = await s.run(request([item('services.telemetry')]));
    s.fake.services['DiagTrack']!.startType = 'Manual'; // a pessoa mexeu depois
    s.fake.calls = [];
    await s.service.revert('user-a', applied.id, applied.changes[0]!.id);
    const stored = s.service.get('user-a', applied.id)!.changes[0]!;
    expect(stored.status).toBe('applied');
    expect(stored.log.at(-1)?.message).toMatch(/não sobrescreve uma escolha/);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('o perfil Trabalho nunca executa estas ações: o pedido é recusado porque a alteração não faz parte do plano', async () => {
    const work = await planFor(SERVICES_ON([{ name: 'DiagTrack', startType: 'Auto', state: 'Running' }]), 'work', 'advanced');
    const s = setup(work.plan);
    const refused = await s.service.start('user-a', request([item('services.telemetry')]));
    expect(refused).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(s.fake.changeCalls()).toHaveLength(0);
  });
});
