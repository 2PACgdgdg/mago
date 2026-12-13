import type { RuleDefinition } from '../types';
import { ev, pass } from '../helpers';
import { draft } from './draft';

/**
 * Papel de parede do Mago: a última alteração da otimização (a ação tem `runLast`). Não é desempenho e o texto diz isso.
 * Aparece em todos os perfis e níveis; como toda automática, só roda se a pessoa deixar marcada.
 */
export const personalizeWallpaper: RuleDefinition = {
  id: 'personalize.mago-wallpaper',
  title: 'Papel de parede do Mago',
  area: 'sistema',
  level: 'basic',
  goals: 'all',
  evaluate({ scan }) {
    return [
      {
        kind: 'recommend',
        draft: draft({
          category: 'automatic',
          priority: 'low',
          title: 'Aplicar o papel de parede do Mago',
          component: 'Área de trabalho do Windows',
          what: 'Trocar o papel de parede de todos os monitores pela arte do Mago, preenchendo a tela. Roda por último, depois das otimizações.',
          why: 'É a marca do Mago no fim da otimização: um sinal visível de que o PC passou por ela.',
          benefit: 'Nenhum ganho de desempenho: é só visual.',
          risks: 'Troca o seu papel de parede atual. O Desfazer devolve o de antes.',
          restart: 'no',
          reversible: 'yes',
          revert: 'O Mago guarda o papel de parede e a posição de antes e devolve no Desfazer (Histórico). Também dá para trocar em Configurações > Personalização > Tela de fundo.',
          evidence: [ev('Windows', scan.os.name)],
          compat: [pass('Windows 8 ou mais novo', 'A interface IDesktopWallpaper existe desde o Windows 8.')],
          sources: ['msDesktopWallpaper'],
          action: { id: 'personalize.mago-wallpaper', executable: false }
        })
      }
    ];
  }
};
