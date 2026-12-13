import type { OverclockGuide } from '@shared/overclock';
import type { Preferences, RecommendationPlan } from '@shared/recommendations';
import { fail, ok, type Result } from '@shared/result';
import { SCAN_SCHEMA, type ScanResult } from '@shared/scan';
import { log } from '../log';
import { buildPlan, PlanError } from './engine';
import { buildOverclockGuide } from './overclock';
import type { PrefsRepo } from './prefs-repo';

/** Interface usada pelos handlers de IPC (os testes injetam um falso). */
export interface EngineApi {
  getPreferences(userId: string): Preferences;
  setPreferences(userId: string, prefs: Preferences): Preferences;
  plan(userId: string): Result<RecommendationPlan>;
  /** Overclock e undervolt: avaliação SOMENTE de leitura, só no nível Avançado. Nunca devolve ações. */
  overclockGuide(userId: string): Result<OverclockGuide>;
}

/** Monta o plano de recomendações a partir da última análise salva e das preferências do usuário. */
export class EngineService implements EngineApi {
  constructor(
    private readonly latestScan: (userId: string) => ScanResult | null,
    private readonly prefs: Pick<PrefsRepo, 'get' | 'set'>,
    private readonly now: () => number = Date.now
  ) {}

  getPreferences(userId: string): Preferences {
    return this.prefs.get(userId);
  }

  setPreferences(userId: string, prefs: Preferences): Preferences {
    return this.prefs.set(userId, prefs);
  }

  overclockGuide(userId: string): Result<OverclockGuide> {
    if (this.prefs.get(userId).level !== 'advanced') {
      return fail('LEVEL_REQUIRED', 'O guia de overclock e undervolt só aparece no nível Avançado. Você pode mudar o nível em "Perfil e nível".');
    }
    const scan = this.latestScan(userId);
    if (!scan) return fail('NO_SCAN', 'Ainda não há uma análise do computador. Faça uma análise para avaliar a compatibilidade.');
    if ((scan.schema ?? 1) < SCAN_SCHEMA) {
      return fail('STALE_SCAN', 'A última análise foi feita por uma versão anterior e não tem todos os dados necessários. Faça uma nova análise.');
    }
    try {
      return ok(buildOverclockGuide(scan, this.now()));
    } catch (error) {
      log.error('Falha ao montar o guia de overclock', error);
      return fail('INTERNAL', 'Não foi possível montar o guia. Tente novamente.');
    }
  }

  plan(userId: string): Result<RecommendationPlan> {
    try {
      return ok(buildPlan(this.latestScan(userId), this.prefs.get(userId), undefined, this.now()));
    } catch (error) {
      if (error instanceof PlanError) return fail(error.kind === 'no-scan' ? 'NO_SCAN' : 'STALE_SCAN', error.message);
      log.error('Falha ao montar as recomendações', error);
      return fail('INTERNAL', 'Não foi possível montar as recomendações. Tente novamente.');
    }
  }
}
