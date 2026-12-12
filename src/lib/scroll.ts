import { useEffect } from 'react'
import Lenis from 'lenis'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { REDUCED_MOTION } from './quality'

gsap.registerPlugin(ScrollTrigger)

/**
 * Estado de scroll compartilhado com a cena 3D (mutável, lido no useFrame —
 * evita re-render do React a cada frame).
 * `progress` vai de 0 a 1 ao longo de toda a página.
 * `f` é o capítulo atual, contínuo: 0 = início alinhado, 1 = bairro, 1,5 = no meio
 * do caminho entre bairro e rio… (calculado pelo CameraRig a partir da posição real
 * de cada seção, e lido pela cena para os efeitos de narrativa).
 */
export const scrollState = { progress: 0, f: 0 }

let lenisRef: Lenis | null = null

/** rola suavemente até uma seção (pelo Lenis, para não brigar com o scroll suave) */
export function scrollToSection(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  if (lenisRef) lenisRef.scrollTo(el, { duration: 1.6 })
  else el.scrollIntoView({ behavior: 'smooth' })
}

/** Lenis dirigido pelo ticker do GSAP, para o ScrollTrigger e o scroll suave andarem juntos. */
export function useSmoothScroll() {
  useEffect(() => {
    const lenis = new Lenis({ lerp: 0.08, smoothWheel: !REDUCED_MOTION })
    lenisRef = lenis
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
          // pela seção, e não pelo card: um card baixo, encostado no rodapé da seção,
          // só cruzaria a linha depois de a seção já estar alinhada na tela
          scrollTrigger: { trigger: el.closest('section') ?? el, start: 'top 55%', toggleActions: 'play none none reverse' },
        }),
      )
    })

    return () => {
      ctx.revert()
      st.kill()
      gsap.ticker.remove(tick)
      lenis.destroy()
      lenisRef = null
    }
  }, [])
}
