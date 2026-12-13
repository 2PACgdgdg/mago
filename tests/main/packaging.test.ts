import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../../src/shared/brand';
import { BRAND_COLORS, MARK } from '../../src/shared/brand-mark';
import { FEATURES } from '../../src/shared/features';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const read = (...parts: string[]) => readFileSync(path.join(ROOT, ...parts), 'utf8');
const builderYml = read('electron-builder.yml');
const pkg = JSON.parse(read('package.json')) as {
  name: string;
  productName: string;
  version: string;
  author?: string;
  main: string;
  scripts: Record<string, string>;
};
/** O YAML sem os comentários, para as conferências não casarem com texto explicativo. */
const yml = builderYml
  .split('\n')
  .map((l) => l.replace(/\s+#.*$/, ''))
  .filter((l) => l.trim() !== '')
  .join('\n');

describe('instalador (electron-builder.yml)', () => {
  it('identidade: appId igual ao do app, nome do produto igual ao do package.json', () => {
    expect(yml).toMatch(new RegExp(`^appId: ${BRAND.appUserModelId.replaceAll('.', '\\.')}$`, 'm'));
    expect(yml).toMatch(new RegExp(`^productName: ${pkg.productName}$`, 'm'));
    expect(pkg.productName).toBe(BRAND.name);
    expect(pkg.main).toBe('dist/main/main.js');
  });

  it('o .exe não mostra a fabricante do Electron: o package.json tem autor', () => {
    expect(pkg.author?.trim().length ?? 0).toBeGreaterThan(0);
  });

  it('o pacote leva só o código compilado: nada de fontes, testes, documentação, mapas ou node_modules', () => {
    const files = /^files:\n((?: {2}- .*\n)+)/m.exec(yml + '\n')?.[1] ?? '';
    const entries = files.split('\n').filter(Boolean).map((l) => l.replace(/^ {2}- /, '').replace(/^'|'$/g, ''));
    expect(entries).toEqual(expect.arrayContaining(['dist/**/*', 'package.json', '!**/*.map', '!node_modules']));
    for (const e of entries) expect(e, e).not.toMatch(/^(src|tests|docs|scripts|resources)\b/);
  });

  it('os scripts PowerShell vão FORA do asar, na pasta que o app procura quando empacotado', () => {
    expect(yml).toMatch(/extraResources:\n {2}- from: resources\/scripts\n {4}to: scripts\n {4}filter:\n {6}- '\*\.ps1'/);
    expect(read('src', 'main', 'main.ts')).toMatch(/path\.join\(process\.resourcesPath, 'scripts'\)/);
    expect(yml).toMatch(/^asar: true$/m);
    // o filtro "*.ps1" leva TODOS os scripts: nada em resources/scripts pode ter outra extensão
    const scripts = readdirSync(path.join(ROOT, 'resources', 'scripts'));
    expect(scripts.length).toBeGreaterThanOrEqual(9);
    for (const s of scripts) expect(s, s).toMatch(/\.ps1$/);
  });

  it('o app nunca pede administrador ao abrir, e o instalador deixa escolher entre instalar só para o usuário ou para todos', () => {
    expect(yml).toMatch(/requestedExecutionLevel: asInvoker/);
    expect(yml).not.toMatch(/requireAdministrator|highestAvailable/);
    expect(yml).toMatch(/oneClick: false/);
    expect(yml).toMatch(/perMachine: false/);
    expect(yml).toMatch(/allowToChangeInstallationDirectory: true/);
    expect(yml).toMatch(/language: '1046'/);
    expect(yml).toMatch(/artifactName: Mago-Setup-\$\{version\}\.exe/);
  });

  it('sem assinatura nem atualização automática: nenhuma credencial, nenhum servidor de atualização', () => {
    expect(yml).toMatch(/^publish: null$/m);
    expect(yml).toMatch(/signExecutable: false/);
    expect(yml).not.toMatch(/cscLink|cscKeyPassword|certificateFile|certificateSubjectName|signtoolOptions|azureSignOptions|^\s+url:/m);
    expect(pkg.scripts['dist']).not.toMatch(/publish/);
  });

  it('fusíveis do Electron: o que o app não usa fica desligado, e a integridade do asar fica ligada', () => {
    expect(yml).toMatch(/runAsNode: false/);
    expect(yml).toMatch(/enableNodeOptionsEnvironmentVariable: false/);
    expect(yml).toMatch(/enableNodeCliInspectArguments: false/);
    expect(yml).toMatch(/onlyLoadAppFromAsar: true/);
    expect(yml).toMatch(/enableEmbeddedAsarIntegrityValidation: true/);
  });

  it('o fusível do file:// NÃO é desligado enquanto a interface for carregada por file:// (com ele desligado a janela abre em branco)', () => {
    expect(yml).not.toMatch(/grantFileProtocolExtraPrivileges:\s*false/);
    expect(read('src', 'main', 'window.ts')).toMatch(/loadFile\(options\.indexFile\)/);
    // o motivo continua escrito ao lado da decisão, para ninguém "endurecer" sem testar
    expect(builderYml).toMatch(/grantFileProtocolExtraPrivileges continua LIGADO/);
  });

  it('o instalador não deixa para trás a cópia de si mesmo do electron-builder (build/installer.nsh)', () => {
    const nsh = read('build', 'installer.nsh');
    // o compilador NSIS lê o arquivo sem BOM: só ASCII, para não depender da codificação
    expect([...nsh].every((c) => c.charCodeAt(0) < 128)).toBe(true);
    const code = nsh
      .split('\n')
      .filter((l) => !/^\s*;/.test(l))
      .join('\n');
    expect(code).toMatch(/!macro customInstall[\s\S]*Delete "\$LOCALAPPDATA\\mago-updater\\installer\.exe"[\s\S]*!macroend/);
    expect(code).toMatch(/!macro customUnInstall[\s\S]*RMDir \/r "\$LOCALAPPDATA\\mago-updater"[\s\S]*!macroend/);
    // o nome da pasta é "<nome do pacote>-updater": se o pacote for renomeado, o script precisa acompanhar
    expect(code).toContain('\\' + pkg.name + '-updater');
    // nunca toca nos dados do usuário nem apaga a pasta de instalação por conta própria
    expect(code).not.toMatch(/\$APPDATA|\$INSTDIR|\$DOCUMENTS|\$PROFILE/);
    expect(yml).not.toMatch(/^\s+include:/m); // o padrão build/installer.nsh vale; um caminho diferente deixaria a correção de fora
  });

  it('o repositório ignora a saída do empacotamento', () => {
    const ignore = read('.gitignore');
    expect(ignore).toMatch(/^release\/$/m);
    expect(ignore).toMatch(/^dist\/$/m);
  });
});

describe('scripts do package.json', () => {
  it('há comandos para ícone, pacote, instalador e o teste do app empacotado', () => {
    expect(pkg.scripts['icon']).toBe('electron scripts/make-icon.cjs');
    expect(pkg.scripts['pack']).toMatch(/npm run build && electron-builder --dir/);
    expect(pkg.scripts['dist']).toMatch(/npm run build && electron-builder$/);
    expect(pkg.scripts['e2e:packaged']).toBe('node scripts/e2e-packaged.mjs');
    expect(pkg.scripts['verify:installer']).toBe('node scripts/verify-installer.mjs');
    for (const s of ['scripts/make-icon.cjs', 'scripts/e2e-packaged.mjs', 'scripts/lib/packaged-app.mjs', 'scripts/verify-installer.mjs']) expect(existsSync(path.join(ROOT, s)), s).toBe(true);
  });

  it('a versão é semântica, e o instalador usa a versão do package.json', () => {
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('ícone do app', () => {
  const ico = readFileSync(path.join(ROOT, 'build', 'icon.ico'));
  const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  it('o .ico é válido e tem os 7 tamanhos que o Windows usa, cada um com a imagem do tamanho declarado', () => {
    expect(ico.readUInt16LE(0)).toBe(0); // reservado
    expect(ico.readUInt16LE(2)).toBe(1); // tipo: ícone
    const count = ico.readUInt16LE(4);
    expect(count).toBe(7);
    const sizes: number[] = [];
    let end = 6 + 16 * count;
    for (let i = 0; i < count; i++) {
      const entry = 6 + 16 * i;
      const declared = ico[entry]! || 256;
      const length = ico.readUInt32LE(entry + 8);
      const offset = ico.readUInt32LE(entry + 12);
      expect(offset, `entrada ${i}: imagens em sequência`).toBe(end);
      const image = ico.subarray(offset, offset + length);
      expect(image.subarray(0, 8).equals(PNG_SIGNATURE), `entrada ${i}: PNG`).toBe(true);
      expect([image.readUInt32BE(16), image.readUInt32BE(20)], `entrada ${i}: dimensões do PNG`).toEqual([declared, declared]);
      expect(image[25], `entrada ${i}: PNG com canal alfa (RGBA)`).toBe(6);
      sizes.push(declared);
      end = offset + length;
    }
    expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 256]);
    expect(end).toBe(ico.length);
  });

  it('o PNG de 512 px existe e é válido', () => {
    const png = readFileSync(path.join(ROOT, 'build', 'icon.png'));
    expect(png.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([512, 512]);
  });

  it('o ícone e o logotipo da interface desenham o MESMO mago (fonte única: shared/brand-mark.ts)', () => {
    const tsx = read('src', 'renderer', 'components', 'ui.tsx');
    const mark = /export function MagoMark\([\s\S]*?\n}\n/.exec(tsx)?.[0] ?? '';
    expect(mark).toContain('d={MARK.white}');
    expect(mark).toContain('d={MARK.eye}');
    expect(MARK.white.length).toBeGreaterThan(1000);
    for (const file of ['icon.svg', 'icon-small.svg']) {
      const svg = read('build', file);
      expect(svg, file).toContain(`d="${MARK.white}"`);
      expect(svg, file).toContain(`d="${MARK.eye}"`);
    }
    expect(read('build', 'icon.svg')).toContain(BRAND_COLORS.eye);
    // nada do emblema antigo (chapéu violeta sobre chip dourado) sobrou
    for (const old of ['#34197f', '#b394ff', '#6c3fe0', '#f5c542', '#170f3a']) {
      expect(read('build', 'icon.svg')).not.toContain(old);
      expect(mark).not.toContain(old);
    }
  });
});

describe('entrega (Fase 6)', () => {
  it('a funcionalidade "entrega" está disponível e diz a verdade sobre a assinatura', () => {
    const delivery = FEATURES.find((f) => f.id === 'delivery');
    expect(delivery?.status).toBe('available');
    expect(delivery?.description).toMatch(/NÃO é assinado/);
    // o que ainda não existe aparece como planejado (nunca como disponível): hoje nada: as Fases 7 a 10 já existem
    expect(FEATURES.filter((f) => f.status === 'planned').map((f) => f.id).sort()).toEqual([]);
  });

  it('docs/instalacao.md diz o número real de scripts PowerShell que vão no pacote (o electron-builder leva todos os *.ps1 de resources/scripts)', () => {
    const doc = read('docs', 'instalacao.md');
    // o documento descreve o instalador JÁ construído: conta os scripts do pacote em release/ (e, sem ele, os do código)
    const built = path.join(ROOT, 'release', 'win-unpacked', 'resources', 'scripts');
    const n = readdirSync(existsSync(built) ? built : path.join(ROOT, 'resources', 'scripts')).filter((f) => f.endsWith('.ps1')).length;
    expect(n).toBeGreaterThan(0);
    expect(doc).toContain(`os ${n} scripts\nPowerShell em \`resources\\scripts\``);
    expect(doc).toContain(`inclusive os ${n} scripts PowerShell`);
  });

  it('docs/instalacao.md cobre instalar, conferir o SHA-256, SmartScreen, atualizar, desinstalar e os dados, sem prometer o que não existe', () => {
    const doc = read('docs', 'instalacao.md');
    for (const topic of ['SHA-256', 'SmartScreen', 'Atualizar', 'Desinstalar', 'Get-FileHash', 'npm run dist', 'não é assinado', 'Teste real', 'build/installer.nsh', 'mago-updater']) expect(doc, topic).toContain(topic);
    // o hash divulgado tem o formato de um SHA-256 (o hash exato depende do arquivo gerado e não é reproduzível)
    expect(doc).toMatch(/^[0-9a-f]{64}$/m);
    // o que o teste real encontrou fica registrado, com o que não foi testado dito de forma explícita
    expect(doc).toMatch(/O que ainda não foi testado/);
    expect(doc).toMatch(/todos os usuários/);
    expect(doc).toMatch(/learn\.microsoft\.com\/en-us\/windows\/security\/operating-system-security\/virus-and-threat-protection\/microsoft-defender-smartscreen/);
    expect(doc).toMatch(/não (tem|faz) atualização automática/i);
    expect(doc).not.toMatch(/\bassinado digitalmente pela\b|\bcertificado válido\b/i);
  });
});
