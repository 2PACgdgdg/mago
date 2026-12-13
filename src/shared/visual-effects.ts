/**
 * Os seis efeitos visuais que o Mago sabe ler e desligar (ampliação da otimização, etapa 3). Cada um tem a leitura e a gravação
 * documentadas pela Microsoft em SystemParametersInfo (e ANIMATIONINFO, no caso da animação de minimizar e restaurar), e a leitura
 * da análise usa a classe System.Windows.Forms.SystemInformation, que expõe os mesmos valores (menos a animação de minimizar e restaurar,
 * lida do registro MinAnimate porque a propriedade do .NET respondeu "desligada" com ela ligada). Nada mais do que isto: a opção
 * "Adjust for best performance" da Microsoft muda mais coisas e fica como alternativa manual.
 */
export const VISUAL_EFFECTS = [
  { id: 'minimizeRestore', label: 'Animação ao minimizar e restaurar janelas' },
  { id: 'menu', label: 'Animação dos menus' },
  { id: 'tooltip', label: 'Animação das dicas (tooltips)' },
  { id: 'comboBox', label: 'Efeito ao abrir as listas suspensas' },
  { id: 'listBox', label: 'Rolagem suave das listas' },
  { id: 'selectionFade', label: 'Esmaecimento do item escolhido em um menu' }
] as const;

export type VisualEffectId = (typeof VISUAL_EFFECTS)[number]['id'];
export const VISUAL_EFFECT_IDS: readonly VisualEffectId[] = VISUAL_EFFECTS.map((e) => e.id);

export const visualEffectLabel = (id: string): string => VISUAL_EFFECTS.find((e) => e.id === id)?.label ?? id;

/** "a,b,c" só com ids conhecidos, sem repetir: é o formato de -Disable e -Restore do script. */
export const VISUAL_LIST_PATTERN = /^(minimizeRestore|menu|tooltip|comboBox|listBox|selectionFade)(,(minimizeRestore|menu|tooltip|comboBox|listBox|selectionFade))*$/;

export function parseVisualList(text: unknown): VisualEffectId[] | null {
  if (typeof text !== 'string' || !VISUAL_LIST_PATTERN.test(text)) return null;
  const ids = text.split(',') as VisualEffectId[];
  return new Set(ids).size === ids.length ? ids : null;
}
