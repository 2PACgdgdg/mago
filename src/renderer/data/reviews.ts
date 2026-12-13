/**
 * Avaliações REAIS de usuários. Fica vazia de propósito: não existem avaliações
 * ainda, e o projeto não inventa depoimentos nem números de usuários.
 * Quando houver avaliações verdadeiras (com autorização de quem as escreveu),
 * basta adicioná-las aqui que a página de apresentação passa a exibi-las.
 */
export interface Review {
  id: string;
  author: string;
  /** Nota de 1 a 5. */
  rating: 1 | 2 | 3 | 4 | 5;
  text: string;
  /** Data da avaliação, no formato AAAA-MM-DD. */
  date: string;
}

export const REVIEWS: readonly Review[] = [];
