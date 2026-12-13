import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SOURCES } from '../../src/main/engine/sources';
import { TUTORIALS, getTutorial } from '../../src/main/tutorials/catalog';
import { boardVendorOf, listTutorials, resolveTutorial, VENDORS_WITH_STEPS } from '../../src/main/tutorials/resolve';
import { TutorialService } from '../../src/main/tutorials/service';
import type { StepDef, TutorialDef } from '../../src/main/tutorials/types';
import { fail, ok } from '../../src/shared/result';
import { tutorialIdSchema, TUTORIAL_AREA_ORDER, type ResolvedTutorial } from '../../src/shared/tutorials';
import { gpus, hw, intelRaptorDesktop, planFor } from './helpers/engine-fixtures';
import type { Raw } from './helpers/scan-fixtures';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const sourceIds = new Set(Object.keys(SOURCES));

const stepsOf = (t: TutorialDef): Array<{ where: string; step: StepDef }> =>
  t.variants.flatMap((v) => [
    ...v.steps.map((s) => ({ where: `${t.id}/${v.id}/passo`, step: s })),
    ...(v.verify ?? []).map((s) => ({ where: `${t.id}/${v.id}/conferir`, step: s })),
    ...(v.undo ?? []).map((s) => ({ where: `${t.id}/${v.id}/desfazer`, step: s }))
  ]);

const textsOf = (t: TutorialDef): Array<{ where: string; text: string }> => [
  { where: `${t.id}/título`, text: t.title },
  { where: `${t.id}/resumo`, text: t.summary },
  ...stepsOf(t).map((s) => ({ where: s.where, text: s.step.text })),
  ...t.variants.flatMap((v) => (v.notes ?? []).map((n) => ({ where: `${t.id}/${v.id}/nota`, text: n.text })))
];

/** Ids de tutorial citados pelas regras (lidos do código-fonte das regras, sem executá-las). */
function tutorialIdsUsedByRules(): string[] {
  const dir = path.join(ROOT, 'src', 'main', 'engine', 'rules');
  const ids: string[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const code = readFileSync(path.join(dir, file), 'utf8');
    for (const m of code.matchAll(/tutorialId:\s*'([^']+)'/g)) ids.push(m[1]!);
  }
  return ids;
}

describe('catálogo de tutoriais: integridade', () => {
  it('ids únicos e válidos para o canal de IPC', () => {
    const ids = TUTORIALS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(tutorialIdSchema.safeParse({ id }).success, id).toBe(true);
    for (const t of TUTORIALS) expect(TUTORIAL_AREA_ORDER, t.id).toContain(t.area);
  });

  it('todo tutorial citado por uma regra existe, e todo tutorial é citado por alguma regra', () => {
    const used = new Set(tutorialIdsUsedByRules());
    expect(used.size).toBeGreaterThan(10);
    for (const id of used) expect(getTutorial(id), `a regra aponta para "${id}", que não existe`).not.toBeNull();
    for (const t of TUTORIALS) expect(used.has(t.id), `o tutorial "${t.id}" não é usado por nenhuma regra`).toBe(true);
  });

  it('toda variante tem id único dentro do tutorial e ao menos um passo', () => {
    for (const t of TUTORIALS) {
      const ids = t.variants.map((v) => v.id);
      expect(new Set(ids).size, `${t.id}: variantes repetidas`).toBe(ids.length);
      expect(t.variants.length, t.id).toBeGreaterThan(0);
      for (const v of t.variants) {
        expect(v.steps.length, `${t.id}/${v.id}`).toBeGreaterThan(0);
        expect(v.label.trim().length, `${t.id}/${v.id}`).toBeGreaterThan(5);
      }
    }
  });

  it('todo passo cita uma fonte oficial do catálogo; nota sem fonte só como "observação do Mago"', () => {
    for (const t of TUTORIALS) {
      for (const { where, step } of stepsOf(t)) {
        expect(step.source, `${where}: sem fonte`).toBeTruthy();
        expect(sourceIds.has(step.source), `${where}: fonte desconhecida ${step.source}`).toBe(true);
        expect(step.text.trim().length, where).toBeGreaterThan(10);
      }
      for (const v of t.variants) {
        for (const n of v.notes ?? []) {
          if (n.source !== null) expect(sourceIds.has(n.source), `${t.id}/${v.id}: nota com fonte desconhecida ${n.source}`).toBe(true);
          expect(['warning', 'info']).toContain(n.kind);
          expect(n.text.trim().length).toBeGreaterThan(10);
        }
      }
    }
  });

  it('nomes de menu: quando o texto descreve um caminho ("A > B"), os nomes vêm em `ui` para serem conferidos na página', () => {
    for (const t of TUTORIALS) {
      for (const { where, step } of stepsOf(t)) {
        if (step.text.includes(' > ')) expect(step.ui?.length ?? 0, `${where}: caminho de menu sem \`ui\``).toBeGreaterThan(0);
        for (const label of step.ui ?? []) {
          expect(label.trim(), where).toBe(label);
          expect(label.length, where).toBeGreaterThan(0);
        }
        expect(new Set(step.ui ?? []).size, `${where}: \`ui\` repetido`).toBe((step.ui ?? []).length);
      }
    }
  });

  it('todo nome em `ui` também aparece no texto do passo (a tela e o texto não podem divergir)', () => {
    for (const t of TUTORIALS) {
      for (const { where, step } of stepsOf(t)) {
        for (const label of step.ui ?? []) expect(step.text, `${where}: "${label}" não aparece no texto`).toContain(label);
      }
    }
  });

  it('BIOS: toda variante avisa que nomes e telas variam por modelo e versão, e manda ao manual', () => {
    const bios = TUTORIALS.filter((t) => t.area === 'bios');
    expect(bios.map((t) => t.id).sort()).toEqual(['bios.intel-microcode-update', 'bios.memory-profile', 'bios.resizable-bar']);
    for (const t of bios) {
      for (const v of t.variants) {
        const warnings = (v.notes ?? []).filter((n) => n.kind === 'warning').map((n) => n.text);
        expect(warnings.some((w) => /variam por modelo/.test(w) && /manual/.test(w)), `${t.id}/${v.id}`).toBe(true);
      }
    }
  });

  it('variantes de um fabricante de placa: a maior parte dos passos vem da página dele; o resto (Intel, AMD) nunca descreve caminho de menu nem cita outro fabricante de placa', () => {
    const publisher = { asus: 'ASUS', msi: 'MSI', gigabyte: 'Gigabyte', asrock: 'ASRock' } as const;
    const boardMakers = new Set<string>(Object.values(publisher));
    const publisherOf = (id: string) => (SOURCES as Record<string, { publisher: string }>)[id]!.publisher;
    let checked = 0;
    for (const t of TUTORIALS) {
      for (const v of t.variants) {
        if (!v.when?.board) continue;
        checked++;
        const vendors: string[] = v.when.board.map((b) => publisher[b]);
        const all = [...v.steps, ...(v.verify ?? []), ...(v.undo ?? [])];
        const fromVendor = v.steps.filter((s) => vendors.includes(publisherOf(s.source)));
        expect(fromVendor.length, `${t.id}/${v.id}: poucos passos da página do fabricante`).toBeGreaterThanOrEqual(Math.ceil(v.steps.length / 2));
        for (const s of all) {
          const p = publisherOf(s.source);
          if (vendors.includes(p)) continue;
          expect(boardMakers.has(p), `${t.id}/${v.id}: cita ${p}, outro fabricante de placa`).toBe(false);
          expect(s.text, `${t.id}/${v.id}: passo de ${p} descrevendo caminho de menu da placa`).not.toContain(' > ');
        }
      }
    }
    expect(checked).toBeGreaterThan(3);
  });

  it('política de fabricantes: só a ASUS tem passo a passo próprio de BIOS (as páginas de MSI, Gigabyte e ASRock bloqueiam a leitura)', () => {
    expect([...VENDORS_WITH_STEPS]).toEqual(['asus']);
  });

  it('sem promessa de ganho nem garantia de resultado', () => {
    const PROMISE = /(?<!não é )\bgarant(e|ido|imos)\b|\d+\s?%\s*(mais|de)\s*(FPS|desempenho|velocidade|fps)|\bmais\s+rápid[oa]\b|\bsem risco\b|\b100% seguro\b/i;
    for (const t of TUTORIALS) for (const { where, text } of textsOf(t)) expect(text, where).not.toMatch(PROMISE);
  });

  it('nenhum tutorial contém valores de overclock ou undervolt (isso é só do guia separado)', () => {
    const OC_VALUE = /\b\d{2,3}\s?(mV|mv)\b|\b\d\.\d{1,3}\s?V\b|curve optimizer|PBO|offset de tens/i;
    for (const t of TUTORIALS) for (const { where, text } of textsOf(t)) expect(text, where).not.toMatch(OC_VALUE);
  });

  it('o arquivo de frases-testemunho de fontes só cita fontes que existem', () => {
    const tripwires = JSON.parse(readFileSync(path.join(ROOT, 'src', 'main', 'engine', 'source-tripwires.json'), 'utf8')) as Record<string, unknown>;
    for (const id of (tripwires['_bloqueiaRobo'] as string[]) ?? []) expect(sourceIds.has(id), `_bloqueiaRobo cita a fonte inexistente "${id}"`).toBe(true);
    for (const [id, spec] of Object.entries(tripwires)) {
      if (id.startsWith('_')) continue;
      expect(sourceIds.has(id), `source-tripwires.json cita a fonte inexistente "${id}"`).toBe(true);
      // lista de frases que devem aparecer, ou { present, absent } quando o app também afirma uma ausência
      const present = Array.isArray(spec) ? spec : (spec as { present: string[] }).present;
      const absent = Array.isArray(spec) ? [] : ((spec as { absent?: string[] }).absent ?? []);
      for (const p of [...present, ...absent]) expect(typeof p === 'string' && p.length >= 3, `${id}: frase inválida`).toBe(true);
      expect(present.length, id).toBeGreaterThan(0);
    }
  });
});

describe('quem é o fabricante da placa', () => {
  it('reconhece os fabricantes pelo nome do Windows; nome desconhecido não é inventado', async () => {
    const cases: Array<[string, string]> = [
      ['ASUSTeK COMPUTER INC.', 'asus'],
      ['Micro-Star International Co., Ltd.', 'msi'],
      ['MSI', 'msi'],
      ['Gigabyte Technology Co., Ltd.', 'gigabyte'],
      ['ASRock', 'asrock'],
      ['Dell Inc.', 'other']
    ];
    for (const [maker, expected] of cases) {
      const { scan } = await planFor({ mutations: hw((raw: Raw) => void (raw['board']['manufacturer'] = maker)) });
      expect(boardVendorOf(scan), maker).toBe(expected);
    }
    expect(boardVendorOf(null)).toBeNull();
  });
});

describe('escolha da variante para este computador', () => {
  const variantsOf = (r: ResolvedTutorial) => r.variants.map((v) => `${v.id}${v.primary ? '*' : ''}`);
  const get = (id: string) => getTutorial(id)!;

  it('referência (ASUS TUF B650M + Ryzen 9 + RTX 5060): perfil de memória usa o passo a passo da ASUS para AMD e recolhe o geral', async () => {
    const { scan, plan } = await planFor();
    const r = resolveTutorial(get('bios.memory-profile'), scan, plan);
    expect(variantsOf(r)).toEqual(['asus-amd*', 'generic-amd']); // asus-intel e generic-intel não valem para este processador
    expect(r.computer).toMatchObject({ hasScan: true, boardVendor: 'ASUS', boardVendorHasSteps: true });
    expect(r.computer.board).toMatch(/ASUS/);
    expect(r.variants[0]!.matchedBy).toBe('placa-mãe ASUS e processador AMD');
    expect(r.variants[1]!.matchedBy).toBe('processador AMD');
    expect(r.context.length).toBeGreaterThan(0);
  });

  it('referência: Resizable BAR e atualização de microcódigo usam a ASUS; o geral fica recolhido', async () => {
    const { scan, plan } = await planFor();
    expect(variantsOf(resolveTutorial(get('bios.resizable-bar'), scan, plan))).toEqual(['asus*', 'generic']);
    expect(variantsOf(resolveTutorial(get('bios.intel-microcode-update'), scan, plan))).toEqual(['asus-ez-flash*', 'generic']);
  });

  it('o passo a passo da ASUS traz nomes de tela e fonte da ASUS em cada passo principal', async () => {
    const { scan, plan } = await planFor();
    const asus = resolveTutorial(get('bios.memory-profile'), scan, plan).variants.find((v) => v.id === 'asus-amd')!;
    expect(asus.steps.every((s) => s.source.publisher === 'ASUS' && s.source.url.startsWith('https://www.asus.com/'))).toBe(true);
    expect(asus.steps.flatMap((s) => s.ui)).toEqual(expect.arrayContaining(['Ai Tweaker', 'Ai Overclock Tuner']));
    expect(asus.notes.some((n) => n.source === null)).toBe(true); // observações do Mago aparecem sem fonte
    expect(asus.notes.filter((n) => n.source === null).every((n) => n.text.length > 10)).toBe(true);
  });

  it('placa MSI com Ryzen: não existe passo a passo próprio, então o geral é o principal e a tela avisa o motivo', async () => {
    const { scan, plan } = await planFor({ mutations: hw((raw: Raw) => amdAm4Msi(raw)) });
    const r = resolveTutorial(get('bios.memory-profile'), scan, plan);
    expect(variantsOf(r)).toEqual(['generic-amd*']);
    expect(r.computer).toMatchObject({ boardVendor: 'MSI', boardVendorHasSteps: false });
    const text = JSON.stringify(r.variants);
    expect(text).not.toMatch(/Ai Tweaker|EZ Mode|F7/); // nada da ASUS vaza para outra marca
    expect(r.variants[0]!.notes.some((n) => n.source === null && /ASUS/.test(n.text) && /manual/.test(n.text))).toBe(true);
  });

  it('placa de fabricante desconhecido: o nome vem como o Windows informou e o geral é o principal', async () => {
    const { scan, plan } = await planFor({ mutations: hw((raw: Raw) => void (raw['board']['manufacturer'] = 'Dell Inc.')) });
    const r = resolveTutorial(get('bios.resizable-bar'), scan, plan);
    expect(variantsOf(r)).toEqual(['generic*']);
    expect(r.computer).toMatchObject({ boardVendor: 'Dell Inc.', boardVendorHasSteps: false });
  });

  it('placa ASUS com Intel: perfil de memória e microcódigo usam as variantes Intel', async () => {
    const { scan, plan } = await planFor({ mutations: hw(intelRaptorDesktop([0, 0, 0, 0, 0x25, 1, 0, 0])) });
    expect(variantsOf(resolveTutorial(get('bios.memory-profile'), scan, plan))).toEqual(['asus-intel*', 'generic-intel']);
    expect(variantsOf(resolveTutorial(get('bios.intel-microcode-update'), scan, plan))).toEqual(['asus-ez-flash*', 'generic']);
  });

  it('driver de vídeo: com NVIDIA e AMD no mesmo computador, as duas variantes são principais (nada some)', async () => {
    const { scan, plan } = await planFor({
      mutations: hw(gpus({ name: 'NVIDIA GeForce RTX 3070', vendorId: '10DE' }, { name: 'AMD Radeon RX 6800 XT', vendorId: '1002' }))
    });
    const r = resolveTutorial(get('gpu.update-driver'), scan, plan);
    const primary = r.variants.filter((v) => v.primary).map((v) => v.id);
    expect(primary).toEqual(expect.arrayContaining(['nvidia', 'amd']));
    expect(r.variants.map((v) => v.id)).not.toContain('intel');
  });

  it('driver de vídeo: o computador de referência tem a Radeon integrada do Ryzen e a RTX 5060, então NVIDIA e AMD são principais e a Intel não aparece', async () => {
    const { scan, plan } = await planFor();
    const r = resolveTutorial(get('gpu.update-driver'), scan, plan);
    expect(variantsOf(r)).toEqual(['nvidia*', 'amd*', 'unknown']);
    expect(r.context.some((c) => /driver/i.test(c.label))).toBe(true);
  });

  it('driver de vídeo: só NVIDIA (sem placa integrada) mostra a NVIDIA em destaque e nada da AMD', async () => {
    const { scan, plan } = await planFor({ mutations: hw(gpus({ name: 'NVIDIA GeForce RTX 3070', vendorId: '10DE' })) });
    expect(variantsOf(resolveTutorial(get('gpu.update-driver'), scan, plan))).toEqual(['nvidia*', 'unknown']);
  });

  it('sem análise: todas as variantes aparecem como principais, sem "escolhido para" e sem dados do computador', () => {
    for (const def of TUTORIALS) {
      const r = resolveTutorial(def, null, null);
      expect(r.variants.map((v) => v.id), def.id).toEqual(def.variants.map((v) => v.id));
      expect(r.variants.every((v) => v.primary && v.matchedBy === null), def.id).toBe(true);
      expect(r.context, def.id).toEqual([]);
      expect(r.computer, def.id).toEqual({ hasScan: false, board: null, boardVendor: null, boardVendorHasSteps: false });
      expect(r.relatedRecommendations, def.id).toEqual([]);
    }
  });

  it('modo "alternatives": todos os métodos aparecem como principais, mesmo com análise', async () => {
    const { scan, plan } = await planFor();
    for (const id of ['windows.startup-apps', 'windows.upgrade-or-esu', 'amd.anti-lag']) {
      const def = get(id);
      expect(def.mode, id).toBe('alternatives');
      const r = resolveTutorial(def, scan, plan);
      expect(r.variants.length, id).toBe(def.variants.length);
      expect(r.variants.every((v) => v.primary), id).toBe(true);
    }
  });

  it('nunca devolve tela vazia: em todo computador de teste, todo tutorial tem ao menos uma variante principal com passos e fonte', async () => {
    const variants = [
      {},
      { mutations: hw((raw: Raw) => amdAm4Msi(raw)) },
      { mutations: hw(intelRaptorDesktop(null)) },
      { mutations: hw((raw: Raw) => void (raw['board']['manufacturer'] = 'Dell Inc.')) },
      { mutations: hw(gpus({ name: 'AMD Radeon RX 6800 XT', vendorId: '1002' })) },
      { mutations: hw(gpus({ name: 'Microsoft Basic Display Adapter', vendorId: 'FFFF' })) }
    ];
    for (const variant of variants) {
      const { scan, plan } = await planFor(variant);
      for (const def of TUTORIALS) {
        const r = resolveTutorial(def, scan, plan);
        const primary = r.variants.filter((v) => v.primary);
        expect(primary.length, `${def.id} ${JSON.stringify(variant).slice(0, 40)}`).toBeGreaterThan(0);
        for (const v of r.variants) {
          expect(v.steps.length).toBeGreaterThan(0);
          for (const s of [...v.steps, ...v.verify, ...v.undo]) {
            expect(s.source.url).toMatch(/^https:\/\//);
            expect(s.source.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          }
        }
      }
    }
  });

  it('o resultado é serializável e determinístico (sem funções, sem datas, igual em duas chamadas)', async () => {
    const { scan, plan } = await planFor();
    for (const def of TUTORIALS) {
      const a = resolveTutorial(def, scan, plan);
      expect(structuredClone(a)).toEqual(a);
      expect(resolveTutorial(def, scan, plan)).toEqual(a);
    }
  });
});

describe('ligação com as recomendações do plano', () => {
  it('a lista põe primeiro os tutoriais que as recomendações deste computador apontam, e diz por quê', async () => {
    const { scan, plan } = await planFor({}, 'general', 'basic');
    const list = listTutorials(scan, plan);
    expect(list.hasScan).toBe(true);
    expect(list.boardLabel).toMatch(/ASUS/);
    const relevant = list.tutorials.filter((t) => t.relevant).map((t) => t.id);
    expect(relevant).toEqual(expect.arrayContaining(['amd.chipset-driver', 'windows.uac', 'windows.startup-apps']));
    // relevantes vêm antes dos demais
    const firstIrrelevant = list.tutorials.findIndex((t) => !t.relevant);
    expect(list.tutorials.slice(0, firstIrrelevant).every((t) => t.relevant)).toBe(true);
    expect(list.tutorials.slice(firstIrrelevant).every((t) => !t.relevant)).toBe(true);
    const chipset = list.tutorials.find((t) => t.id === 'amd.chipset-driver')!;
    expect(chipset.relatedRecommendations.map((r) => r.id)).toEqual(['amd.chipset-driver']);
    expect(list.tutorials).toHaveLength(TUTORIALS.length);
  });

  it('cada tutorial relevante é o que a recomendação manual do plano realmente aponta', async () => {
    const { scan, plan } = await planFor({}, 'competitive', 'advanced');
    const pointed = plan.recommendations.flatMap((r) => (r.manual?.tutorialId ? [r.manual.tutorialId] : []));
    expect(pointed.length).toBeGreaterThan(0);
    const list = listTutorials(scan, plan);
    expect(list.tutorials.filter((t) => t.relevant).map((t) => t.id).sort()).toEqual([...new Set(pointed)].sort());
    for (const id of pointed) expect(getTutorial(id), id).not.toBeNull();
    for (const id of pointed) expect(resolveTutorial(getTutorial(id)!, scan, plan).relatedRecommendations.length, id).toBeGreaterThan(0);
  });

  it('sem plano ou sem análise, nenhum tutorial é "relevante", mas todos continuam na lista', async () => {
    const empty = listTutorials(null, null);
    expect(empty).toMatchObject({ hasScan: false, boardLabel: null });
    expect(empty.tutorials).toHaveLength(TUTORIALS.length);
    expect(empty.tutorials.some((t) => t.relevant)).toBe(false);
    const areas = empty.tutorials.map((t) => TUTORIAL_AREA_ORDER.indexOf(t.area));
    expect([...areas].sort((a, b) => a - b)).toEqual(areas); // agrupado na ordem das áreas
    const { scan } = await planFor();
    expect(listTutorials(scan, null).tutorials.some((t) => t.relevant)).toBe(false);
  });
});

describe('TutorialService', () => {
  it('monta lista e tutorial a partir da última análise e do plano do usuário', async () => {
    const { scan, plan } = await planFor({}, 'general', 'basic');
    const latest = vi.fn(() => scan);
    const planFn = vi.fn(() => ok(plan));
    const service = new TutorialService(latest, planFn);
    const list = service.list('u1');
    expect(list.ok && list.data.tutorials.some((t) => t.relevant)).toBe(true);
    const one = service.get('u1', 'bios.memory-profile');
    expect(one.ok && one.data.variants[0]!.id).toBe('asus-amd');
    expect(latest).toHaveBeenCalledWith('u1');
    expect(planFn).toHaveBeenCalledWith('u1');
  });

  it('id desconhecido devolve NOT_FOUND sem consultar análise nem plano', () => {
    const latest = vi.fn(() => null);
    const planFn = vi.fn(() => fail('NOT_FOUND', 'x'));
    const service = new TutorialService(latest, planFn);
    expect(service.get('u1', 'nao.existe')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(service.get('u1', '__proto__')).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(latest).not.toHaveBeenCalled();
    expect(planFn).not.toHaveBeenCalled();
  });

  it('sem análise (plano indisponível), os tutoriais continuam acessíveis, para qualquer computador', () => {
    const service = new TutorialService(() => null, () => fail('NOT_FOUND', 'Faça uma análise primeiro.'));
    const list = service.list('u1');
    expect(list.ok && list.data.hasScan).toBe(false);
    const one = service.get('u1', 'bios.resizable-bar');
    expect(one.ok && one.data.variants.every((v) => v.primary)).toBe(true);
  });

  it('falha interna não vaza caminho nem detalhe', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const service = new TutorialService(
        () => {
          throw new Error('C:\\Users\\segredo\\scan.db');
        },
        () => fail('NOT_FOUND', 'x')
      );
      for (const result of [service.list('u1'), service.get('u1', 'windows.uac')]) {
        expect(result).toMatchObject({ ok: false, error: { code: 'INTERNAL' } });
        expect(JSON.stringify(result)).not.toContain('segredo');
      }
    } finally {
      spy.mockRestore();
    }
  });
});

/** Placa MSI com Ryzen 5 5600X (AM4), como em outros testes. */
function amdAm4Msi(raw: Raw): void {
  raw['board'] = { ...raw['board'], manufacturer: 'Micro-Star International Co., Ltd.', product: 'MAG B550 TOMAHAWK' };
}
