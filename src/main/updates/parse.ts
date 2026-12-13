import { z } from 'zod';
import type { UpdatePolicies, WindowsLocalState, WindowsUpdateItem } from '@shared/updates';

/** A resposta de um script não tem o formato esperado. */
export class UpdatesFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpdatesFormatError';
  }
}

const intOrNull = z.number().int().nullable();
const clean = (text: string, max = 200): string => {
  const flat = text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

const localSchema = z.object({
  errors: z.array(z.object({ section: z.string(), message: z.string() })).default([]),
  displayVersion: z.string().nullish(),
  build: z.string().nullish(),
  ubr: intOrNull.nullish(),
  installedUpdates: z
    .array(z.object({ hotfixId: z.string(), installedOn: z.string().nullable(), description: z.string() }))
    .default([]),
  services: z.array(z.object({ name: z.string(), status: z.string(), startType: z.string() })).default([]),
  policies: z.object({
    excludeDrivers: intOrNull,
    noAutoUpdate: intOrNull,
    auOptions: intOrNull,
    useWuServer: intOrNull,
    wsusConfigured: z.boolean()
  })
});

/** O estado local do Windows Update (collect-updates.ps1), com datas em milissegundos. */
export function parseLocalState(json: unknown): { state: WindowsLocalState; errors: string[] } {
  const parsed = localSchema.safeParse(json);
  if (!parsed.success) throw new UpdatesFormatError('A leitura local do Windows Update veio em um formato inesperado.');
  const p = parsed.data;
  const policies: UpdatePolicies = { ...p.policies };
  return {
    state: {
      displayVersion: p.displayVersion ? clean(p.displayVersion, 40) : null,
      build: p.build ? clean(p.build, 20) : null,
      ubr: p.ubr ?? null,
      installedUpdates: p.installedUpdates.slice(0, 10).map((u) => {
        const at = u.installedOn ? Date.parse(u.installedOn) : NaN;
        return { hotfixId: clean(u.hotfixId, 20), installedAt: Number.isFinite(at) ? at : null, description: clean(u.description, 60) };
      }),
      services: p.services.map((s) => ({ name: clean(s.name, 30), status: clean(s.status, 30), startType: clean(s.startType, 30) })),
      policies
    },
    errors: p.errors.map((e) => `${clean(e.section, 30)}: ${clean(e.message, 120)}`)
  };
}

const wuaSchema = z.object({
  ok: z.boolean(),
  error: z.string().nullish(),
  hresult: z.string().nullish(),
  resultCode: z.number().int().nullish(),
  updates: z
    .array(
      z.object({
        title: z.string(),
        kb: z.array(z.string()).default([]),
        type: z.number().int(),
        categories: z.array(z.string()).default([]),
        sizeBytes: z.number().finite().nullish(),
        downloaded: z.boolean().default(false),
        rebootRequired: z.boolean().nullish(),
        driver: z
          .object({
            class: z.string().nullish(),
            manufacturer: z.string().nullish(),
            provider: z.string().nullish(),
            versionDate: z.string().nullish()
          })
          .nullish()
      })
    )
    .default([])
});

export interface WuaParsed {
  ok: boolean;
  error: string | null;
  hresult: string | null;
  resultCode: number | null;
  items: WindowsUpdateItem[];
}

/** O resultado da busca (collect-windows-update.ps1). Só metadados; tipo 1 = software, 2 = driver (IUpdate.Type). */
export function parseWindowsUpdate(json: unknown): WuaParsed {
  const parsed = wuaSchema.safeParse(json);
  if (!parsed.success) throw new UpdatesFormatError('A busca do Windows Update veio em um formato inesperado.');
  const p = parsed.data;
  return {
    ok: p.ok,
    error: p.error ? clean(p.error, 300) : null,
    hresult: p.hresult && /^0x[0-9A-Fa-f]{8}$/.test(p.hresult) ? p.hresult.toUpperCase().replace('0X', '0x') : null,
    resultCode: p.resultCode ?? null,
    items: p.updates.slice(0, 100).map((u) => {
      const date = u.driver?.versionDate ? Date.parse(u.driver.versionDate) : NaN;
      return {
        title: clean(u.title, 200) || 'Sem título',
        kb: u.kb.map((k) => clean(k, 20)).filter((k) => /^\d{5,8}$/.test(k)).slice(0, 5),
        kind: u.type === 2 ? 'driver' : 'software',
        categories: u.categories.map((c) => clean(c, 60)).slice(0, 6),
        sizeMB: u.sizeBytes && u.sizeBytes > 0 ? Math.round((u.sizeBytes / 1048576) * 10) / 10 : null,
        downloaded: u.downloaded,
        rebootRequired: u.rebootRequired ?? null,
        driver:
          u.type === 2 && u.driver
            ? {
                class: u.driver.class ? clean(u.driver.class, 60) : null,
                manufacturer: u.driver.manufacturer ? clean(u.driver.manufacturer, 80) : null,
                provider: u.driver.provider ? clean(u.driver.provider, 80) : null,
                versionDate: Number.isFinite(date) ? date : null
              }
            : null
      } satisfies WindowsUpdateItem;
    })
  };
}
