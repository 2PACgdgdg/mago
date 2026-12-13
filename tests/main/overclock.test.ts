import { describe, expect, it } from 'vitest';
import { ACTION_CATALOG } from '../../src/main/actions/catalog';
import { buildPlan } from '../../src/main/engine/engine';
import { buildOverclockGuide } from '../../src/main/engine/overclock';
import { RULES } from '../../src/main/engine/rules';
import { EngineService } from '../../src/main/engine/service';
import { OC_PRINCIPLES, type OcSection, type OverclockGuide } from '../../src/shared/overclock';
import { GOALS, LEVELS, type Goal, type Level, type Preferences } from '../../src/shared/recommendations';
import type { ScanResult } from '../../src/shared/scan';
import { amdAm4, both, hw, intelRaptorDesktop, planFor } from './helpers/engine-fixtures';
import type { Raw } from './helpers/scan-fixtures';

const guideFor = async (mutations?: Parameters<typeof planFor>[0]): Promise<{ guide: OverclockGuide; scan: ScanResult }> => {
  const { scan } = await planFor(mutations ?? {});
  return { guide: buildOverclockGuide(scan, 1), scan };
};
const cpu = (g: OverclockGuide): OcSection => g.sections.find((s) => s.id === 'cpu')!;

/** Intel de 12ª geração (Alder Lake-S): o modelo e a placa mudam; o resto do fixture fica. */
const alderLake = (name: string, board: string) =>
  hw((raw: Raw) => {
    intelRaptorDesktop([0, 0, 0, 0, 0x25, 1, 0, 0])(raw);
    raw['cpu']['name'] = name;
    raw['cpu']['description'] = 'Intel64 Family 6 Model 151 Stepping 2';
    raw['board']['product'] = board;
  });

describe('guia de overclock e undervolt: avaliação por hardware', () => {
  it('computador de referência (Ryzen 9 7900X): a fonte da AMD não cita a série, então NÃO confirma — e traz os avisos de garantia', async () => {
    const { guide } = await guideFor();
    const s = cpu(guide);
    expect(s.verdict).toBe('unknown');
    expect(s.summary).toMatch(/não menciona a série/);
    expect(s.checks.find((c) => /Série do Ryzen/.test(c.description))?.result).toBe('unknown');
    expect(s.warnings.join(' ')).toMatch(/garantia da AMD não cobre danos causados por overclocking/);
    expect(s.warnings.join(' ')).toMatch(/invalida a garantia da AMD/);
    expect(s.tools.join(' ')).toMatch(/Ryzen Master/);
    expect(s.sources.map((x) => x.id)).toEqual(['amdRyzenMaster']);
    expect(s.facts.length).toBeGreaterThan(3);
  });

  it('Ryzen 3000 (citado pela AMD): compatível com a ferramenta, mas nunca "recomendado"', async () => {
    const { guide } = await guideFor({ mutations: hw(amdAm4('MAG B550 TOMAHAWK', 'AMD Ryzen 5 3600 6-Core Processor', 'AMD64 Family 23 Model 113 Stepping 0')) });
    const s = cpu(guide);
    expect(s.verdict).toBe('possible');
    expect(s.summary).toMatch(/não é uma recomendação/);
    expect(s.tools.length).toBeGreaterThan(0);
  });

  it('Ryzen de 2ª geração: a AMD diz que o PBO não é compatível', async () => {
    const { guide } = await guideFor({ mutations: hw(amdAm4('MAG B450 TOMAHAWK', 'AMD Ryzen 5 2600 Six-Core Processor', 'AMD64 Family 23 Model 8 Stepping 2')) });
    const s = cpu(guide);
    expect(s.verdict).toBe('not-applicable');
    expect(s.checks[0]).toMatchObject({ result: 'fail' });
    expect(s.tools).toEqual([]);
  });

  it('Intel Core de 13ª geração desktop: a orientação oficial é usar as configurações padrão ⇒ "não recomendado"', async () => {
    const { guide } = await guideFor({ mutations: hw(intelRaptorDesktop([0, 0, 0, 0, 0x2f, 1, 0, 0])) });
    const s = cpu(guide);
    expect(s.verdict).toBe('not-recommended');
    expect(s.summary).toMatch(/0x12F/);
    expect(s.summary).toMatch(/Intel Default Settings/);
    expect(s.sources.map((x) => x.id)).toEqual(['intelXtu', 'intelXtuWarranty', 'intelVmin']);
    expect(s.tools).toEqual([]); // nem a ferramenta é apresentada para este processador
    expect(s.warnings.join(' ')).toMatch(/anular as garantias/);
  });

  it('Intel desbloqueado (K) com chipset Z: compatível com o XTU, sem virar recomendação', async () => {
    const { guide } = await guideFor({ mutations: alderLake('12th Gen Intel(R) Core(TM) i7-12700K', 'ROG STRIX Z690-E GAMING WIFI') });
    const s = cpu(guide);
    expect(s.verdict).toBe('possible');
    expect(s.summary).toMatch(/não é uma recomendação/);
    expect(s.tools.join(' ')).toMatch(/Intel Extreme Tuning Utility/);
  });

  it('Intel desbloqueado em chipset que não é Z: não confirma (a Intel cita chipsets "como o Z")', async () => {
    const { guide } = await guideFor({ mutations: alderLake('12th Gen Intel(R) Core(TM) i7-12700K', 'PRO B660M-A WIFI') });
    expect(cpu(guide).verdict).toBe('unknown');
    expect(cpu(guide).checks.some((c) => c.result === 'unknown' && /Z/.test(c.description))).toBe(true);
  });

  it('Intel sem sufixo K/X: a ferramenta oficial não se aplica', async () => {
    const { guide } = await guideFor({ mutations: alderLake('12th Gen Intel(R) Core(TM) i5-12400', 'ROG STRIX Z690-E GAMING WIFI') });
    const s = cpu(guide);
    expect(s.verdict).toBe('not-applicable');
    expect(s.checks[0]).toMatchObject({ result: 'fail' });
    expect(s.tools).toEqual([]);
  });

  it('notebook: o Mago não orienta (regra do Mago, dita como tal, sem alegar nada de fabricante)', async () => {
    const { guide } = await guideFor({ mutations: hw((raw: Raw) => void (raw['platform'] = { chassisTypes: [10], batteryCount: 1 })) });
    const s = cpu(guide);
    expect(s.verdict).toBe('not-applicable');
    expect(s.summary).toMatch(/regra do Mago/);
    expect(s.sources).toEqual([]);
    expect(s.warnings).toEqual([]);
  });

  it('memória e placa de vídeo: sem fonte oficial catalogada, o Mago diz que não orienta', async () => {
    const { guide } = await guideFor();
    for (const id of ['memory', 'gpu'] as const) {
      const s = guide.sections.find((x) => x.id === id)!;
      expect(s.verdict).toBe('no-guidance');
      expect(s.summary).toMatch(/não orienta|não são orientados/);
      expect(s.tools).toEqual([]);
    }
  });

  it('declara o que não consegue verificar (temperatura da CPU e a BIOS)', async () => {
    const { guide, scan } = await guideFor();
    expect(scan.sensors.cpuTemperatureC.value).toBeNull();
    expect(guide.limitations.join(' ')).toMatch(/temperatura da CPU/);
    expect(guide.limitations.join(' ')).toMatch(/BIOS/);
  });
});

describe('overclock e undervolt NUNCA são automáticos (garantias estruturais)', () => {
  const variants = [
    {},
    { mutations: hw(intelRaptorDesktop([0, 0, 0, 0, 0x2f, 1, 0, 0])) },
    { mutations: alderLake('12th Gen Intel(R) Core(TM) i7-12700K', 'ROG STRIX Z690-E GAMING WIFI') },
    { mutations: hw(amdAm4('MAG B550 TOMAHAWK', 'AMD Ryzen 5 3600 6-Core Processor', 'AMD64 Family 23 Model 113 Stepping 0')) },
    { mutations: hw((raw: Raw) => void (raw['platform'] = { chassisTypes: [10], batteryCount: 1 })) }
  ];

  it('o guia não tem ação, "executable" nem tutorial: só informação', async () => {
    for (const v of variants) {
      const { guide } = await guideFor(v);
      const keys = new Set<string>();
      const walk = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (typeof node !== 'object' || node === null) return;
        for (const [k, val] of Object.entries(node)) {
          keys.add(k);
          walk(val);
        }
      };
      walk(guide);
      for (const forbidden of ['action', 'executable', 'actionId', 'tutorialId', 'command', 'commands', 'script', 'args']) {
        expect(keys.has(forbidden), 'o guia tem o campo "' + forbidden + '"').toBe(false);
      }
    }
  });

  it('o catálogo de ações não contém nada desta área (nem ação, nem script)', () => {
    const area = /overclock|undervolt|voltage|tens[aã]o|curve|pbo|xmp|expo|bios|multiplier|clock|boost|turbo|ryzen|xtu/i;
    for (const spec of Object.values(ACTION_CATALOG)) {
      expect(spec.id, spec.id).not.toMatch(area);
      expect(spec.script, spec.script).not.toMatch(area);
      for (const command of spec.commands) expect(command, command).not.toMatch(area);
    }
  });

  it('nenhuma regra de recomendação é de overclock/undervolt, e nenhuma recomendação automática sai dessa área', async () => {
    for (const rule of RULES) expect(rule.id, rule.id).not.toMatch(/^oc\.|overclock|undervolt/i);
    for (const v of variants) {
      const { scan } = await planFor(v);
      for (const goal of GOALS.map((g) => g.id) as Goal[]) {
        for (const level of LEVELS.map((l) => l.id) as Level[]) {
          const plan = buildPlan(scan, { goal, level, game: null });
          for (const r of plan.recommendations) {
            expect(r.title, r.id).not.toMatch(/overclock|undervolt|curve optimizer|\bPBO\b/i);
            if (r.category === 'automatic') expect(r.action?.id, r.id).not.toMatch(/overclock|undervolt|voltage|curve|pbo|multiplier/i);
          }
        }
      }
    }
  }, 60_000);

  it('o texto nunca sugere valores de frequência, tensão ou offset, nem promete ganho', async () => {
    const value = /\b\d+([.,]\d+)?\s?(mV|V\b|GHz|MHz|MT\/s|%|W\b)|offset\s*[-+]?\d|[-−]\s?\d{1,2}\b.*curve|\bcurve\b.*[-−]\s?\d/i;
    const promise = /(?<!não é )\bgarant(e|ido|imos)\b|\bmais\s+rápid[oa]\b|\bganho\s+de\s+\d|\d+\s?%\s*(mais|de)\s*(FPS|desempenho)/i;
    for (const v of variants) {
      const { guide } = await guideFor(v);
      for (const s of guide.sections) {
        const texts = [s.summary, ...s.warnings, ...s.tools, ...s.checks.flatMap((c) => [c.description, c.basis])];
        for (const t of texts) {
          expect(t, s.id + ': valor sugerido em "' + t.slice(0, 60) + '"').not.toMatch(value);
          expect(t, s.id + ': promessa em "' + t.slice(0, 60) + '"').not.toMatch(promise);
        }
      }
      for (const l of guide.limitations) expect(l).not.toMatch(value);
    }
  });

  it('cada seção com aviso de fabricante cita a fonte oficial dele (https, só Microsoft/NVIDIA/AMD/Intel)', async () => {
    for (const v of variants) {
      const { guide } = await guideFor(v);
      for (const s of guide.sections) {
        if (s.warnings.length > 0) expect(s.sources.length, s.id).toBeGreaterThan(0);
        for (const source of s.sources) {
          expect(source.url).toMatch(/^https:\/\//);
          expect(new URL(source.url).hostname).toMatch(/(^|\.)(microsoft|nvidia|amd|intel|asus)\.com$/);
          expect(source.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        }
      }
    }
  });

  it('só "compatível" e "não confirmado" jamais viram "recomendado": o rótulo diz que não é recomendação', async () => {
    for (const v of variants) {
      const { guide } = await guideFor(v);
      for (const s of guide.sections.filter((x) => x.verdict === 'possible')) expect(s.summary).toMatch(/não é uma recomendação/);
    }
  });

  it('os princípios exibidos dizem que é só leitura, sem valores e com aviso de garantia', () => {
    const text = OC_PRINCIPLES.join(' ');
    expect(text).toMatch(/nunca aplica overclock nem undervolt/);
    expect(text).toMatch(/não sugere valores/);
    expect(text).toMatch(/anular a garantia/);
    expect(text).toMatch(/só leitura/);
  });
});

describe('o guia só aparece no nível Avançado', () => {
  const scanFor = async () => (await planFor({})).scan;
  const service = (level: Level, scan: ScanResult | null) => {
    const prefs: Preferences = { goal: 'general', level, game: null };
    return new EngineService(
      () => scan,
      { get: () => prefs, set: (_u, p) => p },
      () => 1
    );
  };

  it('nível Básico ou Intermediário: LEVEL_REQUIRED, sem montar nada', async () => {
    const scan = await scanFor();
    for (const level of ['basic', 'intermediate'] as const) {
      expect(service(level, scan).overclockGuide('u')).toMatchObject({ ok: false, error: { code: 'LEVEL_REQUIRED' } });
    }
  });

  it('nível Avançado: devolve o guia; sem análise ou com análise antiga, pede uma nova análise', async () => {
    const scan = await scanFor();
    const ok = service('advanced', scan).overclockGuide('u');
    expect(ok.ok && ok.data.sections.map((s) => s.id)).toEqual(['cpu', 'memory', 'gpu']);
    expect(service('advanced', null).overclockGuide('u')).toMatchObject({ ok: false, error: { code: 'NO_SCAN' } });
    const old = { ...scan, schema: 1 } as ScanResult;
    expect(service('advanced', old).overclockGuide('u')).toMatchObject({ ok: false, error: { code: 'STALE_SCAN' } });
  });
});

void both;
