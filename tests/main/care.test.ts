import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { careContent } from '../../src/main/care/content';
import { SOURCES, isKnownSourceUrl } from '../../src/main/engine/sources';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';

const content = careContent();
const items = content.categories.flatMap((c) => c.items.map((item) => ({ category: c.id, ...item })));
const tripwires = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', '..', 'src', 'main', 'engine', 'source-tripwires.json'), 'utf8')) as Record<string, string[]>;
const allText = JSON.stringify(content);

describe('aba Cuidados com o PC: estrutura pedida', () => {
  it('tem as três categorias, nesta ordem', () => {
    expect(content.categories.map((c) => c.id)).toEqual(['practices', 'caution', 'low-impact']);
    expect(content.categories.map((c) => c.title)).toEqual(['Boas práticas depois dos ajustes', 'Programas para evitar ou usar com cautela', 'Programas que costumam não fazer diferença']);
  });

  it('as boas práticas cobrem os oito pontos pedidos', () => {
    const practices = content.categories[0]!.items.map((i) => i.id);
    expect(practices).toEqual(['updates', 'temperatures', 'airflow', 'bios', 'restore', 'stability', 'overlap', 'startup']);
  });

  it('a categoria de cautela cobre os seis tipos pedidos e a de pouca diferença, os quatro', () => {
    expect(content.categories[1]!.items.map((i) => i.id)).toEqual(['registry-cleaners', 'fps-promises', 'debloat', 'driver-updaters', 'oc-tools', 'unknown-admin']);
    expect(content.categories[2]!.items.map((i) => i.id)).toEqual(['fps-no-justification', 'temp-cleaners', 'ram-cleaners', 'duplicates']);
  });

  it('todo item explica por que importa e tem um título; os ids não se repetem', () => {
    for (const i of items) {
      expect(i.title.length, i.id).toBeGreaterThan(8);
      expect(i.why.length, i.id).toBeGreaterThan(60);
    }
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });

  it('o aviso final diz que o benefício depende do computador e do problema e que o Mago não promete ganho', () => {
    expect(content.footer).toMatch(/depende da configuração do computador e do problema/);
    expect(content.footer).toMatch(/não promete ganho de desempenho/);
  });
});

describe('aba Cuidados com o PC: fundamento (nada sem fonte, nada inventado)', () => {
  it('toda fonte citada existe no catálogo oficial, com endereço do catálogo e data de conferência', () => {
    for (const i of items) {
      for (const s of i.sources) {
        expect(SOURCES[s.id as keyof typeof SOURCES], s.id).toBeDefined();
        expect(isKnownSourceUrl(s.url), s.url).toBe(true);
        expect(s.verifiedAt, s.id).toMatch(/^2026-\d\d-\d\d$/);
      }
    }
  });

  it('todo item tem pelo menos uma fonte oficial OU diz, como observação do Mago, que não tem', () => {
    for (const i of items) {
      expect(i.sources.length > 0 || (i.mago !== null && i.mago.length > 20), i.id).toBe(true);
    }
  });

  it('as fontes novas têm frases-testemunho que o verificador procura nas páginas', () => {
    for (const id of ['msRegistryAdvanced', 'msMemoryPageLists', 'msReliabilityMonitor', 'intelTemperature', 'nvidiaGpuSpecs', 'msUac', 'msStorageSense']) {
      expect(tripwires[id]?.length, id).toBeGreaterThan(0);
    }
    expect(tripwires['msRegistryAdvanced']).toContain('Microsoft cannot guarantee that these problems can be solved');
    expect(tripwires['msMemoryPageLists']).toContain('value in Windows is normal');
  });

  it('só atribui à Microsoft, à Intel, à AMD e à NVIDIA o que as páginas verificadas dizem (frases-chave presentes)', () => {
    const text = (id: string) => items.find((i) => i.id === id)!;
    expect(text('registry-cleaners').why).toMatch(/Microsoft avisa/);
    expect(text('registry-cleaners').why).toMatch(/reinstalar o sistema operacional/);
    expect(text('registry-cleaners').why).toMatch(/não garante/);
    expect(text('ram-cleaners').why).toMatch(/arquivado de 2010/);
    expect(text('temperatures').why).toMatch(/Intel explica/);
    expect(text('bios').why).toMatch(/Intel diz que alterar a frequência ou a tensão pode anular as garantias/);
    expect(text('bios').why).toMatch(/A AMD diz que a garantia dela não cobre danos causados por overclocking/);
    expect(text('unknown-admin').why).toMatch(/fundo amarelo/);
  });

  it('o que é dedução ou critério do Mago aparece marcado como tal, nunca como fonte oficial', () => {
    expect(items.find((i) => i.id === 'registry-cleaners')!.mago).toMatch(/Dedução do Mago/);
    expect(items.find((i) => i.id === 'ram-cleaners')!.mago).toMatch(/Dedução do Mago/);
    expect(items.find((i) => i.id === 'airflow')!.sources).toHaveLength(0);
    expect(items.find((i) => i.id === 'overlap')!.sources).toHaveLength(0);
  });

  it('a página da Microsoft sobre o registro não é citada como se tratasse de limpadores', () => {
    const registry = items.find((i) => i.id === 'registry-cleaners')!;
    expect(registry.mago).toMatch(/sem citar limpadores/);
    expect(registry.mago).toMatch(/não promete nenhum/);
  });

  it('não cita nenhum programa de terceiros pelo nome (não dá para conferir cada um) e não classifica ninguém como prejudicial', () => {
    expect(allText).not.toMatch(/ccleaner|iobit|razer cortex|msi afterburner|hwinfo|driver booster|driverpack|wise care|advanced systemcare|winaero|rivatuner|process lasso|bleachbit|glary|auslogics|norton|avast|kaspersky/i);
    expect(allText).not.toMatch(/\b(malware|vírus|spyware)\b/i);
    expect(allText).not.toMatch(/é (sempre )?(prejudicial|perigoso|um golpe)/i);
  });

  it('nenhuma categoria de cautela condena: toda ferramenta tem "quando pode fazer sentido"', () => {
    for (const i of items.filter((x) => x.category !== 'practices' && x.id !== 'fps-no-justification')) {
      expect(i.actionLabel, i.id).toBe('Quando pode fazer sentido');
      expect(i.action, i.id).toMatch(/Pode (fazer sentido|ajudar|compensar)/);
    }
  });

  it('não promete ganho de desempenho nem usa linguagem de alarme', () => {
    expect(allText).not.toMatch(/(aumenta|garante|melhora)\s+(o\s+)?(fps|desempenho)/i);
    expect(allText).not.toMatch(/\b(urgente|catastr|destr[óo]i|nunca use|jamais)\b/i);
  });

  it('o texto segue a redação do projeto: sem travessão e sem negrito decorativo', () => {
    expect(allText).not.toMatch(/[—–]/);
    expect(allText).not.toMatch(/\*\*/);
  });

  it('os atalhos apontam para páginas que existem no app', () => {
    const known = ['/app/atualizacoes', '/app/monitoramento', '/app/tutoriais', '/app/execucao', '/app/recomendacoes', '/app/overclock', '/app/tutoriais/windows.startup-apps', '/app/tutoriais/windows.free-space'];
    for (const i of items) if (i.link) expect(known, `${i.id}: ${i.link.to}`).toContain(i.link.to);
  });

  it('o que diz do Mago confere com o que o Mago faz (ponto de restauração e overclock)', () => {
    expect(items.find((i) => i.id === 'oc-tools')!.action).toMatch(/O Mago nunca aplica overclock nem undervolt/);
    expect(Object.keys(ACTION_CATALOG).some((id) => /overclock|undervolt/i.test(id))).toBe(false);
    expect(items.find((i) => i.id === 'restore')!.why).toMatch(/no máximo um ponto por dia/);
  });
});
