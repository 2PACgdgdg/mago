import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../../src/main/db/database';
import { PrefsRepo } from '../../src/main/engine/prefs-repo';
import { EngineService } from '../../src/main/engine/service';
import { isKnownSourceUrl, SOURCES } from '../../src/main/engine/sources';
import { DEFAULT_PREFERENCES } from '../../src/shared/recommendations';
import type { ScanResult } from '../../src/shared/scan';
import { NOW, runFixtureScan } from './helpers/scan-fixtures';

let scan: ScanResult;
beforeAll(async () => {
  scan = (await runFixtureScan()).scan;
});

let db: Db;
let prefs: PrefsRepo;

beforeEach(() => {
  db = openDatabase(':memory:');
  prefs = new PrefsRepo(db);
  for (const id of ['u1', 'u2']) {
    db.prepare(`INSERT INTO users (id, email, display_name, password_hash, recovery_hash, created_at) VALUES (?, ?, 'U', 'h', 'r', 1)`).run(id, `${id}@x.com`);
  }
});

describe('preferências (objetivo e nível)', () => {
  it('sem escolha salva, valem o objetivo "uso geral" e o nível Básico (o mais seguro)', () => {
    expect(prefs.get('u1')).toEqual(DEFAULT_PREFERENCES);
    expect(DEFAULT_PREFERENCES).toEqual({ goal: 'general', level: 'basic', game: null });
  });

  it('salva, atualiza e devolve; cada usuário tem as suas', () => {
    prefs.set('u1', { goal: 'competitive', level: 'advanced', game: null });
    prefs.set('u2', { goal: 'work', level: 'intermediate', game: null });
    expect(prefs.get('u1')).toEqual({ goal: 'competitive', level: 'advanced', game: null });
    prefs.set('u1', { goal: 'general', level: 'basic', game: null });
    expect(prefs.get('u1')).toEqual({ goal: 'general', level: 'basic', game: null });
    expect(prefs.get('u2')).toEqual({ goal: 'work', level: 'intermediate', game: null });
  });

  it('o jogo escolhido é guardado por usuário, sobrevive à troca de perfil e some ao escolher "nenhum"', () => {
    prefs.set('u1', { goal: 'gaming-fps', level: 'intermediate', game: 'valorant' });
    prefs.set('u2', { goal: 'gaming-fps', level: 'basic', game: 'cs2' });
    expect(prefs.get('u1').game).toBe('valorant');
    expect(prefs.get('u2').game).toBe('cs2');
    // trocar para Trabalho não apaga o jogo (a pessoa volta e ele continua lá), mas o plano o ignora
    prefs.set('u1', { goal: 'work', level: 'intermediate', game: 'valorant' });
    expect(prefs.get('u1')).toEqual({ goal: 'work', level: 'intermediate', game: 'valorant' });
    prefs.set('u1', { goal: 'work', level: 'intermediate', game: null });
    expect(prefs.get('u1').game).toBeNull();
    expect(db.prepare(`SELECT COUNT(*) AS n FROM user_settings WHERE user_id = 'u1' AND key = 'pref.game'`).get()).toEqual({ n: 0 });
  });

  it('objetivos de versões anteriores são migrados ao ler: produtividade vira Trabalho e equilíbrio vira Uso geral', () => {
    db.prepare(`INSERT INTO user_settings (user_id, key, value) VALUES ('u1', 'pref.goal', 'productivity'), ('u2', 'pref.goal', 'balanced')`).run();
    expect(prefs.get('u1').goal).toBe('work');
    expect(prefs.get('u2').goal).toBe('general');
  });

  it('jogo desconhecido ou adulterado no banco é ignorado (nunca vira um jogo inexistente)', () => {
    prefs.set('u1', { goal: 'gaming-fps', level: 'basic', game: 'valorant' });
    for (const bad of ['../x', 'valorant; DROP', '', 'WARZONE', 'minecraft']) {
      db.prepare(`UPDATE user_settings SET value = ? WHERE user_id = 'u1' AND key = 'pref.game'`).run(bad);
      expect(prefs.get('u1'), bad).toEqual({ goal: 'gaming-fps', level: 'basic', game: null });
    }
  });

  it('valor adulterado no banco volta ao padrão em vez de quebrar', () => {
    db.prepare(`INSERT INTO user_settings (user_id, key, value) VALUES ('u1', 'pref.level', 'root')`).run();
    expect(prefs.get('u1')).toEqual(DEFAULT_PREFERENCES);
  });

  it('apagar a conta apaga as preferências', () => {
    prefs.set('u1', { goal: 'competitive', level: 'advanced', game: null });
    db.prepare(`DELETE FROM users WHERE id = 'u1'`).run();
    expect(db.prepare(`SELECT COUNT(*) AS n FROM user_settings WHERE user_id = 'u1'`).get()).toEqual({ n: 0 });
  });
});

describe('serviço do motor', () => {
  const service = (latest: ScanResult | null) => new EngineService(() => latest, prefs, () => NOW);

  it('monta o plano com as preferências do usuário', () => {
    prefs.set('u1', { goal: 'competitive', level: 'advanced', game: null });
    const result = service(scan).plan('u1');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({ goal: 'competitive', level: 'advanced', scanId: scan.id, generatedAt: NOW });
    expect(result.data.recommendations.some((r) => r.ruleId === 'gpu.reflex')).toBe(true);
  });

  it('sem análise: erro próprio, para a interface oferecer "analisar agora"', () => {
    expect(service(null).plan('u1')).toMatchObject({ ok: false, error: { code: 'NO_SCAN' } });
  });

  it('análise de versão anterior: erro próprio, pedindo uma nova análise', () => {
    const old = { ...scan } as Record<string, unknown>;
    delete old['schema'];
    expect(service(old as unknown as ScanResult).plan('u1')).toMatchObject({ ok: false, error: { code: 'STALE_SCAN' } });
  });

  it('erro inesperado não vaza detalhes', () => {
    const broken = new EngineService(() => ({ ...scan, os: undefined }) as unknown as ScanResult, prefs, () => NOW);
    const result = broken.plan('u1');
    expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
    expect(JSON.stringify(result)).not.toMatch(/undefined|TypeError|at /);
  });
});

describe('catálogo de fontes', () => {
  it('só reconhece endereços exatamente iguais aos do catálogo', () => {
    for (const source of Object.values(SOURCES)) expect(isKnownSourceUrl(source.url)).toBe(true);
    expect(isKnownSourceUrl('https://www.nvidia.com/')).toBe(false);
    expect(isKnownSourceUrl(`${SOURCES.msUac.url}#x`)).toBe(false);
  });

  it('toda fonte é HTTPS, tem data de verificação e identificador único', () => {
    const all = Object.values(SOURCES);
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
    for (const s of all) {
      expect(s.url).toMatch(/^https:\/\/[a-z0-9.-]+\//);
      expect(s.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(s.title.length).toBeGreaterThan(8);
      expect(['Microsoft', 'NVIDIA', 'AMD', 'Intel', 'ASUS', 'Riot Games', 'Epic Games', 'Activision', 'Valve (Steam)', 'Cfx.re (FiveM)']).toContain(s.publisher);
    }
  });

  it('só fontes oficiais dos fabricantes e dos desenvolvedores dos jogos: nenhum blog, fórum ou site de terceiros', () => {
    // Microsoft, fabricantes de hardware, desenvolvedoras dos jogos (Riot, Epic, Activision, Cfx.re) e a loja Steam, onde a
    // própria desenvolvedora publica os requisitos do jogo.
    const official = /(^|\.)(microsoft\.com|nvidia\.com|amd\.com|intel\.com|asus\.com|riotgames\.com|playvalorant\.com|epicgames\.com|fortnite\.com|activision\.com|callofduty\.com|steampowered\.com|steamgames\.com|steamcommunity\.com|fivem\.net|cfx\.re)$/;
    for (const s of Object.values(SOURCES)) expect(new URL(s.url).hostname, s.id).toMatch(official);
  });
});
