import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isTrustedUrl } from '../../src/main/security';

const indexFile = path.resolve('dist', 'renderer', 'index.html');

describe('origem confiável do IPC', () => {
  it('empacotado: aceita só o index.html do app', () => {
    const config = { indexFile };
    expect(isTrustedUrl(pathToFileURL(indexFile).href, config)).toBe(true);
    expect(isTrustedUrl(pathToFileURL(indexFile).href + '#/entrar', config)).toBe(true);
    expect(isTrustedUrl(pathToFileURL(path.resolve('dist', 'renderer', 'outro.html')).href, config)).toBe(false);
    expect(isTrustedUrl(pathToFileURL(path.resolve('C:\\Windows\\win.ini')).href, config)).toBe(false);
  });

  it('empacotado: recusa http(s), data:, javascript: e lixo', () => {
    const config = { indexFile };
    for (const url of ['https://exemplo.com', 'http://localhost:5173/', 'data:text/html,x', 'javascript:alert(1)', '', 'não é url']) {
      expect(isTrustedUrl(url, config), url).toBe(false);
    }
    expect(isTrustedUrl(undefined, config)).toBe(false);
  });

  it('desenvolvimento: aceita só a origem do servidor do Vite', () => {
    const config = { indexFile, devUrl: 'http://localhost:5173/' };
    expect(isTrustedUrl('http://localhost:5173/#/app', config)).toBe(true);
    expect(isTrustedUrl('http://localhost:5174/', config)).toBe(false);
    expect(isTrustedUrl('http://evil.example/', config)).toBe(false);
    expect(isTrustedUrl(pathToFileURL(indexFile).href, config)).toBe(false);
  });
});
