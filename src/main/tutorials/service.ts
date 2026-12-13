import type { RecommendationPlan } from '@shared/recommendations';
import { fail, ok, type Result } from '@shared/result';
import type { ScanResult } from '@shared/scan';
import type { ResolvedTutorial, TutorialList } from '@shared/tutorials';
import { log } from '../log';
import { getTutorial } from './catalog';
import { listTutorials, resolveTutorial } from './resolve';

/** Interface usada pelos handlers de IPC (os testes injetam um falso). Somente leitura. */
export interface TutorialApi {
  list(userId: string): Result<TutorialList>;
  get(userId: string, id: string): Result<ResolvedTutorial>;
}

/**
 * Monta os tutoriais para o computador do usuário: a última análise escolhe a variante certa (fabricante da placa,
 * do processador e da GPU) e o plano atual diz quais recomendações apontam para cada tutorial.
 */
export class TutorialService implements TutorialApi {
  constructor(
    private readonly latestScan: (userId: string) => ScanResult | null,
    private readonly plan: (userId: string) => Result<RecommendationPlan>
  ) {}

  private planOf(userId: string): RecommendationPlan | null {
    const result = this.plan(userId);
    return result.ok ? result.data : null; // sem análise (ou análise antiga), os tutoriais continuam disponíveis
  }

  list(userId: string): Result<TutorialList> {
    try {
      return ok(listTutorials(this.latestScan(userId), this.planOf(userId)));
    } catch (error) {
      log.error('Falha ao listar os tutoriais', error);
      return fail('INTERNAL', 'Não foi possível montar a lista de tutoriais. Tente novamente.');
    }
  }

  get(userId: string, id: string): Result<ResolvedTutorial> {
    const def = getTutorial(id);
    if (!def) return fail('NOT_FOUND', 'Tutorial não encontrado.');
    try {
      return ok(resolveTutorial(def, this.latestScan(userId), this.planOf(userId)));
    } catch (error) {
      log.error('Falha ao montar um tutorial', error);
      return fail('INTERNAL', 'Não foi possível montar o tutorial. Tente novamente.');
    }
  }
}
