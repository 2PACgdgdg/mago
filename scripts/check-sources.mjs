// Verifica as fontes oficiais citadas no catálogo de recomendações e nos tutoriais:
//  1) cada URL responde (HTTP 2xx/3xx);
//  2) para as fontes com "tripwires" (src/main/engine/source-tripwires.json), a página AINDA contém as frases em que o
//     app se apoia. Isso pega página que mudou e citação errada (uma URL que responde mas não diz o que o app afirma).
//  3) para os tutoriais: cada nome de tela ("ui": menu, botão, opção) e cada termo entre aspas no texto de um passo ou de uma
//     nota com fonte AINDA aparece, com a mesma grafia, na página oficial citada. Isso pega nome inventado ou citação errada.
//     Páginas que não dá para ler (bloqueio de robô, conteúdo montado por JavaScript) aparecem como "não verificável":
//     não reprovam, mas continuam dependendo da conferência humana registrada em verifiedAt.
//  4) feeds das notas de atualização dos jogos (Fase 9): lê cada fonte que o app consulta sozinho, com o MESMO código do app
//     (cliente de rede com a lista de endereços, e os leitores da Steam e da Cfx.re), e confere que ainda há publicações e que o
//     link da primeira responde. Pega API que mudou de formato antes de o usuário ver "não foi possível ler".
// Uso: npm run check-sources   (precisa de internet; sai com código 1 se algo falhar)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const projectDir = path.resolve(import.meta.dirname, '..');

const engineDir = path.resolve(import.meta.dirname, '..', 'src', 'main', 'engine');
const sourcesText = readFileSync(path.join(engineDir, 'sources.ts'), 'utf8');
const tripwires = JSON.parse(readFileSync(path.join(engineDir, 'source-tripwires.json'), 'utf8'));

// src('id', 'Publisher', 'Title', 'https://...', ...): o id e a primeira URL de cada chamada
const entries = [...sourcesText.matchAll(/src\(\s*'([A-Za-z0-9]+)'[\s\S]*?'(https:\/\/[^']+)'/g)].map((m) => ({ id: m[1], url: m[2] }));
if (entries.length === 0) {
  console.error('Nenhuma fonte encontrada em sources.ts: o verificador não pode passar sem conferir nada.');
  process.exit(2);
}

const blockedByBots = new Set(tripwires._bloqueiaRobo ?? []);
for (const id of blockedByBots) {
  if (!entries.some((e) => e.id === id)) {
    console.error('_bloqueiaRobo cita uma fonte que não existe em sources.ts: ' + id);
    process.exit(2);
  }
}
const unknown = Object.keys(tripwires).filter((id) => !id.startsWith('_') && !entries.some((e) => e.id === id));
if (unknown.length > 0) {
  console.error('Tripwires de fontes que não existem em sources.ts: ' + unknown.join(', '));
  process.exit(2);
}

const plain = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/\\_/g, '_')
    .replace(/\s+/g, ' ');

// Mesma normalização nos dois lados: aspas tipográficas, espaços especiais e quebras viram o caractere simples.
const norm = (s) =>
  s
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u00AE\u2122\u00A9]/g, '') // marca registrada (®, ™, ©) não faz parte do nome
    .replace(/[\u00A0\u2007\u202F\u200B\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Nomes de tela dos tutoriais, agrupados pela fonte que o passo cita. Lê o catálogo real (empacotado pelo esbuild). */
async function loadTutorialLabels() {
  const result = await build({
    entryPoints: [path.join(projectDir, 'src', 'main', 'tutorials', 'catalog.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    tsconfig: path.join(projectDir, 'tsconfig.node.json'),
    external: ['electron'],
    write: false,
    logLevel: 'silent'
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, (name) => {
    throw new Error('O catálogo de tutoriais não deve importar "' + name + '".');
  });
  const bySource = new Map();
  const add = (source, label, where) => {
    const list = bySource.get(source) ?? [];
    list.push({ label, where });
    bySource.set(source, list);
  };
  // Linha de comando com letra de unidade ("chkdsk C: /f") é um exemplo montado a partir da sintaxe da página: confere-se o
  // nome do comando e cada parâmetro, não a letra da unidade.
  const quoted = (text) =>
    [...text.matchAll(/"([^"]{1,80})"/g)].flatMap((m) => {
      const term = m[1];
      if (!/^[a-z]+ [A-Za-z]:(\s|$)/.test(term)) return [term];
      const [command, ...rest] = term.split(/\s+/);
      return [command, ...rest.filter((p) => p.startsWith('/'))];
    });
  let tutorials = 0;
  for (const t of mod.exports.TUTORIALS) {
    tutorials++;
    for (const v of t.variants) {
      const where = t.id + '/' + v.id;
      for (const s of [...v.steps, ...(v.verify ?? []), ...(v.undo ?? [])]) {
        for (const label of [...(s.ui ?? []), ...quoted(s.text)]) add(s.source, label, where);
      }
      // observações do próprio Mago (sem fonte) não são conferidas contra páginas: aparecem rotuladas como tal
      for (const n of v.notes ?? []) if (n.source) for (const label of quoted(n.text)) add(n.source, label, where);
    }
  }
  return { bySource, tutorials };
}

let tutorialLabels;
try {
  tutorialLabels = await loadTutorialLabels();
} catch (error) {
  console.error('Não foi possível ler o catálogo de tutoriais: ' + (error instanceof Error ? error.message : error));
  process.exit(2);
}
for (const id of tutorialLabels.bySource.keys()) {
  if (!entries.some((e) => e.id === id)) {
    console.error('Um tutorial cita a fonte "' + id + '", que não existe em sources.ts.');
    process.exit(2);
  }
}

let failed = 0;
let verified = 0;
let unverifiable = 0;
const pageText = new Map(); // id -> texto da página (com a caixa original), para conferir os nomes de tela
for (const { id, url } of entries) {
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (Mago source check)' },
      signal: AbortSignal.timeout(30_000)
    });
    const reachable = response.status >= 200 && response.status < 400;
    if (!reachable) {
      // páginas que a própria fonte fecha para robôs (um navegador de verdade abre): ficam como "não verificável"
      if (blockedByBots.has(id) && [401, 403, 429, 503].includes(response.status)) {
        console.log('N/V  ' + response.status + ' ' + id + '  (a página bloqueia robôs; conferida por uma pessoa em um navegador, ver verifiedAt)');
        unverifiable++;
        continue;
      }
      console.log('FAIL ' + response.status + ' ' + id + '  ' + url);
      failed++;
      continue;
    }
    // frases que a página TEM que conter; ou { present: [...], absent: [...] } quando o app também afirma uma AUSÊNCIA
    const spec = tripwires[id];
    const phrases = Array.isArray(spec) ? spec : spec?.present;
    const absent = Array.isArray(spec) ? [] : (spec?.absent ?? []);
    const original = norm(plain(await response.text()));
    if (original.length >= 800) pageText.set(id, original);
    // a página responde, mas o conteúdo só aparece num navegador (casca em JavaScript): não é "OK", é "não verificável"
    if (blockedByBots.has(id) && original.length < 800) {
      console.log('N/V  ' + response.status + ' ' + id + '  (a página só monta o conteúdo num navegador; conferida por uma pessoa, ver verifiedAt)');
      unverifiable++;
      continue;
    }
    if (!spec) {
      console.log('OK   ' + response.status + ' ' + id + '  (sem frases a conferir)');
      continue;
    }
    const text = original.toLowerCase();
    // página curta demais = casca montada por JavaScript ou bloqueio: não dá para conferir o conteúdo
    if (text.length < 800) {
      console.log('N/V  ' + response.status + ' ' + id + '  (conteúdo não legível pelo verificador)');
      unverifiable++;
      continue;
    }
    const missing = phrases.filter((p) => !text.includes(norm(p).toLowerCase()));
    const appeared = absent.filter((p) => text.includes(norm(p).toLowerCase()));
    if (missing.length > 0 || appeared.length > 0) {
      if (missing.length > 0) console.log('FAIL ' + response.status + ' ' + id + '  faltam frases: ' + missing.map((m) => '"' + m + '"').join(', '));
      if (appeared.length > 0) console.log('FAIL ' + response.status + ' ' + id + '  o app afirma que NÃO constam, mas agora aparecem: ' + appeared.map((m) => '"' + m + '"').join(', '));
      failed++;
    } else {
      console.log('OK   ' + response.status + ' ' + id + '  (' + phrases.length + ' frases conferidas' + (absent.length ? ', ' + absent.length + ' ausência(s) confirmada(s)' : '') + ')');
      verified++;
    }
  } catch (error) {
    console.log('FAIL ERR ' + id + '  ' + url + ' (' + (error instanceof Error ? error.message : error) + ')');
    failed++;
  }
}
console.log('\n' + (entries.length - failed) + '/' + entries.length + ' fontes responderam; frases conferidas em ' + verified + '; não verificáveis: ' + unverifiable + '.');

// 3) nomes de tela dos tutoriais contra a página citada pelo passo
console.log('\nNomes de tela dos ' + tutorialLabels.tutorials + ' tutoriais (cada um precisa aparecer na página da fonte que o passo cita):');
let labelsOk = 0;
let labelsFailed = 0;
let labelsUnverifiable = 0;
for (const [id, items] of [...tutorialLabels.bySource.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const labels = [...new Map(items.map((i) => [i.label, i])).values()];
  const page = pageText.get(id);
  if (!page) {
    console.log('N/V  ' + id + '  ' + labels.length + ' nomes não verificáveis (página ilegível pelo verificador): ' + labels.map((l) => '"' + l.label + '"').join(', '));
    labelsUnverifiable += labels.length;
    continue;
  }
  const missing = labels.filter((l) => !page.includes(norm(l.label)));
  labelsOk += labels.length - missing.length;
  if (missing.length === 0) {
    console.log('OK   ' + id + '  ' + labels.length + ' nomes conferidos');
    continue;
  }
  labelsFailed += missing.length;
  const lower = page.toLowerCase();
  for (const m of missing) {
    const caseOnly = lower.includes(norm(m.label).toLowerCase());
    console.log('FAIL ' + id + '  "' + m.label + '" (' + m.where + ') ' + (caseOnly ? 'só difere na caixa (maiúsculas/minúsculas)' : 'não aparece na página'));
  }
}
console.log('\nNomes de tela: ' + labelsOk + ' conferidos, ' + labelsFailed + ' com falha, ' + labelsUnverifiable + ' não verificáveis.');
// 4) feeds de notas de atualização, lidos pelo código do app
async function checkFeeds() {
  const result = await build({
    stdin: {
      contents: "export * from './src/main/patchnotes/sources'; export * from './src/main/patchnotes/parse'; export * from './src/main/net/official-http';",
      resolveDir: projectDir,
      loader: 'ts'
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    tsconfig: path.join(projectDir, 'tsconfig.node.json'),
    external: ['electron'],
    write: false,
    logLevel: 'silent'
  });
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(mod, mod.exports, (name) => {
    throw new Error('O código das notas não deve importar "' + name + '".');
  });
  const { OfficialHttp, PATCH_SOURCES, allowRules, requestUrl, parseSteamNews, parseDiscourseTopics } = mod.exports;
  const http = new OfficialHttp({
    fetch: (url, init) => fetch(url, init),
    rules: allowRules(),
    userAgent: 'Mago/check-sources (verificador; sem dados pessoais)'
  });
  let bad = 0;
  console.log('\nFeeds das notas de atualização (lidos pelo código do app):');
  for (const source of Object.values(PATCH_SOURCES).filter((x) => x.auto)) {
    try {
      const json = await http.getJson(requestUrl(source), () => true);
      const list = source.reader.type === 'steam' ? parseSteamNews(json, source.reader.appId) : parseDiscourseTopics(json);
      if (list.length === 0) throw new Error('nenhuma publicação');
      const first = list[0];
      const link = await fetch(first.url, { redirect: 'follow' });
      if (link.status !== 200) throw new Error('o link da primeira publicação respondeu ' + link.status);
      console.log('OK   ' + source.id + '  ' + list.length + ' publicações; a mais recente: "' + first.title.slice(0, 60) + '" (' + new Date(first.publishedAt).toISOString().slice(0, 10) + '), ' + first.lines.length + ' linhas; link responde 200');
    } catch (error) {
      bad++;
      console.log('FAIL ' + source.id + '  ' + (error instanceof Error ? error.message : error));
    }
  }
  for (const source of Object.values(PATCH_SOURCES).filter((x) => !x.auto)) console.log('--   ' + source.id + '  só abre o link: ' + source.official.url);
  return bad;
}
const feedsFailed = await checkFeeds();
console.log('\nFeeds: ' + feedsFailed + ' com falha.');
process.exit(failed === 0 && labelsFailed === 0 && feedsFailed === 0 ? 0 : 1);
