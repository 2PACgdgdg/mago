import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RULES } from '../../src/main/engine/rules';
import { GAME_FACTS } from '../../src/main/engine/games';
import { SOURCES } from '../../src/main/engine/sources';
import { MONITOR_SOURCE_NOTES } from '../../src/main/monitor/service';
import { PATCH_SOURCES, allowRules } from '../../src/main/patchnotes/sources';
import { UPDATE_SOURCE_NOTES } from '../../src/main/updates/service';
import { DATA_INVENTORY } from '../../src/shared/privacy';
import { GAMES, GAME_BY_ID, GAME_IDS, WORK_GUARANTEES, type GameId } from '../../src/shared/games';
import { TUTORIALS } from '../../src/main/tutorials/catalog';
import { careContent } from '../../src/main/care/content';

const doc = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'docs', 'regras-e-fontes.md'), 'utf8');

describe('docs/regras-e-fontes.md acompanha o código', () => {
  it('toda regra do catálogo está documentada', () => {
    for (const rule of RULES) expect(doc, `regra ${rule.id} ausente do documento`).toContain(`\`${rule.id}\``);
  });

  it('o README informa o número real de regras do catálogo', () => {
    const readme = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'README.md'), 'utf8');
    expect(readme).toContain(`${RULES.length} regras`);
  });

  it('o documento não cita regras que não existem mais', () => {
    const documented = [...doc.matchAll(/^\| `([a-z]+\.[a-z0-9-]+)` \|/gm)].map((m) => m[1]);
    const real = new Set(RULES.map((r) => r.id));
    for (const id of documented) expect(real.has(id as string), `regra ${id} documentada mas inexistente`).toBe(true);
    expect(documented.length).toBe(RULES.length);
  });

  it('toda fonte do catálogo aparece como citada em alguma regra documentada', () => {
    for (const id of Object.keys(SOURCES)) expect(doc, `fonte ${id} ausente do documento`).toContain(id);
  });

  it('o nível documentado de cada regra bate com o código', () => {
    const label = { basic: 'Básico', intermediate: 'Intermediário', advanced: 'Avançado' } as const;
    for (const rule of RULES) {
      const row = doc.split('\n').find((l) => l.startsWith(`| \`${rule.id}\` |`));
      expect(row, rule.id).toContain(`| ${label[rule.level]} |`);
    }
  });
});

describe('docs/regras-e-fontes.md: tutoriais', () => {
  const section = doc.slice(doc.indexOf('## Tutoriais de BIOS e Windows'), doc.indexOf('## O que o Mago decidiu NÃO automatizar'));
  const rows = section.split('\n').filter((l) => /^\| [^|]+ \| `[a-z]+\.[a-z0-9-]+` \|/.test(l));

  it('a seção existe e lista exatamente os tutoriais do catálogo, com as suas variantes e fontes', () => {
    expect(section.length).toBeGreaterThan(500);
    const documented = rows.map((r) => /\| `([a-z]+\.[a-z0-9-]+)` \|/.exec(r)![1]);
    expect(documented.sort()).toEqual(TUTORIALS.map((t) => t.id).sort());
    for (const t of TUTORIALS) {
      const row = rows.find((r) => r.includes(`\`${t.id}\``))!;
      for (const v of t.variants) expect(row, `${t.id}: variante ${v.id}`).toContain(v.id);
      const cited = new Set(t.variants.flatMap((v) => [...v.steps, ...(v.verify ?? []), ...(v.undo ?? [])].map((s) => s.source)));
      for (const id of cited) expect(row, `${t.id}: fonte ${id}`).toContain(id);
    }
  });

  it('declara a política de fabricantes de placa: só a ASUS tem BIOS própria; MSI, Gigabyte e ASRock bloqueiam a leitura', () => {
    expect(section).toMatch(/\*\*só para a ASUS\*\*/);
    for (const maker of ['MSI', 'Gigabyte', 'ASRock']) expect(section).toContain(maker);
    expect(section).toMatch(/manual do modelo/);
  });
});

describe('docs/regras-e-fontes.md: perfis de uso (Fase 7)', () => {
  const section = doc.slice(doc.indexOf('## Perfis de uso'), doc.indexOf('## Ações executáveis'));

  /** As fontes de cada jogo, calculadas dos dados (a mesma conta que gerou a tabela do documento). */
  const sourcesOf = (id: GameId): string[] => {
    const f = GAME_FACTS[id];
    const out = new Set<string>();
    for (const r of [f.ramGB, f.vramGB, f.freeStorageGB]) if (r) out.add(r.source);
    for (const x of [f.storage, f.windows, ...f.listed, ...f.facts]) if (x) out.add(x.source);
    if (f.platform) [f.platform.source, ...(f.platform.more ?? [])].forEach((s) => out.add(s));
    if (f.reflex.listed !== null) out.add('nvidiaReflexGames');
    if (f.antiLag2.listed === true) out.add('amdAntiLag');
    return [...out].sort();
  };

  it('a seção existe e lista os 7 jogos, cada um com as fontes que o código realmente usa', () => {
    expect(section.length).toBeGreaterThan(1500);
    for (const id of GAME_IDS) {
      const row = section.split('\n').find((l) => l.includes(`(\`${id}\`)`));
      expect(row, `jogo ${id} ausente do documento`).toBeDefined();
      for (const source of sourcesOf(id)) expect(row, `${id}: fonte ${source}`).toContain(source);
      expect(row).toContain(GAME_BY_ID[id].name);
    }
  });

  it('o documento diz o que o Mago NÃO faz e o que é critério dele, sem prometer além das fontes', () => {
    expect(section).toMatch(/não compara modelos de processador nem de\s+placa de vídeo/);
    expect(section).toMatch(/Raiders não consta/);
    expect(section).toMatch(/logotipos oficiais são marcas registradas/);
    expect(section).toMatch(/critério do Mago/);
    expect(section).toMatch(/Stop-Service wuauserv/); // os testes das garantias foram validados com defeitos injetados
    for (const g of GAMES) expect(section).toContain(g.name);
  });

  it('as 6 garantias do modo Trabalho estão no documento e na interface (mesma fonte de dados)', () => {
    expect(WORK_GUARANTEES.length).toBe(6);
    for (const topic of ['atualizações do Windows', 'Defender', 'serviços do Windows', 'não fecha programas', 'navegadores']) expect(section.toLowerCase()).toContain(topic.toLowerCase());
  });

  it('os domínios oficiais citados no documento são exatamente os que os testes aceitam', () => {
    for (const domain of ['riotgames.com', 'epicgames.com', 'fortnite.com', 'activision.com', 'steampowered.com', 'fivem.net']) expect(doc).toContain(domain);
  });
});

describe('docs/regras-e-fontes.md: monitoramento (Fase 8)', () => {
  const section = doc.slice(doc.indexOf('## Monitoramento em tempo real (Fase 8)'), doc.indexOf('## O que muda por fabricante'));

  it('a seção existe e cita TODAS as fontes oficiais que a tela mostra', () => {
    expect(section.length).toBeGreaterThan(1500);
    for (const n of MONITOR_SOURCE_NOTES) expect(section, `fonte ${n.source.id}`).toContain(n.source.id);
  });

  it('diz o que NÃO é lido (temperatura da CPU, ventoinhas da placa-mãe, sensores de GPU que não é NVIDIA) e que nada é inventado', () => {
    expect(section).toMatch(/Temperatura da CPU \| \*\*Não lida\.\*\*/);
    expect(section).toMatch(/Ventoinhas da placa-mãe e da CPU \| \*\*Não lidas\.\*\*/);
    expect(section).toMatch(/Mesmos itens em GPU \*\*AMD ou Intel\*\* \| \*\*Não lidos\.\*\*/);
    expect(section).toMatch(/ou tem valor medido, ou diz por\s+que não tem/);
    expect(section).toMatch(/não instala driver de sensor/);
  });

  it('declara o que é estimativa do Mago e o que não tem página oficial lida (Gpu_Luid, contadores de disco)', () => {
    expect(section).toMatch(/\*\*Estimativa do Mago\*\*/);
    expect(section).toMatch(/Gpu_Luid/);
    expect(section).toMatch(/não\s+tem página oficial lida pelo Mago/);
    expect(section).toMatch(/Nenhuma página oficial citada/);
  });

  it('as medições: média, mínimo e máximo, só otimizações reais, sem "melhor" ou "pior"', () => {
    expect(section).toMatch(/média, mínimo e máximo/);
    expect(section).toMatch(/simulações não contam/);
    expect(section).toMatch(/sem dizer se é melhor ou pior/);
    expect(section).toMatch(/uma diferença não prova a causa/);
  });

  it('o inventário de privacidade e o documento de privacidade falam das leituras ao vivo e das medições', () => {
    const ids = DATA_INVENTORY.map((i) => i.id);
    expect(ids).toContain('monitor.live');
    expect(ids).toContain('monitor.measurements');
    const live = DATA_INVENTORY.find((i) => i.id === 'monitor.live')!;
    expect(live.protection).toMatch(/só na memória/);
    const privacy = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'docs', 'privacidade-e-dados.md'), 'utf8');
    expect(privacy).toMatch(/Monitoramento e medições \(Fase 8\)/);
    expect(privacy).toMatch(/só na memória/);
    expect(privacy).toMatch(/Não guarda nomes de programas/);
  });
});

describe('docs/regras-e-fontes.md: notas dos jogos e consulta à internet (Fase 9)', () => {
  const section = doc.slice(doc.indexOf('## Notas de atualização dos jogos (Fase 9)'), doc.indexOf('## O que muda por fabricante'));
  const privacy = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'docs', 'privacidade-e-dados.md'), 'utf8');

  it('a seção existe e cita a fonte oficial de cada jogo e as regras da Steam e da Riot', () => {
    expect(section.length).toBeGreaterThan(2500);
    for (const id of ['steamNewsApiDocs', 'steamWebApiTerms', 'steamNewsCs2', 'steamNewsArcRaiders', 'steamNewsGtaV', 'cfxReleaseNotes', 'riotValorantPatchNotes', 'riotTerms', 'epicFortniteNews', 'activisionCodPatchNotes']) {
      expect(section, id).toContain(id);
    }
    for (const s of Object.values(PATCH_SOURCES)) expect(section, s.official.id).toContain(s.official.id);
  });

  it('diz quais fontes o Mago lê sozinho e quais só abrem o link, com o motivo de cada uma', () => {
    const rows = section.split('\n').filter((l) => l.startsWith('| ') && /\*\*(Lê sozinho|Só abre o link)\.\*\*/.test(l));
    const autoRows = rows.filter((l) => l.includes('**Lê sozinho.**')).length;
    const linkRows = rows.filter((l) => l.includes('**Só abre o link.**')).length;
    expect(autoRows).toBe(Object.values(PATCH_SOURCES).filter((x) => x.auto).length);
    expect(linkRows).toBe(Object.values(PATCH_SOURCES).filter((x) => !x.auto).length);
    expect(section).toMatch(/programas de automação/);
    expect(section).toMatch(/403 com desafio anti-robô/);
    expect(section).toMatch(/\*\*não notas de atualização\*\*/);
    expect(section).toMatch(/Não há API nem feed oficial/);
  });

  it('os servidores citados no documento são exatamente os que o cliente de rede aceita', () => {
    const hosts = [...new Set(allowRules().map((r) => r.host))].sort();
    expect(hosts).toEqual(['api.steampowered.com', 'forum.cfx.re']);
    for (const h of hosts) expect(section, h).toContain(h);
    expect(section).toMatch(/só dois servidores são consultados/);
  });

  it('declara as garantias: chave desligada por padrão, permissão a cada pedido, redirecionamento, tamanho, formato e registro', () => {
    expect(section).toMatch(/desligada por padrão/);
    expect(section).toMatch(/a permissão é conferida \*\*antes de cada pedido\*\*/);
    expect(section).toMatch(/redirecionamentos só são seguidos se o destino também estiver na lista/);
    expect(section).toMatch(/1 MB/);
    expect(section).toMatch(/não mostra nada que não consiga ler com segurança/);
    expect(section).toMatch(/registro, só na memória/);
    expect(section).toMatch(/robots\.txt/);
  });

  it('o documento de privacidade e o inventário explicam o que é enviado, o que fica guardado e como desligar', () => {
    expect(privacy).toMatch(/Consulta à internet e notas dos jogos \(Fase 9\)/);
    expect(privacy).toMatch(/A chave vem desligada/);
    expect(privacy).toMatch(/Nenhum dado seu/);
    expect(privacy).toMatch(/endereço de IP/);
    expect(privacy).toMatch(/Apagar notas guardadas/);
    expect(privacy).toMatch(/Rede só com a sua permissão/);
    const ids = DATA_INVENTORY.map((i) => i.id);
    for (const id of ['network.consent', 'patchnotes.cache', 'network.log']) expect(ids).toContain(id);
    expect(DATA_INVENTORY.find((i) => i.id === 'network.log')!.protection).toMatch(/Só na memória/);
  });
});

describe('docs/regras-e-fontes.md: atualizações (Fase 10)', () => {
  const section = doc.slice(doc.indexOf('## Atualizações do sistema, dos drivers e dos programas (Fase 10)'), doc.indexOf('## Sessão mantida, apresentação inicial, cuidados com o PC'));
  const privacy = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'docs', 'privacidade-e-dados.md'), 'utf8');

  it('a seção existe e cita TODAS as fontes oficiais que a página mostra', () => {
    expect(section.length).toBeGreaterThan(3000);
    for (const n of UPDATE_SOURCE_NOTES) expect(section, n.source.id).toContain(n.source.id);
    for (const id of ['msWingetUpgrade', 'msWingetSource', 'msWuaSearch', 'msWuaDriverUpdate', 'msWuSettings', 'msLaunchSettings', 'msWindowsUpdateFaq', 'msWin32QuickFix', 'nvidiaDrivers', 'amdDrivers', 'intelDrivers']) {
      expect(section, id).toContain(id);
    }
  });

  it('declara que no Windows Update e nos drivers o Mago só detecta e guia, e que nos programas a instalação só vem da confirmação do "Atualizar tudo"', () => {
    expect(section).toMatch(/\*\*só detecta e guia\*\*/);
    expect(section).toMatch(/\*\*nunca baixa nem instala\*\* atualizações do Windows nem drivers/);
    expect(section).toMatch(/nunca desinstala nem aceita termos por você/);
    expect(section).toMatch(/só depois de mostrar a lista e de você confirmar/);
    expect(section).toMatch(/a listagem nunca instala/);
    expect(section).toMatch(/Source agreements are required to be accepted before use/);
  });

  it('diz o que a política "não incluir drivers" faz de verdade (achado real), sem prometer o que ela não faz', () => {
    expect(section).toMatch(/listou 7 drivers pendentes/);
    expect(section).toMatch(/só impede que o Windows inclua drivers \*\*junto das\s+atualizações de qualidade\*\*/);
    expect(section).not.toMatch(/o Windows Update não oferece drivers[^"]/);
  });

  it('declara a interpretação própria do Mago sobre o código do winget e o que NÃO é consultado (versão nova de driver de vídeo)', () => {
    expect(section).toMatch(/A interpretação de "nenhum programa a atualizar" é do Mago/);
    expect(section).toMatch(/0x8A150014/);
    expect(section).toMatch(/\*\*versão mais nova NÃO é consultada\*\*/);
    expect(section).toMatch(/Idade não prova problema/);
  });

  it('descreve as garantias testadas: duas permissões, conferência antes de cada chamada, scripts sem baixar/instalar, resultados só na memória', () => {
    expect(section).toMatch(/duas permissões independentes/);
    expect(section).toMatch(/conferida \*\*antes de cada chamada\*\*/);
    expect(section).toMatch(/baixar, instalar, desinstalar ou ocultar/);
    expect(section).toMatch(/\*\*só na memória\*\*/);
    expect(section).toMatch(/não foram testados\*\* servidor WSUS/);
  });

  it('o documento de privacidade e o inventário explicam a segunda permissão e que o resultado só fica na memória', () => {
    expect(privacy).toMatch(/Ferramentas da Microsoft e atualizações \(Fase 10\)/);
    expect(privacy).toMatch(/segunda permissão, separada e desligada por padrão/);
    expect(privacy).toMatch(/quem se conecta é a ferramenta da Microsoft/);
    expect(privacy).toMatch(/O resultado das verificações fica só na memória/);
    const ids = DATA_INVENTORY.map((i) => i.id);
    expect(ids).toContain('network.tools');
    expect(ids).toContain('updates.live');
    expect(DATA_INVENTORY.find((i) => i.id === 'updates.live')!.protection).toMatch(/Só na memória/);
  });
});

describe('docs: Fase 11 (sessão mantida, apresentação, cuidados e "Atualizar tudo")', () => {
  const section = doc.slice(doc.indexOf('## Sessão mantida, apresentação inicial, cuidados com o PC'), doc.indexOf('## O que muda por fabricante'));
  const privacy = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'docs', 'privacidade-e-dados.md'), 'utf8');
  const arch = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'docs', 'arquitetura.md'), 'utf8');

  it('a seção existe e cita TODAS as fontes oficiais da aba Cuidados', () => {
    expect(section.length).toBeGreaterThan(5000);
    const used = new Set(careContent().categories.flatMap((c) => c.items.flatMap((i) => i.sources.map((s) => s.id))));
    expect(used.size).toBeGreaterThan(10);
    for (const id of used) expect(section, id).toContain(id);
  });

  it('lista cada item da aba Cuidados pelo id, na ordem do código, nas três categorias', () => {
    const content = careContent();
    expect(content.categories.map((c) => c.items.length)).toEqual([8, 6, 4]);
    const rows = section.split('\n').filter((l) => /^\| [^|]+ \| `[a-z-]+` \|/.test(l) && !l.includes('Categoria'));
    const documented = rows.map((r) => /\| `([a-z-]+)` \|/.exec(r)![1]);
    const real = content.categories.flatMap((c) => c.items.map((i) => i.id));
    expect(documented).toEqual(real);
    for (const category of content.categories) {
      for (const item of category.items) {
        const row = rows.find((r) => r.includes(`\`${item.id}\``))!;
        for (const source of item.sources) expect(row, `${item.id}: ${source.id}`).toContain(source.id);
        // item sem fonte oficial diz isso na linha
        if (item.sources.length === 0) expect(row, item.id).toMatch(/observação do Mago/);
      }
    }
  });

  it('descreve a sessão mantida: desligada por padrão, só o hash no banco, cifrada pelo Windows, 30 e 90 dias e quando termina', () => {
    expect(section).toMatch(/\*\*desligada por padrão\*\*/);
    expect(section).toMatch(/banco guarda só o SHA-256/);
    expect(section).toMatch(/cifrado pelo Windows/);
    expect(section).toMatch(/\*\*30 dias sem uso\*\*/);
    expect(section).toMatch(/\*\*90 dias\*\*/);
    expect(section).toMatch(/trocar ou redefinir a senha/);
    expect(section).toMatch(/Limite declarado/);
  });

  it('descreve "Atualizar tudo": confirmação, contratos desmarcados, comando exato, conferência por nova listagem e o que NÃO foi testado de verdade', () => {
    expect(section).toMatch(/única ação do Mago que instala algo/);
    expect(section).toMatch(/vem \*\*desmarcada\*\*/);
    expect(section).toMatch(/winget upgrade --all --source winget --disable-interactivity/);
    expect(section).toMatch(/--accept-package-agreements/);
    expect(section).toMatch(/\*\*outra listagem do winget\*\*/);
    expect(section).toMatch(/continua\*\* nela não foi/);
    expect(section).toMatch(/real não foi executado neste computador/);
    for (const bad of ['--force', '--uninstall-previous', '--include-unknown', '--accept-source-agreements', '--ignore-security-hash']) expect(section, bad).toContain(bad);
  });

  it('descreve o ▶ de cada programa: mesmo fluxo, "--id <id> --exact", só se o winget ainda lista o programa, e o que é suposição do Mago', () => {
    const readme = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'README.md'), 'utf8');
    expect(section).toMatch(/o ▶ de cada programa/);
    expect(section).toMatch(/winget upgrade --id <id> --exact --source winget --disable-interactivity/);
    expect(section).toMatch(/Limits the upgrade to the ID of the application/);
    expect(section).toMatch(/Uses the exact string in the query/);
    expect(section).toMatch(/suposição do Mago/);
    expect(section).toMatch(/com o id da linha só se o winget o lista agora/);
    expect(readme).toMatch(/ou, pelo ▶ de uma linha da tabela, `winget upgrade --id <programa> --exact`/);
    expect(arch).toMatch(/o ▶ de uma linha da tabela usa o MESMO caminho com `target`/i);
  });

  it('o inventário de privacidade e os documentos registram o que a fase passou a guardar', () => {
    const ids = DATA_INVENTORY.map((i) => i.id);
    for (const id of ['session.remembered', 'onboarding.done', 'updates.upgrade-run']) expect(ids).toContain(id);
    expect(DATA_INVENTORY.find((i) => i.id === 'session.remembered')!.protection).toMatch(/hash do token/);
    expect(DATA_INVENTORY.find((i) => i.id === 'session.remembered')!.protection).toMatch(/DPAPI/);
    expect(privacy).toMatch(/Sessão mantida e apresentação inicial \(Fase 11\)/);
    expect(privacy).toMatch(/hash \(SHA-256\) de um token aleatório/);
    expect(privacy).toMatch(/resultado da última atualização de programas/);
    expect(arch).toMatch(/## Fase 11: sessão mantida, apresentação inicial, cuidados e "Atualizar tudo"/);
  });
});
