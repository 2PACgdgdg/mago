import { z } from 'zod';
import type { PatchEntry } from '@shared/patchnotes';

/** A resposta da fonte não tem o formato esperado (o site ou a API pode ter mudado). */
export class FeedFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FeedFormatError';
  }
}

/** Quantas publicações o Mago guarda e mostra por fonte. */
export const MAX_ENTRIES = 6;
const MAX_LINES = 8;
const MAX_LINE_LENGTH = 200;
const MAX_TITLE_LENGTH = 200;

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ', '&hellip;': '…' };
const decode = (text: string): string => text.replace(/&(amp|lt|gt|quot|apos|nbsp|hellip|#39);/g, (m) => ENTITIES[m] ?? m);
const cut = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
// eslint-disable-next-line no-control-regex
const clean = (text: string): string => decode(text).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * O texto das publicações da Steam vem em marcas tipo BBCode (`[p]`, `[list]`, `[*]`, `[url=...]`). Converte nas primeiras
 * linhas de texto simples: itens de lista viram "• item", imagens e vídeos somem, os colchetes escapados (`\[ ... ]`) voltam.
 * Mostra só o começo: o texto completo está na publicação oficial, que o Mago abre a pedido.
 */
export function steamContentsToLines(contents: string, maxLines = MAX_LINES): string[] {
  let t = contents.replace(/\r\n?/g, '\n');
  t = t.replace(/\[img\][\s\S]*?\[\/img\]/gi, '').replace(/\[previewyoutube[^\]]*\][\s\S]*?\[\/previewyoutube\]/gi, '');
  t = t.replace(/\{STEAM_CLAN_IMAGE\}\/[^\s\]]*/g, '');
  t = t.replace(/\[\*\]/g, '\n• ');
  t = t.replace(/\[\/(?:p|h[1-6]|list|olist|\*|quote|table|tr|td|th)\]/gi, '\n');
  t = t.replace(/\[\/?[a-z][a-z0-9]*(?:=[^\]]*)?\]/gi, '');
  t = t.replace(/\\\[/g, '[').replace(/\\\]/g, ']');
  const lines: string[] = [];
  for (const raw of t.split('\n')) {
    const line = clean(raw);
    if (line === '' || line === '•') continue;
    lines.push(cut(line, MAX_LINE_LENGTH));
    if (lines.length >= maxLines) break;
  }
  return lines;
}

const steamSchema = z.object({
  appnews: z.object({
    appid: z.number(),
    newsitems: z.array(
      z.object({
        gid: z.string().regex(/^\d{1,20}$/),
        title: z.string(),
        contents: z.string().optional().default(''),
        date: z.number().finite(),
        feedname: z.string()
      })
    )
  })
});

/** Publicações do desenvolvedor na Steam (`feeds=steam_community_announcements`), da mais recente para a mais antiga. */
export function parseSteamNews(json: unknown, appId: number): PatchEntry[] {
  const parsed = steamSchema.safeParse(json);
  if (!parsed.success) throw new FeedFormatError('A resposta da Steam não tem o formato esperado (a API pode ter mudado).');
  if (parsed.data.appnews.appid !== appId) throw new FeedFormatError('A Steam devolveu notícias de outro jogo; a resposta foi descartada.');
  return parsed.data.appnews.newsitems
    .filter((i) => i.feedname === 'steam_community_announcements')
    .sort((a, b) => b.date - a.date)
    .slice(0, MAX_ENTRIES)
    .map((i) => ({
      id: i.gid,
      title: cut(clean(i.title), MAX_TITLE_LENGTH) || 'Sem título',
      publishedAt: i.date * 1000,
      lines: steamContentsToLines(i.contents),
      url: `https://store.steampowered.com/news/app/${appId}/view/${i.gid}`
    }));
}

const discourseSchema = z.object({
  topic_list: z.object({
    topics: z.array(
      z.object({
        id: z.number().int().positive(),
        title: z.string(),
        slug: z.string(),
        created_at: z.string(),
        pinned: z.boolean().optional(),
        visible: z.boolean().optional(),
        excerpt: z.string().nullish()
      })
    )
  })
});

/** Tópicos de uma categoria do fórum da Cfx.re (Discourse), sem os fixados (que são avisos permanentes da categoria). */
export function parseDiscourseTopics(json: unknown): PatchEntry[] {
  const parsed = discourseSchema.safeParse(json);
  if (!parsed.success) throw new FeedFormatError('A resposta do fórum da Cfx.re não tem o formato esperado (o fórum pode ter mudado).');
  const entries: PatchEntry[] = [];
  for (const t of parsed.data.topic_list.topics) {
    if (t.pinned === true || t.visible === false) continue;
    const published = Date.parse(t.created_at);
    if (!Number.isFinite(published) || !/^[a-z0-9-]{1,200}$/.test(t.slug)) continue;
    const excerpt = t.excerpt ? clean(t.excerpt.replace(/<[^>]*>/g, ' ')) : '';
    entries.push({
      id: String(t.id),
      title: cut(clean(t.title), MAX_TITLE_LENGTH) || 'Sem título',
      publishedAt: published,
      lines: excerpt === '' ? [] : [cut(excerpt, MAX_LINE_LENGTH)],
      url: `https://forum.cfx.re/t/${t.slug}/${t.id}`
    });
  }
  return entries.sort((a, b) => b.publishedAt - a.publishedAt).slice(0, MAX_ENTRIES);
}
