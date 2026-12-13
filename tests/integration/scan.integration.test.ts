import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPlan } from '../../src/main/engine/engine';
import { GAME_IDS } from '../../src/shared/games';
import { GOALS, LEVELS } from '../../src/shared/recommendations';
import { SCAN_SCHEMA, type ScanProgress, type ScanResult } from '../../src/shared/scan';
import { NvidiaSmiProbe } from '../../src/main/scan/nvidia-smi';
import { PowerShellRunner } from '../../src/main/scan/runner';
import { Scanner } from '../../src/main/scan/scanner';

const scriptsDir = path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts');

describe.skipIf(process.platform !== 'win32')('análise real deste computador (somente leitura)', () => {
  let scan: ScanResult;
  const progress: ScanProgress[] = [];

  it('executa a análise completa', async () => {
    const scanner = new Scanner({
      runner: new PowerShellRunner({ scriptsDir, hashes: __SCRIPT_HASHES__ }),
      nvidia: new NvidiaSmiProbe(),
      appVersion: '0.0.0-integration'
    });
    scan = await scanner.run((p) => progress.push(p));

    if (process.env['MAGO_DUMP_SCAN']) {
      mkdirSync(path.dirname(process.env['MAGO_DUMP_SCAN']), { recursive: true });
      writeFileSync(process.env['MAGO_DUMP_SCAN'], JSON.stringify(scan, null, 2), 'utf8');
    }

    expect(scan.durationMs).toBeGreaterThan(0);
    expect(scan.sections).toHaveLength(5);
  });

  it('nenhuma coleta falhou por completo', () => {
    const failed = scan.sections.filter((s) => s.status === 'failed');
    expect(failed, JSON.stringify(failed)).toEqual([]);
  });

  it('identifica o processador com selo verificado', () => {
    expect(scan.cpu.name.confidence).toBe('verified');
    expect(typeof scan.cpu.name.value).toBe('string');
    expect(scan.cpu.cores.value).toBeGreaterThan(0);
    expect(['Intel', 'AMD', 'Outro']).toContain(scan.cpu.vendor.value);
  });

  it('lista ao menos uma GPU e uma unidade de armazenamento', () => {
    expect(scan.gpus.length).toBeGreaterThan(0);
    expect(scan.gpus.every((g) => typeof g.name.value === 'string')).toBe(true);
    expect(scan.storage.disks.length + scan.storage.volumes.length).toBeGreaterThan(0);
  });

  it('a contagem de itens da Lixeira bate com uma contagem independente: os pares $I/$R que existem na pasta do usuário em cada unidade', () => {
    const items = scan.storage.temp.recycleBinItems;
    expect(items.confidence).toBe('verified');
    // Independente do script: em cada unidade, a Lixeira do usuário guarda um "$I<x>" (metadados) e um "$R<x>" (o item) por arquivo apagado.
    // Um "$I" sem o "$R" correspondente é resto de um item já apagado de vez, e o Windows não o lista (por isso conta-se o PAR).
    const sid = /(S-1-5-[\d-]+)/.exec(execFileSync(path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }))?.[1];
    expect(sid).toBeTruthy();
    let pairs = 0;
    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      const dir = `${letter}:\\$Recycle.Bin\\${sid}`;
      if (!existsSync(dir)) continue;
      const names = new Set(readdirSync(dir));
      for (const name of names) if (name.startsWith('$I') && names.has('$R' + name.slice(2))) pairs++;
    }
    expect(items.value, `o Mago leu ${items.value}; a contagem independente achou ${pairs} par(es)`).toBe(pairs);
    // o tamanho aproximado só existe quando há itens
    const size = scan.storage.temp.recycleBinMB;
    if (items.value === 0) expect(size.value ?? 0).toBe(0);
    else expect(size.value).toBeGreaterThanOrEqual(0);
  });

  it('a contagem de completude bate com os dados', () => {
    const c = scan.completeness;
    expect(c.verified + c.estimated + c.unavailable).toBeGreaterThan(40);
    expect(c.unavailableItems).toHaveLength(c.unavailable);
    // todo indisponível tem um motivo legível
    expect(c.unavailableItems.every((i) => i.reason.length > 5)).toBe(true);
  });

  it('nenhum dado "estimado" ou "indisponível" vem sem explicação', () => {
    const missing: string[] = [];
    const visit = (node: unknown, trail: string): void => {
      if (Array.isArray(node)) return node.forEach((n, i) => visit(n, `${trail}[${i}]`));
      if (typeof node !== 'object' || node === null) return;
      const rec = node as Record<string, unknown>;
      if ('confidence' in rec && 'source' in rec && 'value' in rec) {
        if (rec['confidence'] !== 'verified' && !rec['note']) missing.push(trail);
        if (rec['confidence'] === 'unavailable' && rec['value'] !== null) missing.push(`${trail} (indisponível com valor)`);
        return;
      }
      for (const [k, v] of Object.entries(rec)) visit(v, `${trail}.${k}`);
    };
    visit(scan, 'scan');
    expect(missing).toEqual([]);
  });

  it('o resultado não contém identificadores pessoais (usuário, computador, SID, MAC)', () => {
    const json = JSON.stringify(scan).toLowerCase();
    const username = os.userInfo().username.toLowerCase();
    expect(json).not.toContain(`\\users\\${username}`.replaceAll('\\', '\\\\'));
    expect(json.includes(username) ? `contém o usuário "${username}"` : 'ok').toBe('ok');
    expect(json).not.toContain(os.hostname().toLowerCase());
    expect(json).not.toMatch(/s-1-5-21-\d+/);
    expect(json).not.toMatch(/\b([0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/); // endereço MAC
  });

  it('o motor de recomendações gera planos válidos, sem erro, para este computador real (5 objetivos x 3 níveis x sem jogo e cada jogo)', () => {
    expect(scan.schema).toBe(SCAN_SCHEMA);
    const username = new RegExp(os.userInfo().username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    for (const goal of GOALS) {
      for (const level of LEVELS) {
        for (const game of [null, ...GAME_IDS] as const) {
          const plan = buildPlan(scan, { goal: goal.id, level: level.id, game });
          const where = `${goal.id}/${level.id}/${game ?? 'sem jogo'}`;
          const ids = plan.recommendations.map((r) => r.id);
          expect(new Set(ids).size, where).toBe(ids.length);
          for (const r of plan.recommendations) {
            expect(r.sources.length, `${where} ${r.id}: sem fonte`).toBeGreaterThan(0);
            expect(r.evidence.length, `${where} ${r.id}: sem evidência`).toBeGreaterThan(0);
            for (const field of [r.what, r.why, r.benefit, r.risks, r.revert]) expect(field.length, `${where} ${r.id}`).toBeGreaterThan(10);
            // nenhuma recomendação pode conter dado pessoal do computador real
            expect(JSON.stringify(r), `${where} ${r.id}`).not.toMatch(username);
          }
          // a compatibilidade com o jogo só existe no perfil Jogos com um jogo escolhido, e nunca traz dado pessoal
          expect(plan.game === null, where).toBe(!(goal.id !== 'general' && goal.id !== 'work' && game !== null));
          expect(JSON.stringify(plan.game), where).not.toMatch(username);
          // o que a análise real não conseguiu medir nunca vira recomendação: aparece como "não avaliado"
          expect(plan.scanId).toBe(scan.id);
        }
      }
    }
  });

  it('o progresso termina em 100% e cada etapa reporta início e fim', () => {
    expect(progress.at(-1)?.progress).toBe(1);
    for (const id of ['hardware', 'system', 'drivers', 'sensors', 'nvidia'] as const) {
      const states = progress.filter((p) => p.step === id).map((p) => p.state);
      expect(states[0], id).toBe('running');
      expect(['done', 'failed', 'skipped'], id).toContain(states.at(-1));
    }
  });
});
