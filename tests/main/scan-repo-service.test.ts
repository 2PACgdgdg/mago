import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ScanProgress, ScanResult } from '../../src/shared/scan';
import { openDatabase, type Db } from '../../src/main/db/database';
import { ScriptError } from '../../src/main/scan/runner';
import { SCANS_KEPT, ScanRepo, summarize } from '../../src/main/scan/scan-repo';
import { ScanService } from '../../src/main/scan/scan-service';
import { runFixtureScan } from './helpers/scan-fixtures';

let base: ScanResult;
beforeAll(async () => {
  base = (await runFixtureScan()).scan;
});

let db: Db;
let repo: ScanRepo;

function addUser(id: string) {
  db.prepare(
    `INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, 'U', 'h', 'r', 1)`
  ).run(id, `${id}@x.com`);
}

const scanAt = (n: number): ScanResult => ({ ...base, id: `scan-${n}`, finishedAt: 1_000 + n, startedAt: 900 + n });

beforeEach(() => {
  db = openDatabase(':memory:');
  repo = new ScanRepo(db);
  addUser('u1');
  addUser('u2');
});

describe('repositório de análises', () => {
  it('salva e devolve a mais recente, com todos os dados', () => {
    repo.save('u1', scanAt(1));
    repo.save('u1', scanAt(2));
    const latest = repo.latest('u1');
    expect(latest?.id).toBe('scan-2');
    expect(latest?.cpu.architecture.value).toBe('Zen 4 (Raphael)');
    expect(latest).toEqual(scanAt(2));
  });

  it('mantém só as análises mais recentes de cada usuário', () => {
    for (let i = 1; i <= SCANS_KEPT + 5; i++) repo.save('u1', scanAt(i));
    repo.save('u2', scanAt(900));
    expect(repo.count('u1')).toBe(SCANS_KEPT);
    expect(repo.count('u2')).toBe(1); // a poda de um usuário não toca nos dados de outro
    const ids = repo.list('u1').map((s) => s.id);
    expect(ids[0]).toBe(`scan-${SCANS_KEPT + 5}`);
    expect(ids).not.toContain('scan-1');
  });

  it('cada usuário só enxerga as suas análises', () => {
    repo.save('u1', scanAt(1));
    expect(repo.latest('u2')).toBeNull();
    expect(repo.list('u2')).toEqual([]);
  });

  it('o resumo traz o essencial para listas', () => {
    const s = summarize(base);
    expect(s.cpu).toMatch(/Ryzen 9 7900X/);
    expect(s.gpus).toEqual(['AMD Radeon(TM) Graphics', 'NVIDIA GeForce RTX 5060']);
    expect(s.memoryGB).toBe(32);
    expect(s.completeness.verified).toBeGreaterThan(0);
    expect(s.attentionCount).toBe(base.observations.filter((o) => o.severity === 'attention').length);
  });

  it('apagar a conta apaga as análises (cascata)', () => {
    repo.save('u1', scanAt(1));
    db.prepare(`DELETE FROM users WHERE id = 'u1'`).run();
    expect(repo.count('u1')).toBe(0);
  });

  it('uma análise salva corrompida é ignorada em vez de quebrar o app', () => {
    repo.save('u1', scanAt(1));
    db.prepare(`UPDATE scans SET payload = '{não é json' WHERE id = 'scan-1'`).run();
    expect(repo.latest('u1')).toBeNull();
  });
});

describe('serviço de análise', () => {
  const makeService = (run: (emit: (p: ScanProgress) => void, signal?: AbortSignal) => Promise<ScanResult>) => {
    const events: ScanProgress[] = [];
    const service = new ScanService({ run }, repo, (p) => events.push(p));
    return { service, events };
  };

  it('executa, salva e informa o andamento até o fim', async () => {
    const { service, events } = makeService(async () => scanAt(1));
    const result = await service.start('u1');
    expect(result.ok).toBe(true);
    expect(repo.latest('u1')?.id).toBe('scan-1');
    expect(events.map((e) => `${e.step}:${e.state}`)).toEqual(['saving:running', 'saving:done']);
  });

  it('só permite uma análise por vez', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let n = 0;
    const { service } = makeService(async () => {
      await gate;
      return scanAt(++n); // cada execução tem um id novo
    });
    const first = service.start('u1');
    const second = await service.start('u1');
    expect(second).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    release();
    expect((await first).ok).toBe(true);
    // depois de terminar, outra análise pode começar
    expect((await service.start('u1')).ok).toBe(true);
  });

  it('cancelar interrompe e NÃO salva nada', async () => {
    const { service } = makeService(
      (_emit, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new ScriptError('cancelled', 'Análise cancelada.')));
        })
    );
    const pending = service.start('u1');
    expect(service.cancel()).toBe(true);
    expect(await pending).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
    expect(repo.count('u1')).toBe(0);
    expect(service.cancel()).toBe(false); // nada em andamento
  });

  it('se nenhuma coleta funcionou, não registra uma análise vazia', async () => {
    const empty: ScanResult = {
      ...base,
      sections: base.sections.map((s) => (s.id === 'nvidia' ? s : { ...s, status: 'failed' as const })),
    };
    const { service } = makeService(async () => empty);
    expect(await service.start('u1')).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(repo.count('u1')).toBe(0);
  });

  it('um erro inesperado vira mensagem genérica e libera para uma nova tentativa', async () => {
    let calls = 0;
    const { service } = makeService(async () => {
      if (++calls === 1) throw new Error('detalhe interno que não pode vazar: C:\\segredo');
      return scanAt(1);
    });
    const failed = await service.start('u1');
    expect(failed).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(failed)).not.toContain('segredo');
    expect((await service.start('u1')).ok).toBe(true);
  });
});
