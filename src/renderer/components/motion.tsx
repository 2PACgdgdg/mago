import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { animate, motion, useReducedMotion, type Variants } from 'motion/react';

/**
 * Movimento do app (Motion). Regra: só o que RESPONDE a uma ação da pessoa anima (abrir uma lista, confirmar algo, um resultado
 * que chegou). Tudo respeita "reduzir movimento" do Windows (MotionConfig no AppLayout + useReducedMotion aqui).
 */

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** Número que conta até o novo valor quando ele muda (ex.: memória liberada). O texto final é sempre o exato. */
export function CountUp({ value, format, className = 'num' }: { value: number; format: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fmt = useRef(format);
  fmt.current = format;
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) {
      el.textContent = fmt.current(value);
      return;
    }
    const controls = animate(0, value, {
      duration: 0.9,
      ease: EASE_OUT,
      onUpdate: (v) => {
        el.textContent = fmt.current(v);
      },
      onComplete: () => {
        el.textContent = fmt.current(value);
      }
    });
    return () => controls.stop();
  }, [value, reduce]);
  // O número que conta fica escondido do leitor de tela (senão cada quadro seria anunciado numa região aria-live); ele lê só o valor final.
  return (
    <span className={className}>
      <span ref={ref} aria-hidden="true">
        {format(value)}
      </span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

const listVariants: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.03 } } };
const itemVariants: Variants = { hidden: { opacity: 0, y: 6 }, show: { opacity: 1, y: 0, transition: { duration: 0.22, ease: EASE_OUT } } };

/** Lista que entra em cascata curta na primeira vez que aparece. */
export function RevealList({ children, className, as = 'ul', ...rest }: { children: ReactNode; className?: string; as?: 'ul' | 'div'; 'data-testid'?: string }) {
  const Tag = as === 'div' ? motion.div : motion.ul;
  return (
    <Tag className={className} variants={listVariants} initial="hidden" animate="show" {...rest}>
      {children}
    </Tag>
  );
}

export function RevealItem({ children, className, as = 'li', ...rest }: { children: ReactNode; className?: string; as?: 'li' | 'div'; 'data-testid'?: string; 'data-id'?: string; 'data-status'?: string }) {
  const Tag = as === 'div' ? motion.div : motion.li;
  return (
    <Tag className={className} variants={itemVariants} {...rest}>
      {children}
    </Tag>
  );
}

/** Abas segmentadas: o realce desliza para a aba escolhida (layoutId), mostrando de onde a pessoa veio. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  id
}: {
  value: T;
  options: ReadonlyArray<{ id: T; label: string; count?: number | null }>;
  onChange: (id: T) => void;
  label: string;
  id: string;
}) {
  // Padrão de abas do WAI-ARIA: só a aba ativa entra no Tab; as setas, Home e End trocam de aba e levam o foco junto.
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = options.findIndex((o) => o.id === value);
    const last = options.length - 1;
    const next = e.key === 'ArrowRight' ? (i + 1) % options.length : e.key === 'ArrowLeft' ? (i - 1 + options.length) % options.length : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next]!.id);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="seg" role="tablist" aria-label={label}>
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="tab"
            id={`${id}-tab-${o.id}`}
            aria-selected={active}
            aria-controls={`${id}-panel`}
            tabIndex={active ? 0 : -1}
            className={`seg-tab${active ? ' active' : ''}`}
            onClick={() => onChange(o.id)}
            onKeyDown={onKeyDown}
            data-testid={`${id}-tab-${o.id}`}
          >
            {active ? <motion.span className="seg-bg" layoutId={`${id}-seg`} transition={{ type: 'spring', stiffness: 520, damping: 40, mass: 0.7 }} aria-hidden="true" /> : null}
            <span className="seg-label">{o.label}</span>
            {o.count != null ? <span className="seg-count num">{o.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
