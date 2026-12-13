import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TUTORIALS } from '../../src/main/tutorials/catalog';
import { openSettingsSchema, SETTINGS_PAGE_IDS, SETTINGS_PAGES } from '../../src/shared/settings-pages';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

describe('páginas das Configurações do Windows que o ▶ abre (lista fixa)', () => {
  it('cada página tem um endereço ms-settings: simples, um nome e onde fica, sem texto vazio', () => {
    expect(SETTINGS_PAGE_IDS.length).toBe(Object.keys(SETTINGS_PAGES).length);
    for (const [id, page] of Object.entries(SETTINGS_PAGES)) {
      expect(page.uri, id).toMatch(/^ms-settings:[a-z]+(-[a-z]+)*$/);
      expect(page.label.length, id).toBeGreaterThan(3);
      expect(page.where, id).toMatch(/^Configurações > /);
    }
    expect(new Set(Object.values(SETTINGS_PAGES).map((p) => p.uri)).size).toBe(SETTINGS_PAGE_IDS.length);
  });

  it('os endereços são exatamente os que o verificador de fontes confere na página da Microsoft (msLaunchSettings)', () => {
    const tripwires = JSON.parse(readFileSync(path.join(ROOT, 'src', 'main', 'engine', 'source-tripwires.json'), 'utf8')) as Record<string, string[]>;
    expect([...(tripwires['msLaunchSettings'] ?? [])].sort()).toEqual(Object.values(SETTINGS_PAGES).map((p) => p.uri).sort());
  });

  it('o esquema só aceita o id de uma página da lista (nunca um endereço)', () => {
    for (const page of SETTINGS_PAGE_IDS) expect(openSettingsSchema.safeParse({ page }).success, page).toBe(true);
    for (const bad of ['ms-settings:gaming-gamemode', 'privacy', '', '../x', 'game-mode ', 'GAME-MODE']) expect(openSettingsSchema.safeParse({ page: bad }).success, bad).toBe(false);
  });

  it('toda regra e todo tutorial que apontam para uma página apontam para uma que existe', () => {
    const rulesDir = path.join(ROOT, 'src', 'main', 'engine', 'rules');
    const fromRules: string[] = [];
    for (const file of readdirSync(rulesDir).filter((f) => f.endsWith('.ts'))) {
      for (const m of readFileSync(path.join(rulesDir, file), 'utf8').matchAll(/settingsPage:\s*'([^']+)'/g)) fromRules.push(m[1]!);
    }
    const fromTutorials = TUTORIALS.flatMap((t) => (t.settingsPage ? [t.settingsPage] : []));
    expect(fromRules.length).toBeGreaterThan(0);
    expect(fromTutorials.length).toBeGreaterThan(3);
    for (const id of [...fromRules, ...fromTutorials]) expect(SETTINGS_PAGE_IDS, id).toContain(id);
  });

  it('os tutoriais do Windows com página nas Configurações: Modo de Jogo, inicialização, armazenamento, segurança e atualização', () => {
    const by = Object.fromEntries(TUTORIALS.map((t) => [t.id, t.settingsPage]));
    expect(by['windows.game-mode']).toBe('game-mode');
    expect(by['windows.startup-apps']).toBe('startup-apps');
    expect(by['windows.free-space']).toBe('storage');
    expect(by['windows.defender']).toBe('windows-security');
    expect(by['windows.firewall']).toBe('windows-security');
    expect(by['windows.upgrade-or-esu']).toBe('windows-update');
    // BIOS e painéis de GPU não têm página nas Configurações: nada é inventado
    for (const t of TUTORIALS.filter((x) => x.area === 'bios' || x.area === 'gpu')) expect(t.settingsPage, t.id).toBeUndefined();
  });
});
