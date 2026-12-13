import { describe, expect, it } from 'vitest';
import { REVIOS_OPTION_NAMES } from '../../src/shared/extreme';
import {
  ADMIN_ONLY,
  buildName,
  checkSelection,
  choosePlaybook,
  planRecipe,
  recipeRequirements,
  reviosCliOptions,
  type ExtremeFacts
} from '../../src/shared/extreme-recipe';

const desktop: ExtremeFacts = {
  build: 26200,
  portable: false,
  ramGB: 32,
  nvidia: true,
  monitors: 2,
  otherBrowsers: ['Brave'],
  oneDriveSignedIn: false,
  xboxInUse: false,
  teamsInUse: false,
  otherAntivirus: [],
  rebootPending: false
};

const pick = (plan: ReturnType<typeof planRecipe>, id: string) => plan.items.find((i) => i.id === id)!;

describe('qual ReviOS cada Windows aceita', () => {
  it('26.04 até o 25H2 (o mesmo arquivo do PC do dono); 26.10 só no 26H1/26H2; nenhum fora da lista', () => {
    expect(choosePlaybook(19045)).toBe('26.04');
    expect(choosePlaybook(26200)).toBe('26.04');
    expect(choosePlaybook(26300)).toBe('26.10');
    expect(choosePlaybook(28000)).toBe('26.10');
    expect(choosePlaybook(22621)).toBeNull(); // 22H2: nenhum dos dois aceita
    expect(choosePlaybook(null)).toBeNull();
    expect(buildName(26300)).toBe('Windows 11 26H2');
  });
});

describe('receita adaptada (outros PCs)', () => {
  it('mantém o antivírus, a segurança do processador, o UAC e o clock da GPU, travados para quem não é administrador', () => {
    const plan = planRecipe(desktop, 'adapted', false);
    for (const id of ADMIN_ONLY) {
      expect(pick(plan, id).selected, id).toBe(false);
      expect(pick(plan, id).locked, id).toBe(true);
    }
  });

  it('desktop: tira a hibernação; notebook: mantém (o ReviOS avisa que esquenta na suspensão)', () => {
    expect(pick(planRecipe(desktop, 'adapted', false), 'disable-hibernate').selected).toBe(true);
    expect(pick(planRecipe({ ...desktop, portable: true }, 'adapted', false), 'disable-hibernate').selected).toBe(false);
  });

  it('não tira o Edge de um PC sem outro navegador, nem o OneDrive conectado, o Xbox em uso ou o Teams de trabalho', () => {
    const plan = planRecipe({ ...desktop, otherBrowsers: [], oneDriveSignedIn: true, xboxInUse: true, teamsInUse: true }, 'adapted', false);
    expect(pick(plan, 'remove-edge')).toMatchObject({ selected: false, locked: true });
    expect(pick(plan, 'remove-onedrive').selected).toBe(false);
    expect(pick(plan, 'remove-appx-xbox').selected).toBe(false);
    expect(pick(plan, 'remove-teams').selected).toBe(false);
    const free = planRecipe(desktop, 'adapted', false);
    expect(pick(free, 'remove-edge').selected).toBe(true);
    expect(pick(free, 'remove-onedrive').selected).toBe(true);
  });

  it('não muda gosto pessoal (tema, menu, menu Iniciar) nem a manutenção automática; tira a transparência', () => {
    const plan = planRecipe(desktop, 'adapted', false);
    for (const id of ['configure-darkmode', 'configure-lcm', 'remove-pinned-items-startmenu', 'disable-automatic-maintenance']) expect(pick(plan, id).selected, id).toBe(false);
    expect(pick(plan, 'configure-te').selected).toBe(true);
  });

  it('MPO só com 2+ monitores, núcleo na memória só com 16 GB+, limpeza de shaders nunca por padrão', () => {
    const plan = planRecipe(desktop, 'adapted', false);
    expect(pick(plan, 'mpo-off').selected).toBe(true);
    expect(pick(plan, 'paging-executive-off').selected).toBe(true);
    expect(pick(plan, 'clean-caches').selected).toBe(false);
    const small = planRecipe({ ...desktop, monitors: 1, ramGB: 8 }, 'adapted', false);
    expect(pick(small, 'mpo-off').selected).toBe(false);
    expect(pick(small, 'paging-executive-off').selected).toBe(false);
  });

  it('cada item diz por quê, e nenhum fica sem motivo', () => {
    for (const item of planRecipe(desktop, 'adapted', false).items) expect(item.reason.length, item.id).toBeGreaterThan(10);
  });

  it('o administrador pode mexer em tudo na adaptada', () => {
    expect(planRecipe(desktop, 'adapted', true).items.every((i) => !i.locked)).toBe(true);
  });
});

describe('receita exata (só administrador)', () => {
  it('é exatamente o que o Mago Tweaks fez: as 15 opções e todos os ajustes, travados', () => {
    const plan = planRecipe(desktop, 'exact', true);
    expect(plan.mode).toBe('exact');
    expect(plan.items.every((i) => i.selected && i.locked)).toBe(true);
    expect(plan.items.filter((i) => i.kind === 'revios').map((i) => i.id)).toEqual([...REVIOS_OPTION_NAMES]);
  });

  it('quem não é administrador pedindo a exata recebe a adaptada', () => {
    expect(planRecipe(desktop, 'exact', false).mode).toBe('adapted');
  });
});

describe('o que chega ao AME e a conferência da escolha', () => {
  it('sem "disable-defender" vai "enable-defender"; sem "disable-hibernate" vai "enable-hibernate"', () => {
    expect(reviosCliOptions(['remove-edge'])).toEqual(['enable-defender', 'enable-hibernate', 'remove-edge']);
    expect(reviosCliOptions([...REVIOS_OPTION_NAMES])).toEqual([...REVIOS_OPTION_NAMES]);
  });

  it('recusa mudar um item travado e itens fora do catálogo', () => {
    const plan = planRecipe(desktop, 'adapted', false);
    const defaults = plan.items.filter((i) => i.kind === 'revios' && i.selected).map((i) => i.id);
    expect(checkSelection(plan, 'revios', defaults)).toBeNull();
    expect(checkSelection(plan, 'revios', [...defaults, 'disable-defender'])).toMatch(/administrador/);
    expect(checkSelection(plan, 'revios', ['browser-brave'])).toMatch(/desconhecido/);
    // desmarcar algo que não é travado pode
    expect(checkSelection(plan, 'revios', defaults.filter((d) => d !== 'remove-edge'))).toBeNull();
  });

  it('lista os requisitos do AME a partir do PC', () => {
    const req = recipeRequirements({ ...desktop, rebootPending: true, otherAntivirus: ['Avast'] });
    expect(req.find((r) => r.id === 'reboot')?.ok).toBe(false);
    expect(req.find((r) => r.id === 'antivirus')?.text).toMatch(/Avast/);
    expect(req.find((r) => r.id === 'build')?.ok).toBe(true);
    expect(recipeRequirements({ ...desktop, build: 22621 }).find((r) => r.id === 'build')?.ok).toBe(false);
  });
});
