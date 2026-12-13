import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HistoryRepo } from '../../src/main/actions/history-repo';
import { ExecutionService } from '../../src/main/actions/service';
import { openDatabase, type Db } from '../../src/main/db/database';
import type { RunRecord, StartExecutionInput } from '../../src/shared/optimization';
import type { RecommendationPlan } from '../../src/shared/recommendations';
import { ok } from '../../src/shared/result';
import { both, planFor } from './helpers/engine-fixtures';
import { BALANCED, FakeWindows, GB, SAVER, SCHEME } from './helpers/fake-windows';
import type { Raw } from './helpers/scan-fixtures';

/** Computador com TRIM desativado, estado máximo do processador em 70% e 4 GB de temporários antigos. */
const AUTO_VARIANT = {
  mutations: both(
    (raw: Raw) => {
      raw['storage']['trimDisabled'] = 1;
      raw['storage']['volumes'] = [{ letter: 'C', fileSystem: 'NTFS', sizeBytes: 500e9, freeBytes: 20e9, health: 'Healthy' }];
    },
    (raw: Raw) => {
      raw['power']['cpuMaxPctAC'] = 70;
      raw['temp'] = {
        user: { exists: true, bytes: 5 * 1024 ** 3, oldBytes: 4 * 1024 ** 3, files: 1, truncated: false },
        windows: { exists: false, bytes: 0, oldBytes: 0, files: 0, truncated: false }
      };
    }
  )
};

const TRIM = 'storage.trim-off';
const TEMP = 'storage.temp-cleanup';
const POWER = 'power.cpu-max-limited';
const PLAN = 'power.saver-plan';

const item = (recommendationId: string, confirmIrreversible = false, confirmCaution = false) => ({ recommendationId, confirmIrreversible, confirmCaution });
const request = (items: ReturnType<typeof item>[], over: Partial<StartExecutionInput> = {}): StartExecutionInput => ({
  items,
  restorePoint: false,
  dryRun: false,
  ...over
});

let plan: RecommendationPlan;
let planSaver: RecommendationPlan;
beforeAll(async () => {
  ({ plan } = await planFor(AUTO_VARIANT, 'general', 'intermediate'));
  // desktop com o plano de Economia de energia ativo
  ({ plan: planSaver } = await planFor(
    {
      mutations: both(
        (raw: Raw) => void (raw['platform'] = { chassisTypes: [3], batteryCount: 0 }),
        (raw: Raw) => {
          raw['power']['planGuid'] = SAVER;
          raw['power']['planName'] = 'Economia de energia';
        }
      )
    },
    'general',
    'intermediate'
  ));
});

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function addUser(db: Db, id: string): void {
  db.prepare('INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    `${id}@exemplo.com`,
    'Ana',
    'h',
    'r',
    1
  );
}

interface Setup {
  db: Db;
  fake: FakeWindows;
  repo: HistoryRepo;
  service: ExecutionService;
  emitted: RunRecord[];
  userId: string;
  scanBusy: { value: boolean };
}

function setup(forPlan: RecommendationPlan = plan): Setup {
  const db = openDatabase(':memory:');
  const userId = 'user-a';
  addUser(db, userId);
  const fake = new FakeWindows();
  const repo = new HistoryRepo(db);
  const emitted: RunRecord[] = [];
  const scanBusy = { value: false };
  let tick = 0;
  let ids = 0;
  const service = new ExecutionService({
    steps: fake,
    repo,
    plan: () => ok(forPlan),
    scriptsDir: 'C:\\inexistente',
    isScanBusy: () => scanBusy.value,
    emit: (run) => emitted.push(JSON.parse(JSON.stringify(run)) as RunRecord),
    now: () => fake.clock + ++tick,
    newId: () => uuid(++ids)
  });
  return { db, fake, repo, service, emitted, userId, scanBusy };
}

async function run(s: Setup, input: StartExecutionInput): Promise<RunRecord> {
  const result = await s.service.start(s.userId, input);
  if (!result.ok) throw new Error(`start falhou: ${result.error.message}`);
  return result.data;
}

describe('o plano de teste tem as ações automáticas esperadas', () => {
  it('TRIM, temporários e energia são automáticas e executáveis', () => {
    for (const id of [TRIM, TEMP, POWER]) {
      const r = plan.recommendations.find((x) => x.id === id);
      expect(r?.category, id).toBe('automatic');
      expect(r?.action?.executable, id).toBe(true);
    }
  });
});

describe('troca do plano de energia (Economia de energia → Equilibrado)', () => {
  it('o plano de teste traz a recomendação automática e não repete a do limite do processador', () => {
    const r = planSaver.recommendations.find((x) => x.id === PLAN);
    expect(r).toMatchObject({ category: 'automatic', level: 'intermediate', reversible: 'yes', requiresAdmin: true });
    expect(r?.action).toEqual({ id: 'power.set-balanced-plan', executable: true });
    expect(planSaver.recommendations.some((x) => x.id === POWER)).toBe(false);
  });

  it('lê, aplica com administrador, confere por nova leitura e guarda o plano anterior', async () => {
    const s = setup(planSaver);
    const result = await run(s, request([item(PLAN)]));
    const change = result.changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.undo).toEqual({ previousGuid: SAVER, leftGuid: BALANCED });
    expect(change.canRevert).toBe(true);
    expect(change.before?.map((i) => i.value)).toEqual(['Economia de energia', 'Economia de energia']);
    expect(change.after?.[0]?.value).toBe('Equilibrado');
    expect(s.fake.plan.active).toBe(BALANCED);
    const calls = s.fake.changeCalls('action-power-plan.ps1');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ elevate: true, args: ['-Mode', 'apply', '-ExpectedGuid', SAVER] });
    expect(s.fake.calls.at(-1)).toMatchObject({ kind: 'read', script: 'action-power-plan.ps1', args: ['-Mode', 'check'] });
  });

  it('se o plano Equilibrado já está ativo, nada é alterado', async () => {
    const s = setup(planSaver);
    s.fake.plan.active = BALANCED;
    const result = await run(s, request([item(PLAN)]));
    expect(result.changes[0]?.status).toBe('skipped');
    expect(result.changes[0]?.summary).toMatch(/Equilibrado já está ativo/);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('se o plano ativo agora é personalizado, o Mago não o troca (plano velho nunca é aplicado)', async () => {
    const s = setup(planSaver);
    s.fake.existingPlans.add(SCHEME);
    s.fake.plan.active = SCHEME;
    const result = await run(s, request([item(PLAN)]));
    expect(result.changes[0]?.status).toBe('skipped');
    expect(result.changes[0]?.summary).toMatch(/não troca outros planos/);
    expect(s.fake.plan.active).toBe(SCHEME);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('o script diz que deu certo mas o plano não mudou: não é contado como aplicado', async () => {
    const s = setup(planSaver);
    s.fake.quirks.add('plan-no-effect');
    const result = await run(s, request([item(PLAN)]));
    expect(result.changes[0]?.status).toBe('failed');
    expect(result.changes[0]?.summary).toMatch(/não informa o plano Equilibrado como ativo/);
    expect(s.fake.plan.active).toBe(SAVER);
    expect(result.status).toBe('failed');
  });

  it('erro do script: o plano continua como estava e o erro aparece no resumo', async () => {
    const s = setup(planSaver);
    s.fake.quirks.add('plan-script-fails');
    const result = await run(s, request([item(PLAN)]));
    expect(result.changes[0]?.status).toBe('failed');
    expect(result.changes[0]?.summary).toMatch(/powercfg terminou com o codigo 1/);
    expect(s.fake.plan.active).toBe(SAVER);
  });

  it('desfazer reativa o plano anterior e confere', async () => {
    const s = setup(planSaver);
    const applied = await run(s, request([item(PLAN)]));
    s.fake.calls = [];
    const result = await s.service.revert(s.userId, applied.id, applied.changes[0]!.id);
    expect(result.ok).toBe(true);
    expect(s.fake.plan.active).toBe(SAVER);
    expect(s.fake.changeCalls('action-power-plan.ps1')[0]?.args).toEqual(['-Mode', 'revert', '-PreviousGuid', SAVER]);
    expect(s.service.get(s.userId, applied.id)!.changes[0]!.status).toBe('reverted');
  });

  it('NÃO sobrescreve uma escolha posterior: se a pessoa trocou de plano depois, desfazer recusa', async () => {
    const s = setup(planSaver);
    const applied = await run(s, request([item(PLAN)]));
    s.fake.existingPlans.add(SCHEME);
    s.fake.plan.active = SCHEME; // a pessoa escolheu outro plano
    s.fake.calls = [];
    await s.service.revert(s.userId, applied.id, applied.changes[0]!.id);
    const stored = s.service.get(s.userId, applied.id)!.changes[0]!;
    expect(stored.status).toBe('applied');
    expect(stored.log.at(-1)?.message).toMatch(/não sobrescreve uma escolha/);
    expect(s.fake.plan.active).toBe(SCHEME);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('se o plano anterior foi apagado, desfazer informa isso e nada muda', async () => {
    const s = setup(planSaver);
    const applied = await run(s, request([item(PLAN)]));
    s.fake.existingPlans.delete(SAVER);
    await s.service.revert(s.userId, applied.id, applied.changes[0]!.id);
    const stored = s.service.get(s.userId, applied.id)!.changes[0]!;
    expect(stored.status).toBe('applied');
    expect(stored.log.at(-1)?.message).toMatch(/não existe mais/);
    expect(s.fake.plan.active).toBe(BALANCED);
  });

  it('a simulação mostra o comando exato e não altera o plano', async () => {
    const s = setup(planSaver);
    const result = await run(s, request([item(PLAN)], { dryRun: true }));
    expect(result.changes[0]?.status).toBe('simulated');
    expect(result.changes[0]?.log.map((l) => l.message)).toContain('Executaria: powercfg.exe /setactive SCHEME_BALANCED');
    expect(s.fake.plan.active).toBe(SAVER);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });
});

describe('aplicar uma alteração reversível (TRIM)', () => {
  let s: Setup;
  beforeEach(() => {
    s = setup();
  });

  it('lê, cria o ponto de restauração, aplica com administrador, confere e registra no histórico', async () => {
    const result = await run(s, request([item(TRIM)], { restorePoint: true }));

    expect(result.status).toBe('completed');
    expect(result.restorePoint.status).toBe('created');
    const change = result.changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.canRevert).toBe(true);
    expect(change.undo).toEqual({ previousValue: 1, leftValue: 0 });
    expect(change.before?.[0]?.value).toMatch(/Desativado/);
    expect(change.after?.[0]?.value).toMatch(/Ativo/);
    expect(s.fake.trim).toBe(0);

    // o ponto de restauração vem ANTES da alteração, e ambos pedem administrador (o app não está elevado)
    const changes = s.fake.changeCalls();
    expect(changes.map((c) => c.script)).toEqual(['action-restore-point.ps1', 'action-trim.ps1']);
    expect(changes.every((c) => c.elevate === true)).toBe(true);
    expect(changes[1]?.args).toEqual(['-Mode', 'apply']);

    // a conferência é uma leitura nova DEPOIS da alteração, não a resposta do script
    const last = s.fake.calls.at(-1)!;
    expect(last).toMatchObject({ kind: 'read', script: 'action-trim.ps1', args: ['-Mode', 'check'] });

    // o histórico guarda exatamente o que foi devolvido
    expect(s.service.get(s.userId, result.id)).toEqual(JSON.parse(JSON.stringify(result)));
    expect(s.service.list(s.userId)).toHaveLength(1);
  });

  it('o log registra o script e o início do hash, para auditoria', async () => {
    const result = await run(s, request([item(TRIM)]));
    const messages = result.changes[0]!.log.map((l) => l.message);
    expect(messages.some((m) => m.includes('action-trim.ps1') && m.includes('SHA-256 aaaaaaaaaaaa'))).toBe(true);
    expect(messages.some((m) => m.includes('fsutil.exe behavior set DisableDeleteNotify 0'))).toBe(true);
  });

  it('se o app já está elevado, não pede administrador', async () => {
    s.fake.elevated = true;
    await run(s, request([item(TRIM)], { restorePoint: true }));
    expect(s.fake.changeCalls().every((c) => c.elevate === false)).toBe(true);
  });

  it('sem pedir ponto de restauração, nenhum é criado e o relatório diz isso', async () => {
    const result = await run(s, request([item(TRIM)], { restorePoint: false }));
    expect(result.restorePoint.status).toBe('not-requested');
    expect(s.fake.changeCalls('action-restore-point.ps1')).toHaveLength(0);
  });

  it('o progresso emitido termina com o mesmo registro que a execução devolve', async () => {
    const result = await run(s, request([item(TRIM)]));
    expect(s.emitted.length).toBeGreaterThan(3);
    expect(s.emitted[0]?.status).toBe('running'); // o primeiro evento mostra a execução começando
    expect(s.emitted.some((r) => r.changes[0]?.status === 'running')).toBe(true);
    expect(s.emitted.at(-1)).toEqual(JSON.parse(JSON.stringify(result))); // o último já é o registro fechado
    expect(result.status).toBe('completed');
    expect(s.service.status(s.userId)).toBeNull(); // nada em andamento depois que termina
  });
});

describe('não aplica o que já não faz sentido', () => {
  it('se o TRIM já está ativo, nada é alterado e nenhum ponto de restauração é criado', async () => {
    const s = setup();
    s.fake.trim = 0;
    const result = await run(s, request([item(TRIM)], { restorePoint: true }));
    expect(result.changes[0]?.status).toBe('skipped');
    expect(result.changes[0]?.summary).toMatch(/já está ativo/);
    expect(result.status).toBe('completed');
    expect(result.note).toMatch(/Nada a aplicar/);
    expect(result.restorePoint.status).toBe('not-needed');
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('se o Windows mudou entre a primeira leitura e a aplicação, a alteração é pulada (plano velho nunca é aplicado)', async () => {
    const s = setup();
    // alguém ativa o TRIM justamente durante a criação do ponto de restauração
    s.fake.hook = (call) => {
      if (call.kind === 'change' && call.script === 'action-restore-point.ps1') s.fake.trim = 0;
    };
    const result = await run(s, request([item(TRIM)], { restorePoint: true }));
    expect(result.changes[0]?.status).toBe('skipped');
    expect(s.fake.changeCalls('action-trim.ps1')).toHaveLength(0);
  });

  it('o estado máximo do processador já em 100% também é pulado', async () => {
    const s = setup();
    s.fake.power.value = 100;
    const result = await run(s, request([item(POWER)]));
    expect(result.changes[0]?.status).toBe('skipped');
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('sem arquivos antigos, a limpeza é pulada', async () => {
    const s = setup();
    s.fake.temp.eligibleFiles = 0;
    s.fake.temp.eligibleBytes = 0;
    const result = await run(s, request([item(TEMP, true)]));
    expect(result.changes[0]?.status).toBe('skipped');
    expect(s.fake.changeCalls()).toHaveLength(0);
  });
});

describe('conferência independente e desfazer automático', () => {
  it('o script diz que deu certo mas o Windows não mudou: NÃO é contado como aplicado', async () => {
    const s = setup();
    s.fake.quirks.add('trim-no-effect');
    const result = await run(s, request([item(TRIM)]));
    const change = result.changes[0]!;
    expect(change.status).toBe('failed');
    expect(change.summary).toMatch(/ainda não informa o TRIM como ativo/);
    expect(change.canRevert).toBe(false);
    expect(result.status).toBe('failed');
    expect(s.fake.trim).toBe(1);
  });

  it('o script falha: o erro do script aparece no resumo e nada fica alterado', async () => {
    const s = setup();
    s.fake.quirks.add('trim-script-fails');
    const result = await run(s, request([item(TRIM)]));
    expect(result.changes[0]?.status).toBe('failed');
    expect(result.changes[0]?.summary).toMatch(/fsutil terminou com o codigo 1/);
    expect(s.fake.trim).toBe(1);
  });

  it('valor diferente do esperado (80% em vez de 100%): desfaz sozinho para o valor anterior', async () => {
    const s = setup();
    s.fake.quirks.add('power-partial');
    const result = await run(s, request([item(POWER)]));
    const change = result.changes[0]!;
    expect(change.status).toBe('failed');
    expect(change.summary).toMatch(/desfeita automaticamente/);
    expect(change.canRevert).toBe(false);
    expect(s.fake.power.value).toBe(70); // voltou ao valor de antes
    const calls = s.fake.changeCalls('action-power-max-cpu.ps1');
    expect(calls.map((c) => c.args[1])).toEqual(['apply', 'revert']);
    expect(calls[0]?.args).toEqual(['-Mode', 'apply', '-SchemeGuid', SCHEME]);
    expect(calls[1]?.args).toEqual(['-Mode', 'revert', '-SchemeGuid', SCHEME, '-PreviousValue', '70']);
  });

  it('se nem o desfazer automático funciona, o registro diz isso claramente e permite tentar de novo', async () => {
    const s = setup();
    s.fake.quirks.add('power-partial');
    s.fake.quirks.add('revert-fails');
    const result = await run(s, request([item(POWER)]));
    const change = result.changes[0]!;
    expect(change.status).toBe('revert-failed');
    expect(change.canRevert).toBe(true);
    expect(change.summary).toMatch(/não foi possível desfazer automaticamente/);
    expect(result.status).toBe('failed');
  });

  it('se não dá para ler o Windows depois de aplicar, o app não afirma sucesso', async () => {
    const s = setup();
    s.fake.quirks.add('read-fails-after-change');
    const result = await run(s, request([item(TRIM)]));
    const change = result.changes[0]!;
    expect(change.status).toBe('failed');
    expect(change.summary).toMatch(/não afirma que a alteração funcionou/);
    expect(change.canRevert).toBe(true); // há valor anterior guardado
  });
});

describe('permissão de administrador (UAC)', () => {
  it('recusar o UAC na alteração: nada muda, e o resultado é "recusada", não erro', async () => {
    const s = setup();
    s.fake.declineElevation = true;
    const result = await run(s, request([item(TRIM)]));
    expect(result.changes[0]?.status).toBe('declined');
    expect(result.changes[0]?.summary).toMatch(/recusou/);
    expect(result.status).toBe('cancelled');
    expect(s.fake.trim).toBe(1);
  });

  it('recusar o UAC do ponto de restauração: NENHUMA alteração é feita', async () => {
    const s = setup();
    s.fake.declineElevation = true;
    const result = await run(s, request([item(TRIM), item(POWER)], { restorePoint: true }));
    expect(result.restorePoint.status).toBe('declined');
    expect(result.note).toMatch(/Nenhuma alteração foi feita/);
    expect(result.changes.map((c) => c.status)).toEqual(['cancelled', 'cancelled']);
    expect(s.fake.trim).toBe(1);
    expect(s.fake.power.value).toBe(70);
  });

  it('a limpeza de temporários nunca pede administrador', async () => {
    const s = setup();
    s.fake.declineElevation = true; // se pedisse, seria recusada
    const result = await run(s, request([item(TEMP, true)]));
    expect(result.changes[0]?.status).toBe('applied');
    expect(s.fake.changeCalls('action-clean-temp.ps1')[0]?.elevate).toBe(false);
  });
});

describe('ponto de restauração', () => {
  it('o Windows cria no máximo um por dia: com um recente, segue em frente e explica', async () => {
    const s = setup();
    s.fake.restorePoints = [{ sequence: 7, createdAt: new Date(s.fake.clock - 5 * 3600_000).toISOString() }];
    const result = await run(s, request([item(TRIM)], { restorePoint: true }));
    expect(result.restorePoint.status).toBe('recent-exists');
    expect(result.restorePoint.message).toMatch(/no máximo um por dia/);
    expect(result.changes[0]?.status).toBe('applied');
    expect(s.fake.restorePoints).toHaveLength(1); // não fingiu ter criado outro
  });

  it('se o ponto não foi criado e não há um recente, a execução PARA antes de alterar algo', async () => {
    const s = setup();
    s.fake.quirks.add('restore-no-op');
    s.fake.restorePoints = [{ sequence: 7, createdAt: new Date(s.fake.clock - 3 * 86_400_000).toISOString() }];
    const result = await run(s, request([item(TRIM)], { restorePoint: true }));
    expect(result.restorePoint.status).toBe('not-created');
    expect(result.restorePoint.message).toMatch(/Proteção do Sistema/);
    expect(result.changes[0]?.status).toBe('cancelled');
    expect(s.fake.trim).toBe(1);
  });

  it('falha ao criar o ponto: também para antes de alterar algo', async () => {
    const s = setup();
    s.fake.quirks.add('restore-fails');
    const result = await run(s, request([item(TRIM)], { restorePoint: true }));
    expect(result.restorePoint.status).toBe('failed');
    expect(result.changes[0]?.status).toBe('cancelled');
    expect(s.fake.trim).toBe(1);
  });

  it('só limpeza de arquivos: não cria ponto (ele não recuperaria arquivos) e explica por quê', async () => {
    const s = setup();
    const result = await run(s, request([item(TEMP, true)], { restorePoint: true }));
    expect(result.restorePoint.status).toBe('not-needed');
    expect(result.restorePoint.message).toMatch(/Restauração do Sistema/);
    expect(s.fake.changeCalls('action-restore-point.ps1')).toHaveLength(0);
  });
});

describe('simulação (dry-run)', () => {
  it('não faz NENHUMA alteração, mostra os comandos reais e não cria ponto de restauração', async () => {
    const s = setup();
    const result = await run(s, request([item(TRIM), item(POWER), item(TEMP, true)], { dryRun: true, restorePoint: true }));

    expect(s.fake.changeCalls()).toHaveLength(0);
    expect(s.fake.trim).toBe(1);
    expect(s.fake.power.value).toBe(70);
    expect(s.fake.temp.eligibleFiles).toBe(40);
    expect(s.fake.restorePoints).toHaveLength(0);

    expect(result.dryRun).toBe(true);
    expect(result.status).toBe('completed');
    expect(result.changes.map((c) => c.status)).toEqual(['simulated', 'simulated', 'simulated']);
    expect(result.restorePoint.status).toBe('simulated');
    expect(result.changes.every((c) => !c.canRevert && c.undo !== undefined)).toBe(true);

    const logs = result.changes.flatMap((c) => c.log.map((l) => l.message));
    expect(logs).toContain('Executaria: fsutil.exe behavior set DisableDeleteNotify 0');
    expect(logs).toContain(`Executaria: powercfg.exe /setacvalueindex ${SCHEME} SUB_PROCESSOR PROCTHROTTLEMAX 100`);
    expect(logs).toContain(`Executaria: powercfg.exe /setactive ${SCHEME}`);
    expect(result.restorePoint.message).toMatch(/Checkpoint-Computer/);
  });

  it('toda chamada da simulação leva -DryRun (o caminho de leitura recusaria qualquer outra coisa)', async () => {
    const s = setup();
    await run(s, request([item(TRIM)], { dryRun: true }));
    const reads = s.fake.calls.filter((c) => c.kind === 'read' && c.args[1] === 'apply');
    expect(reads.length).toBeGreaterThan(0);
    for (const call of reads) expect(call.args).toContain('-DryRun');
  });
});

describe('várias alterações, ordem e cancelamento', () => {
  it('as reversíveis vêm primeiro; a que apaga arquivos fica por último, qualquer que seja a ordem pedida', async () => {
    const s = setup();
    const result = await run(s, request([item(TEMP, true), item(TRIM), item(POWER)], { restorePoint: true }));
    expect(result.changes.map((c) => c.recommendationId)).toEqual([TRIM, POWER, TEMP]);
    expect(s.fake.changeCalls().map((c) => c.script)).toEqual([
      'action-restore-point.ps1',
      'action-trim.ps1',
      'action-power-max-cpu.ps1',
      'action-clean-temp.ps1'
    ]);
    expect(result.changes.map((c) => c.status)).toEqual(['applied', 'applied', 'applied']);
  });

  it('a limpeza informa o que foi apagado e o que ficou, e não pode ser desfeita', async () => {
    const s = setup();
    const result = await run(s, request([item(TEMP, true)]));
    const change = result.changes[0]!;
    expect(change.status).toBe('applied');
    expect(change.irreversible).toBe(true);
    expect(change.canRevert).toBe(false);
    expect(change.undo).toBeNull();
    expect(change.summary).toMatch(/Apagou 37 arquivos/);
    expect(change.summary).toMatch(/3 foram ignorados/);
    expect(change.summary).toMatch(/Espaço livre no volume/);
    expect(s.fake.temp.eligibleFiles).toBe(3); // os que estavam em uso ficaram
  });

  it('cancelar vale entre etapas: a etapa em andamento termina e é conferida, as seguintes não começam', async () => {
    const s = setup();
    s.fake.hook = (call) => {
      if (call.kind === 'change' && call.script === 'action-trim.ps1') s.service.cancel();
    };
    const result = await run(s, request([item(TRIM), item(POWER), item(TEMP, true)]));
    expect(result.changes.map((c) => c.status)).toEqual(['applied', 'cancelled', 'cancelled']);
    expect(result.status).toBe('partial');
    expect(s.fake.trim).toBe(0); // a etapa que já estava rodando terminou e foi conferida
    expect(s.fake.power.value).toBe(70);
    expect(s.fake.temp.eligibleFiles).toBe(40);
  });

  it('cancelar sem ter aplicado nada resulta em "cancelada"', async () => {
    const s = setup();
    s.fake.hook = (call) => {
      if (call.kind === 'read') s.service.cancel();
    };
    const result = await run(s, request([item(TRIM), item(POWER)]));
    expect(result.status).toBe('cancelled');
    expect(result.changes.every((c) => c.status === 'cancelled')).toBe(true);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });
});

describe('validação do pedido (o que a interface pode e não pode pedir)', () => {
  it('ação irreversível sem a confirmação específica é recusada antes de qualquer leitura ou alteração', async () => {
    const s = setup();
    const result = await s.service.start(s.userId, request([item(TEMP, false)]));
    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(s.fake.calls).toHaveLength(0);
    expect(s.service.list(s.userId)).toHaveLength(0);
  });

  it('a simulação não exige a confirmação de irreversibilidade (ela não apaga nada)', async () => {
    const s = setup();
    const result = await run(s, request([item(TEMP, false)], { dryRun: true }));
    expect(result.changes[0]?.status).toBe('simulated');
    expect(s.fake.temp.eligibleFiles).toBe(40);
    expect(s.fake.changeCalls()).toHaveLength(0);
  });

  it('a confirmação de uma ação irreversível não vale para as outras (cada uma é checada)', async () => {
    const s = setup();
    const result = await s.service.start(s.userId, request([item(TRIM, true), item(TEMP, false)]));
    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(s.fake.calls).toHaveLength(0);
  });

  it('recomendação que não é automática, que não existe ou repetida é recusada', async () => {
    const s = setup();
    const manual = plan.recommendations.find((r) => r.category === 'manual');
    expect(manual, 'o plano de teste precisa ter uma recomendação manual').toBeDefined();
    for (const id of [manual!.id, 'inventada.regra', '../../x']) {
      const result = await s.service.start(s.userId, request([item(id)]));
      expect(result, id).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    }
    const duplicated = await s.service.start(s.userId, request([item(TRIM), item(TRIM)]));
    expect(duplicated).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(s.fake.calls).toHaveLength(0);
  });

  it('não começa uma execução durante uma análise, nem duas ao mesmo tempo', async () => {
    const s = setup();
    s.scanBusy.value = true;
    expect(await s.service.start(s.userId, request([item(TRIM)]))).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    s.scanBusy.value = false;

    let second: Awaited<ReturnType<ExecutionService['start']>> | null = null;
    let revert: Awaited<ReturnType<ExecutionService['revert']>> | null = null;
    s.fake.hook = (call) => {
      if (call.kind === 'change' && call.script === 'action-trim.ps1' && second === null) {
        void s.service.start(s.userId, request([item(POWER)])).then((r) => (second = r));
        void s.service.revert(s.userId, uuid(1), uuid(2)).then((r) => (revert = r));
      }
    };
    expect(s.service.isBusy()).toBe(false);
    await run(s, request([item(TRIM)]));
    await Promise.resolve();
    expect(second).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(revert).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    expect(s.service.isBusy()).toBe(false);
  });
});

describe('desfazer a partir do histórico', () => {
  let s: Setup;
  let applied: RunRecord;
  beforeEach(async () => {
    s = setup();
    applied = await run(s, request([item(TRIM), item(POWER)]));
    s.fake.calls = [];
  });

  it('restaura o valor anterior, confere e registra quando foi desfeita', async () => {
    const change = applied.changes.find((c) => c.recommendationId === TRIM)!;
    const result = await s.service.revert(s.userId, applied.id, change.id);
    expect(result.ok).toBe(true);
    expect(s.fake.trim).toBe(1);
    const stored = s.service.get(s.userId, applied.id)!.changes.find((c) => c.id === change.id)!;
    expect(stored.status).toBe('reverted');
    expect(stored.revertedAt).not.toBeNull();
    expect(stored.canRevert).toBe(false);
    expect(stored.summary).toMatch(/^Desfeita:/);
    expect(s.fake.changeCalls('action-trim.ps1')[0]?.args).toEqual(['-Mode', 'revert', '-PreviousValue', '1']);
  });

  it('desfazer duas vezes é recusado', async () => {
    const change = applied.changes[0]!;
    expect((await s.service.revert(s.userId, applied.id, change.id)).ok).toBe(true);
    const again = await s.service.revert(s.userId, applied.id, change.id);
    expect(again).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });

  it('NÃO sobrescreve uma escolha posterior da pessoa: se o valor mudou depois, recusa e explica', async () => {
    const change = applied.changes.find((c) => c.recommendationId === POWER)!;
    s.fake.power.value = 60; // a pessoa mexeu depois da otimização
    const result = await s.service.revert(s.userId, applied.id, change.id);
    expect(result.ok).toBe(true);
    const stored = s.service.get(s.userId, applied.id)!.changes.find((c) => c.id === change.id)!;
    expect(stored.status).toBe('applied');
    expect(stored.canRevert).toBe(true);
    expect(stored.log.at(-1)?.message).toMatch(/não sobrescreve uma escolha/);
    expect(s.fake.power.value).toBe(60);
    expect(s.fake.changeCalls('action-power-max-cpu.ps1')).toHaveLength(0);
  });

  it('se já estava no valor anterior, não executa nada e marca como desfeita', async () => {
    const change = applied.changes.find((c) => c.recommendationId === TRIM)!;
    s.fake.trim = 1;
    await s.service.revert(s.userId, applied.id, change.id);
    expect(s.fake.changeCalls()).toHaveLength(0);
    expect(s.service.get(s.userId, applied.id)!.changes.find((c) => c.id === change.id)!.status).toBe('reverted');
  });

  it('recusar o UAC ao desfazer mantém a alteração aplicada e pode tentar de novo', async () => {
    const change = applied.changes.find((c) => c.recommendationId === TRIM)!;
    s.fake.declineElevation = true;
    await s.service.revert(s.userId, applied.id, change.id);
    let stored = s.service.get(s.userId, applied.id)!.changes.find((c) => c.id === change.id)!;
    expect(stored.status).toBe('applied');
    expect(stored.canRevert).toBe(true);
    expect(s.fake.trim).toBe(0);
    s.fake.declineElevation = false;
    await s.service.revert(s.userId, applied.id, change.id);
    stored = s.service.get(s.userId, applied.id)!.changes.find((c) => c.id === change.id)!;
    expect(stored.status).toBe('reverted');
  });

  it('a limpeza de temporários não oferece desfazer', async () => {
    const cleaned = await run(s, request([item(TEMP, true)]));
    const result = await s.service.revert(s.userId, cleaned.id, cleaned.changes[0]!.id);
    expect(result).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });

  it('um registro adulterado no banco não consegue montar um comando perigoso', async () => {
    const run2 = s.service.get(s.userId, applied.id)!;
    const change = run2.changes.find((c) => c.recommendationId === POWER)!;
    change.undo = { schemeGuid: 'x; calc.exe', previousValue: 70, leftValue: 100 };
    s.repo.save(s.userId, run2);
    s.fake.calls = [];
    await s.service.revert(s.userId, applied.id, change.id);
    expect(s.fake.changeCalls()).toHaveLength(0);
    expect(s.service.get(s.userId, applied.id)!.changes.find((c) => c.id === change.id)!.status).toBe('applied');
  });
});

describe('histórico: isolamento, interrupção e limite', () => {
  it('um usuário nunca vê, desfaz nem apaga a execução de outro', async () => {
    const s = setup();
    addUser(s.db, 'user-b');
    const result = await run(s, request([item(TRIM)]));
    expect(s.service.get('user-b', result.id)).toBeNull();
    expect(s.service.list('user-b')).toEqual([]);
    expect(await s.service.revert('user-b', result.id, result.changes[0]!.id)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(s.service.delete('user-b', result.id)).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(s.service.get(s.userId, result.id)).not.toBeNull();
    expect(s.fake.trim).toBe(0); // nada foi desfeito
  });

  it('apagar uma execução do histórico funciona; excluir o usuário apaga tudo em cascata', async () => {
    const s = setup();
    const a = await run(s, request([item(TRIM)]));
    s.fake.trim = 1;
    await run(s, request([item(TRIM)]));
    expect(s.service.list(s.userId)).toHaveLength(2);
    expect(s.service.delete(s.userId, a.id)).toMatchObject({ ok: true });
    expect(s.service.list(s.userId)).toHaveLength(1);
    s.db.prepare('DELETE FROM users WHERE id = ?').run(s.userId);
    expect(s.service.list(s.userId)).toHaveLength(0);
    expect(s.db.prepare('SELECT COUNT(*) AS n FROM optimization_runs').get()).toEqual({ n: 0 });
  });

  it('uma execução que ficou "em andamento" (app fechado no meio) vira "interrompida" na próxima abertura', async () => {
    const s = setup();
    const done = await run(s, request([item(TRIM), item(POWER)]));
    const stuck = JSON.parse(JSON.stringify(done)) as RunRecord;
    stuck.id = uuid(900);
    stuck.status = 'running';
    stuck.finishedAt = null;
    stuck.changes[0]!.status = 'running';
    stuck.changes[1]!.status = 'pending';
    s.repo.save(s.userId, stuck);

    expect(s.repo.markInterrupted(Date.now())).toBe(1);
    const reopened = s.service.get(s.userId, stuck.id)!;
    expect(reopened.status).toBe('interrupted');
    expect(reopened.changes[0]?.status).toBe('failed');
    expect(reopened.changes[0]?.summary).toMatch(/não foi conferido/);
    expect(reopened.changes[1]?.status).toBe('cancelled');
    expect(s.repo.markInterrupted(Date.now())).toBe(0); // idempotente
  });

  it('guarda só as 100 execuções mais recentes', () => {
    const s = setup();
    const base: RunRecord = {
      id: '',
      startedAt: 0,
      finishedAt: 1,
      status: 'completed',
      dryRun: true,
      goal: 'general',
      level: 'basic',
      scanId: 's',
      restorePoint: { status: 'simulated', message: 'x' },
      changes: [],
      note: null
    };
    for (let i = 1; i <= 105; i++) s.repo.save(s.userId, { ...base, id: uuid(i), startedAt: i });
    s.repo.prune(s.userId);
    const kept = s.repo.list(s.userId, 500);
    expect(kept).toHaveLength(100);
    expect(kept.at(-1)?.startedAt).toBe(6); // as 5 mais antigas saíram
  });
});

describe('prévia antes da aprovação', () => {
  it('lê o estado real de cada ação do plano, sem alterar nada', async () => {
    const s = setup();
    const result = await s.service.preview(s.userId);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const ids = result.data.items.map((i) => i.recommendation.id).sort();
    expect(ids).toEqual([POWER, TEMP, TRIM, 'personalize.mago-wallpaper'].sort());
    for (const it of result.data.items) {
      expect(it.checkError).toBeNull();
      expect(it.check?.applicable).toBe(true);
      expect(it.action.script.sha256).toMatch(/^a{64}$/);
      expect(it.action.commands.length).toBeGreaterThan(0);
    }
    const temp = result.data.items.find((i) => i.recommendation.id === TEMP)!;
    expect(temp.action).toMatchObject({ irreversible: true, requiresAdmin: false });
    expect(temp.check?.reason).toMatch(/40 arquivos/);
    expect(result.data.isElevated).toBe(false);
    expect(s.fake.changeCalls()).toHaveLength(0);
    expect(s.fake.calls.every((c) => c.kind === 'read' && c.args.join(' ') === '-Mode check')).toBe(true);
  });

  it('mostra o motivo quando a condição que motivou a recomendação não existe mais', async () => {
    const s = setup();
    s.fake.trim = 0;
    const result = await s.service.preview(s.userId);
    const trim = result.ok ? result.data.items.find((i) => i.recommendation.id === TRIM) : undefined;
    expect(trim?.check?.applicable).toBe(false);
    expect(trim?.check?.reason).toMatch(/já está ativo/);
  });

  it('o conteúdo do script só é entregue se o arquivo bate com o hash registrado', async () => {
    const s = setup();
    expect(await s.service.scriptSource('storage.enable-trim')).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(await s.service.scriptSource('collect-hardware.ps1')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });
});

void GB;
