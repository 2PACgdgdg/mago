import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NetError, OfficialHttp, type FetchInit, type FetchLike } from '../../src/main/net/official-http';
import { FEED_COUNT, PATCH_SOURCES, allowRules, requestUrl } from '../../src/main/patchnotes/sources';

const STEAM = `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=730&count=${FEED_COUNT}&maxlength=0&feeds=steam_community_announcements&format=json`;
const CFX = 'https://forum.cfx.re/c/cfxre-announcements/releases-notes/18.json';

const json = (body: unknown, init: ResponseInit & { type?: string } = {}) =>
  new Response(JSON.stringify(body), { status: init.status ?? 200, headers: { 'content-type': init.type ?? 'application/json; charset=utf-8', ...(init.headers as Record<string, string> | undefined) } });

let calls: Array<{ url: string; init: FetchInit }>;
let responder: (url: string, init: FetchInit) => Promise<Response>;
let clock: number;

const fetchLike: FetchLike = async (url, init) => {
  calls.push({ url, init });
  return responder(url, init);
};
const make = (extra: Partial<ConstructorParameters<typeof OfficialHttp>[0]> = {}) =>
  new OfficialHttp({ fetch: fetchLike, rules: allowRules(), userAgent: 'Mago/9.9.9 (teste)', now: () => clock, ...extra });
const yes = () => true;

beforeEach(() => {
  calls = [];
  clock = 1_000;
  responder = async () => json({ ok: true });
});

describe('lista de endereços permitidos', () => {
  it('só dois servidores: a API de notícias da Steam e o fórum oficial da Cfx.re (nada além disso, sem querer)', () => {
    const hosts = [...new Set(make().allowed().map((a) => a.host))].sort();
    expect(hosts).toEqual(['api.steampowered.com', 'forum.cfx.re']);
    for (const a of make().allowed()) expect(a.purpose.length).toBeGreaterThan(20);
  });

  it('todo endereço que o Mago monta para uma fonte lida por programa passa na lista', () => {
    const http = make();
    const auto = Object.values(PATCH_SOURCES).filter((s) => s.auto);
    expect(auto.length).toBe(4);
    for (const s of auto) expect(http.isAllowed(requestUrl(s)), s.id).toBe(true);
  });

  it('e os que só abrem link (VALORANT, Fortnite, Warzone) NÃO têm endereço para consultar', () => {
    for (const s of Object.values(PATCH_SOURCES).filter((x) => !x.auto)) {
      expect(s.reader, s.id).toBeNull();
      expect(() => requestUrl(s), s.id).toThrow();
    }
  });

  it.each([
    ['http em vez de https', STEAM.replace('https://', 'http://')],
    ['outro servidor', 'https://example.com/ISteamNews/GetNewsForApp/v2/?appid=730'],
    ['servidor com o nome da Steam no começo', STEAM.replace('api.steampowered.com', 'api.steampowered.com.evil.example')],
    ['usuário e senha na URL (truque do @)', STEAM.replace('https://', 'https://api.steampowered.com@evil.example/#')],
    ['credenciais na URL', STEAM.replace('https://', 'https://user:pass@')],
    ['porta diferente', STEAM.replace('api.steampowered.com', 'api.steampowered.com:8443')],
    ['ponto final no nome do servidor', STEAM.replace('api.steampowered.com', 'api.steampowered.com.')],
    ['endereço IP', STEAM.replace('api.steampowered.com', '127.0.0.1')],
    ['fragmento', `${STEAM}#x`],
    ['parâmetro extra', `${STEAM}&key=segredo`],
    ['outro jogo (appid fora da tabela)', STEAM.replace('appid=730', 'appid=570')],
    ['outro feed da Steam (inclui sites de terceiros)', STEAM.replace('steam_community_announcements', 'PlayGround.ru')],
    ['texto completo desligado (maxlength diferente)', STEAM.replace('maxlength=0', 'maxlength=600')],
    ['outro caminho da API', STEAM.replace('/ISteamNews/GetNewsForApp/v2/', '/ISteamUser/GetPlayerSummaries/v2/')],
    ['sem parâmetros', 'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/'],
    ['fórum: outra categoria', 'https://forum.cfx.re/c/cfxre-announcements/18.json'],
    ['fórum: com parâmetro', `${CFX}?page=2`],
    ['fórum: outro endereço do mesmo servidor', 'https://forum.cfx.re/admin/users.json'],
    ['esquema file', 'file:///C:/Windows/win.ini'],
    ['javascript', 'javascript:alert(1)'],
    ['texto que nem é URL', 'isto não é uma URL']
  ])('recusa: %s', async (_name, url) => {
    const http = make();
    expect(http.isAllowed(url)).toBe(false);
    await expect(http.getJson(url, yes)).rejects.toMatchObject({ code: 'blocked' });
    expect(calls).toHaveLength(0); // nada saiu do computador
    expect(http.log()[0]).toMatchObject({ outcome: 'blocked', status: null });
  });

  it('aceita os endereços exatos (e o nome do servidor em maiúsculas, que é o mesmo servidor)', () => {
    const http = make();
    expect(http.isAllowed(STEAM)).toBe(true);
    expect(http.isAllowed(CFX)).toBe(true);
    expect(http.isAllowed(STEAM.replace('api.steampowered.com', 'API.STEAMPOWERED.COM'))).toBe(true);
    expect(http.isAllowed(STEAM.replace('appid=730', 'appid=1808500'))).toBe(true);
    expect(http.isAllowed(STEAM.replace('appid=730', 'appid=271590'))).toBe(true);
  });
});

describe('o pedido que sai', () => {
  it('é um GET simples: só "Accept" e "User-Agent", sem cookies, sem credenciais, sem seguir redirecionamentos sozinho', async () => {
    const http = make();
    await http.getJson(STEAM, yes);
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0]!;
    expect(url).toBe(STEAM);
    expect(init.method).toBe('GET');
    expect(init.redirect).toBe('manual');
    expect(init.credentials).toBe('omit');
    expect(Object.keys(init.headers).sort()).toEqual(['Accept', 'User-Agent']);
    expect(init.headers['User-Agent']).toBe('Mago/9.9.9 (teste)');
    expect(JSON.stringify(init.headers)).not.toMatch(/cookie|authorization|referer|x-/i);
  });

  it('devolve o JSON e registra a consulta (endereço, resultado, bytes) — a transparência do que foi feito', async () => {
    responder = async () => json({ a: 1 });
    const http = make();
    expect(await http.getJson(CFX, yes)).toEqual({ a: 1 });
    expect(http.log()).toEqual([{ at: 1_000, kind: 'http', url: CFX, outcome: 'ok', status: 200, bytes: 7, error: null }]);
  });

  it('o registro guarda só as 50 consultas mais recentes, da mais nova para a mais antiga', async () => {
    const http = make();
    for (let i = 0; i < 55; i++) {
      clock = i;
      await http.getJson(CFX, yes);
    }
    const log = http.log();
    expect(log).toHaveLength(50);
    expect(log[0]!.at).toBe(54);
    expect(log.at(-1)!.at).toBe(5);
  });
});

describe('a permissão da pessoa', () => {
  it('desligada: NENHUM pedido sai e nada entra no registro (a consulta nem foi tentada)', async () => {
    const http = make();
    await expect(http.getJson(STEAM, () => false)).rejects.toMatchObject({ code: 'consent' });
    expect(calls).toHaveLength(0);
    expect(http.log()).toEqual([]);
  });

  it('é conferida imediatamente antes de CADA pedido: revogada no meio de um redirecionamento, o segundo pedido não sai', async () => {
    let allowed = true;
    responder = async (url) => {
      if (url === CFX) {
        allowed = false; // a pessoa desligou a chave enquanto a primeira resposta chegava
        return new Response(null, { status: 302, headers: { location: `${CFX}` } });
      }
      return json({});
    };
    const http = make();
    await expect(http.getJson(CFX, () => allowed)).rejects.toMatchObject({ code: 'consent' });
    expect(calls).toHaveLength(1);
  });
});

describe('redirecionamentos', () => {
  it('só segue se o destino também está na lista', async () => {
    responder = async (url) => (url === CFX ? new Response(null, { status: 301, headers: { location: STEAM } }) : json({ chegou: true }));
    expect(await make().getJson(CFX, yes)).toEqual({ chegou: true });
    expect(calls.map((c) => c.url)).toEqual([CFX, STEAM]);
  });

  it.each([
    ['outro servidor', 'https://evil.example/roubo.json'],
    ['esquema http', 'http://forum.cfx.re/c/cfxre-announcements/releases-notes/18.json'],
    ['caminho relativo para fora da lista', '/admin/users.json']
  ])('recusa seguir o redirecionamento para %s, sem fazer o pedido', async (_name, location) => {
    responder = async () => new Response(null, { status: 302, headers: { location } });
    const http = make();
    await expect(http.getJson(CFX, yes)).rejects.toMatchObject({ code: 'blocked' });
    expect(calls).toHaveLength(1);
    expect(http.log().some((e) => e.outcome === 'blocked')).toBe(true);
  });

  it('um redirecionamento sem destino, ou em círculo, termina com erro (no máximo 2 saltos)', async () => {
    responder = async () => new Response(null, { status: 302 });
    await expect(make().getJson(CFX, yes)).rejects.toMatchObject({ code: 'http' });
    calls = [];
    responder = async () => new Response(null, { status: 302, headers: { location: CFX } });
    await expect(make().getJson(CFX, yes)).rejects.toMatchObject({ code: 'http' });
    expect(calls).toHaveLength(3);
  });
});

describe('respostas que o Mago não aceita', () => {
  it.each([
    [403, /recusou a consulta \(403\).*não tenta contornar bloqueios/],
    [429, /pediu menos consultas \(429\)/],
    [500, /erro 500/],
    [404, /erro 404/]
  ])('status %i vira um erro explicado, nunca dado', async (status, message) => {
    responder = async () => new Response('x', { status });
    const http = make();
    const error = await http.getJson(CFX, yes).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetError);
    expect((error as NetError).message).toMatch(message);
    expect(http.log()[0]).toMatchObject({ outcome: 'error', status });
  });

  it('só JSON: uma página HTML com status 200 é recusada', async () => {
    responder = async () => new Response('<html>oi</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    await expect(make().getJson(CFX, yes)).rejects.toMatchObject({ code: 'type' });
  });

  it('JSON inválido é recusado', async () => {
    responder = async () => new Response('{"quebrado":', { status: 200, headers: { 'content-type': 'application/json' } });
    await expect(make().getJson(CFX, yes)).rejects.toMatchObject({ code: 'parse' });
  });

  it('resposta maior que o limite é descartada: pelo tamanho declarado (sem ler) e pelo que realmente chega', async () => {
    responder = async () => json({ a: 'x'.repeat(2000) }, { headers: { 'content-length': '999999' } });
    await expect(make({ maxBytes: 1000 }).getJson(CFX, yes)).rejects.toMatchObject({ code: 'size' });

    // sem content-length: o limite vale pelos bytes lidos
    responder = async () => json({ a: 'x'.repeat(5000) });
    await expect(make({ maxBytes: 1000 }).getJson(CFX, yes)).rejects.toMatchObject({ code: 'size' });
  });

  it('uma resposta sem fim é interrompida no limite, sem ler tudo', async () => {
    let produced = 0;
    responder = async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            produced += 100;
            controller.enqueue(new TextEncoder().encode('x'.repeat(100)));
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    await expect(make({ maxBytes: 1000 }).getJson(CFX, yes)).rejects.toMatchObject({ code: 'size' });
    expect(produced).toBeLessThan(5000);
  });

  it('a fonte que não responde é cortada no prazo', async () => {
    responder = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('abortado')));
      });
    const http = make({ timeoutMs: 40 });
    await expect(http.getJson(CFX, yes)).rejects.toMatchObject({ code: 'timeout' });
    expect(http.log()[0]).toMatchObject({ outcome: 'error' });
  });

  it('falha de rede (sem internet) vira mensagem clara, sem vazar detalhes internos', async () => {
    responder = async () => {
      throw new Error('getaddrinfo ENOTFOUND forum.cfx.re\n    at stack interna...');
    };
    const error = (await make().getJson(CFX, yes).catch((e: unknown) => e)) as NetError;
    expect(error.code).toBe('network');
    expect(error.message).toMatch(/sem internet ou bloqueio de rede/);
    expect(error.message).not.toMatch(/stack interna|\n/);
  });

  it('um erro inesperado do cliente de rede também vira um erro seguro', async () => {
    const spy = vi.fn(() => {
      throw 'string solta';
    });
    const error = (await new OfficialHttp({ fetch: spy as unknown as FetchLike, rules: allowRules(), userAgent: 'x' }).getJson(CFX, yes).catch((e: unknown) => e)) as NetError;
    expect(error).toBeInstanceOf(NetError);
  });
});
