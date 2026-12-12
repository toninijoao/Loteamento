/**
 * Perfil de qualidade, decidido uma vez ao carregar a página (briefing, §7):
 *  - `high`: desktop — pós-processamento completo, sombras 4k, satélite 4096 px;
 *  - `lite`: celular / tela pequena / GPU fraca — sem pós-processamento,
 *    sombras 2k, reflexo da água em meia resolução, satélite 2048 px.
 * Durante a visita, o PerformanceMonitor (three/Experience.tsx) ainda pode
 * baixar a resolução de render e desligar o pós se o FPS cair.
 */
export type Tier = 'high' | 'lite'

function detectTier(): Tier {
  if (typeof window === 'undefined') return 'high'
  if (window.matchMedia('(max-width: 720px), (pointer: coarse)').matches) return 'lite'
  // poucos núcleos ou pouca memória (Chrome expõe deviceMemory): trata como aparelho modesto
  const nav = navigator as Navigator & { deviceMemory?: number }
  if ((nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4) return 'lite'
  return 'high'
}

export const TIER: Tier = detectTier()
export const LITE = TIER === 'lite'

export const QUALITY = LITE
  ? { dpr: [1, 1.5] as [number, number], shadowMap: 2048, waterRes: 256, satellite: '2k' as const, post: false }
  : // pós-processamento desligado também no desktop: o grading/tilt-shift deixava a cena
    // esbranquiçada e, na maioria das máquinas, o monitor de FPS o desligava após ~10 s,
    // mudando as cores no meio da visita. Sem ele as cores ficam vivas desde o início.
    { dpr: [1, 1.75] as [number, number], shadowMap: 4096, waterRes: 512, satellite: '4k' as const, post: false }

/** quem pediu menos movimento no sistema também ganha voos de câmera mais curtos */
export const REDUCED_MOTION = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
