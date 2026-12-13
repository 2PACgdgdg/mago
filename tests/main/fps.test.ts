import { describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../../src/main/db/database';
import { joinArgs, summarizePresentMonCsv } from '../../src/main/fps/presentmon';
import { FpsService, type FpsDeps } from '../../src/main/fps/service';
import { compareFps, fpsMeasureSchema, PRESENTMON_DOWNLOAD, summarizeFrames, type FpsState } from '../../src/shared/fps';

/** Cabeçalho real do PresentMon 2.x (métricas padrão; só as colunas que importam aqui ficam no meio de outras). */
const HEADER = 'Application,ProcessID,SwapChainAddress,PresentRuntime,SyncInterval,PresentFlags,AllowsTearing,PresentMode,FrameType,CPUStartTime,MsCPUBusy,MsCPUWait,MsGPULatency,MsGPUTime,MsGPUBusy,MsGPUWait,DisplayLatency,DisplayedTime,MsAnimationError,MsBetweenPresents,MsInPresentAPI,MsBetweenDisplayChange,MsUntilDisplayed';

function row(app: string, ms: number): string {
  return `${app},1234,0x0000,DXGI,0,0,1,Hardware: Independent Flip,Application,1.5,5,1,0.2,6,6,0,12,10,0,${ms},0.1,${ms},2`;
}

function csvOf(rows: string[]): string {
  return [HEADER, ...rows].join('\r\n') + '\r\n';
}

describe('contas do placar', () => {
  it('média, 1% baixo e 0,1% baixo a partir dos tempos de quadro', () => {
    // 990 quadros de 10 ms (100 FPS) e 10 quadros de 50 ms (as travadinhas)
    const ms = [...Array<number>(990).fill(10), ...Array<number>(10).fill(50)];
    const s = summarizeFrames('Game.exe', ms)!;
    expect(s.frames).toBe(1000);
    expect(s.seconds).toBe(10.4);
    expect(s.avgFps).toBe(96.2); // 1000 quadros / 10,4 s
    expect(s.medianMs).toBe(10);
    expect(s.p99Ms).toBe(10); // o pior 1% começa exatamente nas travadinhas (10 de 1000)
    expect(s.low1Fps).toBe(100);
    expect(s.low01Fps).toBe(20); // 1000 / 50 ms
  });

  it('ignora valores inválidos e recusa medições curtas demais', () => {
    expect(summarizeFrames('Game.exe', Array<number>(29).fill(10))).toBeNull();
    const s = summarizeFrames('Game.exe', [...Array<number>(40).fill(10), 0, -5, Number.NaN, 5000])!;
    expect(s.frames).toBe(40);
    expect(s.avgFps).toBe(100);
  });

  it('comparação: até 3% é variação normal; avisa quando o programa medido não é o mesmo', () => {
    const base = summarizeFrames('Game.exe', Array<number>(100).fill(10))!;
    const igual = summarizeFrames('game.EXE', Array<number>(100).fill(9.8))!;
    expect(compareFps(base, igual)).toMatchObject({ avgPct: 2, meaningful: false, sameApp: true });
    const melhor = summarizeFrames('Outro.exe', Array<number>(100).fill(8))!;
    expect(compareFps(base, melhor)).toMatchObject({ avgPct: 25, low1Pct: 25, meaningful: true, sameApp: false });
  });

  it('o pedido de medição tem limites e valores padrão', () => {
    expect(fpsMeasureSchema.parse({ label: ' Antes ' })).toEqual({ label: 'Antes', seconds: 60, delay: 10 });
    expect(fpsMeasureSchema.safeParse({ label: 'x', seconds: 5 }).success).toBe(false);
    expect(fpsMeasureSchema.safeParse({ label: 'x', delay: 61 }).success).toBe(false);
    expect(fpsMeasureSchema.safeParse({ label: 'x'.repeat(61) }).success).toBe(false);
  });
});

describe('CSV do PresentMon', () => {
  it('fica com o programa que mais gerou quadros e ignora a área de trabalho e o próprio Mago', () => {
    const rows = [
      ...Array.from({ length: 50 }, () => row('Game.exe', 8)),
      ...Array.from({ length: 300 }, () => row('dwm.exe', 16.7)),
      ...Array.from({ length: 200 }, () => row('Mago.exe', 16.7)),
      ...Array.from({ length: 40 }, () => row('chrome.exe', 16.7))
    ];
    const s = summarizePresentMonCsv(csvOf(rows))!;
    expect(s.app).toBe('Game.exe');
    expect(s.frames).toBe(50);
    expect(s.avgFps).toBe(125);
  });

  it('sem a coluna, sem linhas ou sem jogo: nada', () => {
    expect(summarizePresentMonCsv('Application,ProcessID\r\nGame.exe,1\r\n')).toBeNull();
    expect(summarizePresentMonCsv(HEADER)).toBeNull();
    expect(summarizePresentMonCsv(csvOf(Array.from({ length: 100 }, () => row('dwm.exe', 16.7))))).toBeNull();
  });

  it('aceita campos entre aspas', () => {
    const quoted = [HEADER, ...Array.from({ length: 40 }, () => row('"Game.exe"', 10))].join('\n');
    expect(summarizePresentMonCsv(quoted)?.app).toBe('Game.exe');
  });
});

describe('argumentos do Start-Process', () => {
  it('põe aspas só no que tem espaço (pasta de usuário com espaço)', () => {
    expect(joinArgs(['--output_file', 'C:\\Users\\Ana Maria\\AppData\\x.csv', '--timed', '60'])).toBe('--output_file "C:\\Users\\Ana Maria\\AppData\\x.csv" --timed 60');
    expect(joinArgs(['--a', 'sem"aspas'])).toBe('--a "semaspas"');
  });
});

function setup(over: Partial<FpsDeps> = {}) {
  const db = openDatabase(':memory:');
  db.prepare(`INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES ('u1','a@b.com','A','x','y',1), ('u2','c@d.com','B','x','y',1)`).run();
  let hash: string | null = null;
  const files = new Map<string, string>();
  const events: FpsState[] = [];
  const deps: FpsDeps = {
    downloadOne: vi.fn(async () => {
      hash = PRESENTMON_DOWNLOAD.sha256;
      return { path: 'x', sha256: hash, bytes: PRESENTMON_DOWNLOAD.sizeBytes };
    }),
    sha256Of: vi.fn(async () => hash),
    runElevated: vi.fn(async (_exe: string, args: readonly string[]) => {
      files.set(args[1]!, csvOf(Array.from({ length: 600 }, () => row('Game.exe', 10))));
      return '';
    }),
    readText: vi.fn(async (file: string) => files.get(file) ?? null),
    removeFile: vi.fn(async (file: string) => void files.delete(file)),
    dir: 'C:\\dados\\fps',
    now: () => 1_000,
    emit: (_u, state) => void events.push(state),
    ...over
  };
  return { svc: new FpsService(db, deps), deps, files, events };
}

describe('serviço do placar', () => {
  it('baixa o PresentMon conferido, mede com administrador, guarda o resumo e apaga o CSV', async () => {
    const { svc, deps, files, events } = setup();
    const r = await svc.measure('u1', { label: 'Antes de formatar', seconds: 30, delay: 5 });
    expect(r).toMatchObject({ ok: true, data: { label: 'Antes de formatar', app: 'Game.exe', avgFps: 100, frames: 600 } });
    expect(deps.downloadOne).toHaveBeenCalledTimes(1);
    const [exe, args, timeout] = vi.mocked(deps.runElevated).mock.calls[0]!;
    expect(exe).toBe(`C:\\dados\\fps\\${PRESENTMON_DOWNLOAD.fileName}`);
    expect(args).toEqual(expect.arrayContaining(['--delay', '5', '--timed', '30', '--terminate_after_timed', '--no_console_stats', '--stop_existing_session', '--no_track_input']));
    expect(args[1]).toMatch(/^C:\\dados\\fps\\medicao-[0-9a-f-]+\.csv$/);
    expect(timeout).toBe((5 + 30 + 120) * 1000);
    expect(files.size).toBe(0);
    expect(events.map((e) => e.phase)).toEqual(['downloading', 'waiting', 'processing', 'idle']);
    const st = await svc.state('u1');
    expect(st.results).toHaveLength(1);
    expect(st.presentMonReady).toBe(true);
    expect((await svc.state('u2')).results).toHaveLength(0); // cada conta vê só as próprias medições
  });

  it('PresentMon que não confere com o oficial não roda', async () => {
    const { svc, deps } = setup({ sha256Of: vi.fn(async () => 'outro-hash') });
    const r = await svc.measure('u1', { label: 'x', seconds: 30, delay: 0 });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.message).toMatch(/não confere/);
    expect(deps.runElevated).not.toHaveBeenCalled();
    expect((await svc.state('u1')).phase).toBe('idle');
  });

  it('permissão de administrador recusada: explica e não guarda nada', async () => {
    const { svc } = setup({ runElevated: vi.fn(async () => 'The operation was canceled by the user.') });
    const r = await svc.measure('u1', { label: 'x', seconds: 30, delay: 0 });
    expect(!r.ok && r.error.message).toMatch(/recusou a permissão/);
    const st = await svc.state('u1');
    expect(st.results).toHaveLength(0);
    expect(st.error).toMatch(/recusou/);
  });

  it('sem jogo na tela durante a medição: pede para voltar ao jogo', async () => {
    const { svc } = setup({
      runElevated: vi.fn(async () => ''),
      readText: vi.fn(async () => csvOf(Array.from({ length: 100 }, () => row('dwm.exe', 16.7))))
    });
    const r = await svc.measure('u1', { label: 'x', seconds: 30, delay: 0 });
    expect(!r.ok && r.error.message).toMatch(/Nenhum jogo/);
  });

  it('uma medição por vez', async () => {
    let release: () => void = () => undefined;
    const { svc } = setup({ runElevated: vi.fn(() => new Promise<string>((resolve) => (release = () => resolve('')))) });
    const first = svc.measure('u1', { label: 'a', seconds: 30, delay: 0 });
    await vi.waitFor(() => expect(['waiting', 'measuring']).toContain(svc['phase']));
    expect(await svc.measure('u1', { label: 'b', seconds: 30, delay: 0 })).toMatchObject({ ok: false, error: { code: 'BUSY' } });
    release();
    await first;
  });

  it('arquivo do placar: exporta, importa sem duplicar e recusa o que não é placar', async () => {
    const { svc } = setup();
    await svc.measure('u1', { label: 'Antes', seconds: 30, delay: 0 });
    const file = svc.exportFile('u1');
    expect(file.results).toHaveLength(1);
    expect(JSON.stringify(file)).not.toMatch(/a@b\.com|u1/);
    expect(await svc.importFile('u2', file)).toMatchObject({ ok: true, data: { added: 1 } });
    expect(await svc.importFile('u2', file)).toMatchObject({ ok: true, data: { added: 0 } });
    expect((await svc.importFile('u2', { mago: 'outro' })).ok).toBe(false);
    expect((await svc.importFile('u2', null)).ok).toBe(false);
    const id = file.results[0]!.id;
    expect((await svc.remove('u2', id)).results).toHaveLength(0);
    expect((await svc.state('u1')).results).toHaveLength(1);
  });
});
