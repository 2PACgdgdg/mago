import type { ExtremeFacts } from '@shared/extreme-recipe';

/** Lê o `state` devolvido pelo extreme-facts.ps1. Qualquer campo ilegível vira "não lido" (null ou lista vazia). */
export function parseFacts(state: unknown): ExtremeFacts | null {
  if (typeof state !== 'object' || state === null) return null;
  const s = state as Record<string, unknown>;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const bool = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
  const names = (v: unknown): string[] =>
    (Array.isArray(v) ? v : [])
      .filter((x): x is string => typeof x === 'string')
      .map((x) => x.trim().slice(0, 60))
      .filter((x) => x.length > 0)
      .slice(0, 12);
  const build = num(s['build']);
  return {
    build: build !== null && Number.isInteger(build) && build > 0 ? build : null,
    portable: bool(s['portable']),
    ramGB: num(s['ramGB']),
    nvidia: bool(s['nvidia']),
    monitors: num(s['monitors']),
    otherBrowsers: names(s['otherBrowsers']),
    oneDriveSignedIn: bool(s['oneDriveSignedIn']),
    xboxInUse: bool(s['xboxInUse']),
    teamsInUse: bool(s['teamsInUse']),
    otherAntivirus: names(s['otherAntivirus']),
    rebootPending: bool(s['rebootPending'])
  };
}
