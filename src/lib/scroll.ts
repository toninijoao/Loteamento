import { useEffect } from 'react'
import Lenis from 'lenis'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)

/**
 * Estado de scroll compartilhado com a cena 3D (mutável, lido no useFrame —
 * evita re-render do React a cada frame).
 * `progress` vai de 0 a 1 ao longo de toda a página.
 */
export const scrollState = { progress: 0 }

/** Lenis dirigido pelo ticker do GSAP, para o ScrollTrigger e o scroll suave andarem juntos. */
export function useSmoothScroll() {
  useEffect(() => {
    const lenis = new Lenis({ lerp: 0.08, smoothWheel: true })
    lenis.on('scroll', ScrollTrigger.update)
    const tick = (time: number) => lenis.raf(time * 1000)
    gsap.ticker.add(tick)
    gsap.ticker.lagSmoothing(0)

    const st = ScrollTrigger.create({
      trigger: document.documentElement,
      start: 0,
      end: 'max',
      onUpdate: (self) => {
        scrollState.progress = self.progress
      },
    })

    // revelação dos blocos de texto de cada seção. O context + revert() devolve os
    // estilos originais no cleanup (senão o StrictMode "congela" o opacity em 0).
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>('[data-reveal]').forEach((el) =>
        gsap.from(el, {
          y: 40,
          opacity: 0,
          duration: 1.1,
          ease: 'power3.out',
          scrollTrigger: { trigger: el, start: 'top 80%', toggleActions: 'play none none reverse' },
        }),
      )
    })

    return () => {
      ctx.revert()
      st.kill()
      gsap.ticker.remove(tick)
      lenis.destroy()
    }
  }, [])
}
