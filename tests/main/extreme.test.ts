import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  EXTREME_CONFIRM_PHRASE,
  EXTREME_DOWNLOADS,
  EXTREME_PHASES,
  EXTREME_TWEAKS,
  EXTREME_WARNINGS,
  PLAYBOOK_PASSWORD,
  REVIOS_OPTIONS,
  REVIOS_OPTION_NAMES,
  getDownload
} from '../../src/shared/extreme';
import { DownloadError, downloadPinned, isAllowedUrl, type DownloadResponse } from '../../src/main/extreme/download';
import { ameCliArgs, ameCliPath, anyToggleOn, buildAmePlan, DEFENDER_TOGGLES, unpackPlaybookArgs, unzipCliArgs } from '../../src/main/extreme/amelioration';
import { encodeValues, isApplied, parseTweakValues, TWEAK_APPLIED, TWEAK_IDS, tweakApplyArgs, tweakRevertArgs, tweakUndoData, verifyTweakApplied, verifyTweakReverted } from '../../src/main/extreme/tweaks';

const tmpDirs: string[] = [];
const freshDir = (): string => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'mago-extreme-test-'));
  tmpDirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of tmpDirs) rmSync(d, { recursive: true, force: true });
});

const streamOf = (buf: Buffer): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(buf));
      controller.close();
    }
  });

const okResponse = (buf: Buffer): DownloadResponse => ({
  status: 200,
  headers: { get: (n) => (n.toLowerCase() === 'content-length' ? String(buf.length) : null) },
  body: streamOf(buf)
});

const deps = { fetch: async () => okResponse(Buffer.alloc(0)), userAgent: 'Mago-test' };

describe('manifesto do Modo Extremo', () => {
  it('cada download tem url https de um host permitido, hash de 64 hex e tamanho positivo', () => {
    // 26.04: playbook + AME + 7za; 26.10: código-fonte da tag + Revision Tool (+ AME e 7za, comuns)
    expect(EXTREME_DOWNLOADS.map((d) => d.id)).toEqual(['ame-cli', 'revios-playbook', 'sevenzip', 'revios-source', 'revision-tool']);
    for (const d of EXTREME_DOWNLOADS) {
      // tudo vem do GitHub oficial (nada de sites de hospedagem de terceiros)
      for (const h of d.allowedHosts) expect(h, d.id).toMatch(/(^|\.)github(usercontent)?\.com$/);
      expect(d.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(d.sizeBytes).toBeGreaterThan(0);
      expect(d.allowedHosts.length).toBeGreaterThan(0);
      const url = new URL(d.url);
      expect(url.protocol).toBe('https:');
      expect(d.allowedHosts).toContain(url.hostname.toLowerCase());
    }
  });

  it('a selecao do ReviOS tem as 15 opcoes do Mago Tweaks, incluindo remover o Defender', () => {
    expect(REVIOS_OPTIONS.length).toBe(15);
    expect(REVIOS_OPTION_NAMES).toEqual(REVIOS_OPTIONS.map((o) => o.name));
    expect(REVIOS_OPTION_NAMES).toContain('disable-defender');
    expect(REVIOS_OPTION_NAMES).toContain('remove-appx-xbox');
    // nenhuma opcao de navegador (o Mago Tweaks escolheu "None")
    expect(REVIOS_OPTION_NAMES.some((n) => n.startsWith('browser-'))).toBe(false);
    expect(REVIOS_OPTIONS.find((o) => o.name === 'disable-defender')?.weakensSecurity).toBe(true);
  });

  it('a lista de ajustes extras tem os seis ids esperados, com a limpeza marcada como irreversivel', () => {
    const ids = EXTREME_TWEAKS.map((t) => t.id);
    expect(ids).toEqual(['gpu-lock-pstate', 'cpu-mitigations-off', 'uac-off', 'mpo-off', 'paging-executive-off', 'clean-caches']);
    expect(EXTREME_TWEAKS.find((t) => t.id === 'clean-caches')?.reversible).toBe(false);
    for (const t of EXTREME_TWEAKS.filter((x) => x.id !== 'clean-caches')) expect(t.reversible).toBe(true);
  });

  it('tem avisos de risco, fases e a frase de confirmacao', () => {
    expect(EXTREME_WARNINGS.length).toBeGreaterThanOrEqual(5);
    expect(EXTREME_WARNINGS.join(' ')).toMatch(/antiv[ií]rus/i);
    expect(EXTREME_PHASES.length).toBeGreaterThan(5);
    expect(EXTREME_CONFIRM_PHRASE.length).toBeGreaterThan(0);
    expect(PLAYBOOK_PASSWORD).toBe('malte');
    expect(getDownload('revios-playbook').fileName).toBe('Revi-PB-26.04.apbx');
  });
});

describe('isAllowedUrl', () => {
  it('aceita https de host da lista e recusa o resto', () => {
    expect(isAllowedUrl('https://github.com/x', ['github.com'])).toBe(true);
    expect(isAllowedUrl('http://github.com/x', ['github.com'])).toBe(false);
    expect(isAllowedUrl('https://evil.com/x', ['github.com'])).toBe(false);
    expect(isAllowedUrl('https://user:pw@github.com/x', ['github.com'])).toBe(false);
    expect(isAllowedUrl('not a url', ['github.com'])).toBe(false);
  });
});

describe('downloadPinned', () => {
  const makeSpec = (buf: Buffer, over: Partial<ReturnType<typeof getDownload>> = {}) => ({
    id: 'sevenzip' as const,
    fileName: 'thing.bin',
    url: 'https://github.com/x',
    allowedHosts: ['github.com', 'objects.githubusercontent.com'],
    sha256: createHash('sha256').update(buf).digest('hex'),
    sizeBytes: buf.length,
    note: 'teste',
    ...over
  });

  it('baixa, confere tamanho e hash e grava o arquivo', async () => {
    const buf = Buffer.from('conteudo oficial do arquivo fixado');
    const dir = freshDir();
    const out = await downloadPinned(makeSpec(buf), dir, { fetch: async () => okResponse(buf), userAgent: 'Mago-test' });
    expect(out.bytes).toBe(buf.length);
    expect(out.sha256).toBe(createHash('sha256').update(buf).digest('hex'));
    expect(readFileSync(out.path)).toEqual(buf);
  });

  it('recusa e apaga o parcial quando o hash nao bate', async () => {
    const buf = Buffer.from('conteudo trocado');
    const dir = freshDir();
    const spec = makeSpec(buf, { sha256: 'a'.repeat(64) });
    await expect(downloadPinned(spec, dir, { fetch: async () => okResponse(buf), userAgent: 'Mago-test' })).rejects.toMatchObject({ code: 'hash' });
    expect(() => readFileSync(path.join(dir, 'thing.bin'))).toThrow();
  });

  it('recusa quando o tamanho real nao bate com o fixado', async () => {
    const buf = Buffer.from('curto');
    const dir = freshDir();
    const spec = makeSpec(buf, { sizeBytes: buf.length + 10 });
    await expect(downloadPinned(spec, dir, { fetch: async () => okResponse(buf), userAgent: 'Mago-test' })).rejects.toMatchObject({ code: 'size' });
  });

  it('para de baixar se passar do tamanho fixado', async () => {
    const buf = Buffer.from('conteudo bem maior que o anunciado');
    const dir = freshDir();
    const spec = makeSpec(buf, { sizeBytes: 4 });
    await expect(downloadPinned(spec, dir, { fetch: async () => okResponse(buf), userAgent: 'Mago-test' })).rejects.toMatchObject({ code: 'size' });
  });

  it('segue redirecionamento para host da lista, mas recusa para fora dela', async () => {
    const buf = Buffer.from('ok apos redirecionar');
    const dir = freshDir();
    const spec = makeSpec(buf);
    const redirectTo = (loc: string): DownloadResponse => ({ status: 302, headers: { get: (n) => (n.toLowerCase() === 'location' ? loc : null) }, body: null });

    let hop = 0;
    const okFetch = async () => (hop++ === 0 ? redirectTo('https://objects.githubusercontent.com/blob') : okResponse(buf));
    const out = await downloadPinned(spec, dir, { fetch: okFetch, userAgent: 'Mago-test' });
    expect(out.bytes).toBe(buf.length);

    await expect(downloadPinned(spec, freshDir(), { fetch: async () => redirectTo('https://evil.com/blob'), userAgent: 'Mago-test' })).rejects.toMatchObject({ code: 'blocked' });
  });

  it('recusa um endereco fora da lista antes de qualquer pedido', async () => {
    const spec = makeSpec(Buffer.from('x'), { url: 'https://evil.com/x' });
    await expect(downloadPinned(spec, freshDir(), deps)).rejects.toBeInstanceOf(DownloadError);
  });
});

describe('montadores do ReviOS (amelioration)', () => {
  it('monta os argumentos do 7za e do AME CLI', () => {
    expect(unzipCliArgs('C:\\d\\cli.zip', 'C:\\w\\cli')).toEqual(['x', 'C:\\d\\cli.zip', '-oC:\\w\\cli', '-y']);
    const unpack = unpackPlaybookArgs('C:\\d\\p.apbx', 'C:\\w\\pb');
    expect(unpack).toContain('-pmalte');
    expect(unpack).toContain('-aoa');
    const args = ameCliArgs('C:\\w\\pb');
    expect(args[0]).toBe('C:\\w\\pb');
    expect(args.slice(1)).toEqual([...REVIOS_OPTION_NAMES]);
    expect(ameCliPath('C:\\w\\cli')).toMatch(/TrustedUninstaller\.CLI\.exe$/);
  });

  it('as quatro chaves da Seguranca do Windows, com a de adulteracao por ultimo', () => {
    expect(DEFENDER_TOGGLES.map((t) => t.id)).toEqual(['realtime', 'cloud', 'samples', 'tamper']);
    expect(anyToggleOn([{ id: 'realtime', on: false }, { id: 'tamper', on: false }])).toBe(false);
    expect(anyToggleOn([{ id: 'realtime', on: false }, { id: 'tamper', on: true }])).toBe(true);
  });

  it('o plano de trabalho monta os caminhos a partir da pasta de downloads', () => {
    const plan = buildAmePlan({ downloadsDir: 'C:\\dl', workDir: 'C:\\wk', cliZipName: 'CLI-Standalone.zip', apbxName: 'Revi-PB-26.04.apbx', sevenZipName: '7za.exe' });
    expect(plan.cliZip).toBe(path.join('C:\\dl', 'CLI-Standalone.zip'));
    expect(plan.playbookDir).toBe(path.join('C:\\wk', 'playbook'));
    expect(plan.options).toEqual([...REVIOS_OPTION_NAMES]);
  });
});

describe('ajustes de registro (tweaks, protocolo "_")', () => {
  // Estado como o extreme-tweaks.ps1 devolve em "check".
  const stateOf = (vals: Array<{ name: string; present: boolean; value: number | null }>) => ({
    values: vals.map((v) => ({ key: 'HKLM:\\...\\' + v.name, name: v.name, present: v.present, value: v.value }))
  });

  it('todos os ids do registro existem no catalogo de valores aplicados', () => {
    for (const id of TWEAK_IDS) expect(Object.keys(TWEAK_APPLIED[id]).length).toBeGreaterThan(0);
  });

  it('o extreme-tweaks.ps1 espelha a tabela: mesmos ids no ValidateSet e o mesmo nome = valor em cada alvo', () => {
    const ps = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts', 'extreme-tweaks.ps1'), 'utf8');
    const set = /\[ValidateSet\(([^)]*)\)\]\[string\]\$Tweak/.exec(ps)?.[1] ?? '';
    expect(set.split(',').map((s) => s.trim().replace(/'/g, ''))).toEqual([...TWEAK_IDS]);
    for (const id of TWEAK_IDS) {
      for (const [name, value] of Object.entries(TWEAK_APPLIED[id])) {
        expect(ps, `${id}: ${name} = ${value}`).toMatch(new RegExp(`name = '${name}'; apply = ${value} \\}`));
      }
    }
  });

  it('o extreme-tweaks.ps1 devolve a lista de -Expect/-Restore SEM desembrulhar (com um item só, "none" viraria "n" e "0" viraria 48)', () => {
    const ps = readFileSync(path.resolve(import.meta.dirname, '..', '..', 'resources', 'scripts', 'extreme-tweaks.ps1'), 'utf8');
    const fn = /function Read-Encoded[\s\S]*?\n\}/.exec(ps)?.[0] ?? '';
    expect(fn).toMatch(/return , \$parts/);
  });

  it('codifica valores atuais com "_" e "none"', () => {
    const vals = parseTweakValues(stateOf([{ name: 'EnableLUA', present: true, value: 1 }, { name: 'ConsentPromptBehaviorAdmin', present: false, value: null }]));
    expect(vals).not.toBeNull();
    expect(encodeValues(vals!)).toBe('1_none');
  });

  it('reconhece ja aplicado e nao propoe nada', () => {
    const applied = parseTweakValues(stateOf([{ name: 'FeatureSettingsOverride', present: true, value: 3 }, { name: 'FeatureSettingsOverrideMask', present: true, value: 3 }]))!;
    expect(isApplied('cpu-mitigations-off', applied)).toBe(true);
    expect(tweakApplyArgs('cpu-mitigations-off', applied)).toBeNull();
  });

  it('monta apply quando ainda nao esta aplicado, com o -Expect dos valores atuais', () => {
    const notApplied = parseTweakValues(stateOf([{ name: 'FeatureSettingsOverride', present: false, value: null }, { name: 'FeatureSettingsOverrideMask', present: false, value: null }]))!;
    expect(tweakApplyArgs('cpu-mitigations-off', notApplied)).toEqual(['-Mode', 'apply', '-Tweak', 'cpu-mitigations-off', '-Expect', 'none_none']);
  });

  it('guarda o anterior para desfazer e monta o revert', () => {
    const before = parseTweakValues(stateOf([{ name: 'OverlayTestMode', present: false, value: null }]))!;
    const undo = tweakUndoData(before)!;
    expect(undo.restore).toBe('none');
    expect(tweakRevertArgs('mpo-off', undo)).toEqual(['-Mode', 'revert', '-Tweak', 'mpo-off', '-Restore', 'none']);
    expect(tweakRevertArgs('mpo-off', { restore: 'x,y' })).toBeNull();
  });

  it('confere o depois de aplicar e de desfazer', () => {
    const after = parseTweakValues(stateOf([{ name: 'OverlayTestMode', present: true, value: 5 }]))!;
    expect(verifyTweakApplied('mpo-off', after)).toBe(true);
    const reverted = parseTweakValues(stateOf([{ name: 'OverlayTestMode', present: false, value: null }]))!;
    expect(verifyTweakReverted('none', reverted)).toBe(true);
    expect(verifyTweakReverted('5', reverted)).toBe(false);
  });

  it('GPU sem placa NVIDIA (sem alvos) nao propoe nada', () => {
    const empty = parseTweakValues(stateOf([]))!;
    expect(tweakApplyArgs('gpu-lock-pstate', empty)).toBeNull();
    expect(tweakUndoData(empty)).toBeNull();
  });
});

describe('ReviOS 26.10 montado a partir do código-fonte (como o workflow oficial)', () => {
  it('copia src/, põe a versão 26.10 no playbook.conf e no FINALIZE.cmd e coloca o Revision Tool em Executables', async () => {
    const { assembleRevios2610 } = await import('../../src/main/extreme/amelioration');
    const { mkdirSync, writeFileSync, readFileSync: read, existsSync } = await import('node:fs');
    const root = mkdtempSync(path.join(os.tmpdir(), 'mago-revi-'));
    try {
      const src = path.join(root, 'extracted', 'playbook-26.10', 'src');
      mkdirSync(path.join(src, 'Executables'), { recursive: true });
      mkdirSync(path.join(src, 'Configuration'), { recursive: true });
      writeFileSync(path.join(src, 'playbook.conf'), '<Playbook>\r\n    <Version>1.0</Version>\r\n</Playbook>');
      writeFileSync(path.join(src, 'Executables', 'FINALIZE.cmd'), '@echo off\r\nset version=1.0\r\necho ok\r\n');
      writeFileSync(path.join(src, 'Configuration', 'main.yml'), 'title: x');
      const tool = path.join(root, 'RevisionTool-Setup.exe');
      writeFileSync(tool, 'MZ-fake');
      const out = path.join(root, 'work', 'playbook');
      expect(assembleRevios2610(path.join(root, 'extracted'), tool, out)).toEqual({ ok: true });
      expect(read(path.join(out, 'playbook.conf'), 'utf8')).toContain('<Version>26.10</Version>');
      expect(read(path.join(out, 'Executables', 'FINALIZE.cmd'), 'utf8')).toContain('set version=26.10\r\n');
      expect(read(path.join(out, 'Executables', 'RevisionTool-Setup.exe'), 'utf8')).toBe('MZ-fake');
      expect(existsSync(path.join(out, 'Configuration', 'main.yml'))).toBe(true);
      // estrutura inesperada: recusa sem escrever nada
      expect(assembleRevios2610(path.join(root, 'nada'), tool, path.join(root, 'work', 'x')).ok).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
