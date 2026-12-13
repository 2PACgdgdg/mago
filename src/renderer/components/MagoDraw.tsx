import { useId, useLayoutEffect, useRef } from 'react';
import gsap from 'gsap';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { BRAND_COLORS, MARK } from '@shared/brand-mark';

gsap.registerPlugin(DrawSVGPlugin);

/**
 * O momento da marca (GSAP): o mago se desenha traço a traço, o traço vira o preenchimento e o olho acende.
 * Toca uma vez, quando a tela de entrada abre. Com "reduzir movimento" no Windows, aparece pronto, sem animação.
 */
export function MagoDraw({ className = 'mago-draw' }: { className?: string }) {
  const root = useRef<SVGSVGElement>(null);
  const id = useId().replaceAll(':', '');

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap
          .timeline({ defaults: { ease: 'power2.inOut' }, delay: 0.15 })
          .set('.md-fill', { opacity: 0 })
          .set('.md-eye', { opacity: 0, scale: 0.4, transformOrigin: '50% 50%' })
          .set('.md-glow', { opacity: 0, scale: 0.6, transformOrigin: '50% 50%' })
          .fromTo('.md-line', { drawSVG: '0%', opacity: 1 }, { drawSVG: '100%', duration: 1.7 })
          .to('.md-fill', { opacity: 1, duration: 0.55, ease: 'power1.out' }, '-=0.3')
          .to('.md-line', { opacity: 0, duration: 0.45, ease: 'power1.out' }, '<')
          .to('.md-eye', { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(3)' }, '-=0.15')
          .to('.md-glow', { opacity: 1, scale: 1, duration: 0.8, ease: 'power2.out' }, '<');
      });
      mm.add('(prefers-reduced-motion: reduce)', () => {
        gsap.set('.md-line', { opacity: 0 });
      });
    }, el);
    return () => ctx.revert();
  }, []);

  return (
    <svg ref={root} className={className} viewBox={MARK.viewBox} aria-hidden="true" focusable="false" overflow="visible">
      <defs>
        <radialGradient id={`${id}-g`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ff1e1e" stopOpacity="0.8" />
          <stop offset="0.5" stopColor="#c00000" stopOpacity="0.25" />
          <stop offset="1" stopColor="#800000" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse className="md-glow" cx={MARK.glow.cx} cy={MARK.glow.cy} rx={MARK.glow.rx * 1.6} ry={MARK.glow.ry * 1.6} fill={`url(#${id}-g)`} />
      <path className="md-fill" d={MARK.white} fill="currentColor" fillRule="evenodd" />
      <path className="md-line" d={MARK.white} fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" opacity="0" />
      <path className="md-eye" d={MARK.eye} fill={BRAND_COLORS.eye} />
    </svg>
  );
}
