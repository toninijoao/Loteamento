import { useEffect } from 'react'
import Lenis from 'lenis'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { REDUCED_MOTION } from './quality'
import { getState } from '../state/store'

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

/** suavidade do scroll (quanto menor, mais macio) */
const LERP = 0.08

let lenisRef: Lenis | null = null

/** rola suavemente até uma seção (pelo Lenis, para não brigar com o scroll suave) */
export function scrollToSection(id: string) {
  const el = document.getElementById(id)
  if (!el) return
  if (lenisRef) lenisRef.scrollTo(el, { duration: 1.6 })
  else el.scrollIntoView({ behavior: 'smooth' })
}

/**
 * Rolagem de bloco em bloco, gradativa: cada empurrão da roda/trackpad anda
 * ~1/3 do caminho até a próxima divisa (a página acompanha a mão). Passando de
 * ~60% com cliques em sequência (em geral no 2º), a página termina sozinha o
 * deslize até a divisa; a inércia que vem depois é absorvida por ele. Um clique
 * solto anda só o pedaço dele e a página fica onde parou.
 *  - inverter o sentido no meio do deslize volta para a divisa anterior;
 *  - um gesto novo (pausa, ou roda girando depois que o deslize quase acabou)
 *    avança mais um bloco — dá para descer rápido seção a seção;
 *  - seção mais alta que a tela (celular, conteúdo longo): rola livre por dentro,
 *    sem passar da divisa, e o bloco seguinte volta a ser por passos.
 */
const PAGE = {
  /** quantos "cliques" de roda (~100 px cada) levam de uma divisa à outra */
  steps: 3,
  /** passou desta fração do caminho: a página termina o deslize sozinha */
  commitAt: 0.6,
  /** duração do deslize final até a divisa (s) */
  duration: 0.9,
  /** cliques com menos que isto (ms) entre si contam como "em sequência" */
  sequence: 600,
  /** pausa (ms) sem eventos da roda que encerra um gesto */
  quiet: 200,
  /** depois disto (ms) um giro firme de roda vale como gesto novo */
  repeat: 650,
  /** trecho maior que isto (× altura da tela) rola livre por dentro */
  tall: 1.15,
  /** divisas mais próximas do que isto (px) viram uma só */
  merge: 48,
}
// começa respondendo ao gesto e assenta devagar na divisa
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3

function snapPoints(lenis: Lenis) {
  const vh = window.innerHeight
  const y = lenis.scroll
  const raw: number[] = [0, lenis.limit]
  document.querySelectorAll<HTMLElement>('main.story > section').forEach((el) => {
    const r = el.getBoundingClientRect()
    const top = r.top + y
    raw.push(top)
    // seção mais alta que a tela: o fim dela também é uma divisa
    if (r.height > vh + PAGE.merge) raw.push(top + r.height - vh)
  })
  const pts: number[] = []
  raw
    .map((v) => Math.min(Math.max(Math.round(v), 0), lenis.limit))
    .sort((m, n) => m - n)
    .forEach((v) => {
      if (!pts.length || v - pts[pts.length - 1] > PAGE.merge) pts.push(v)
    })
  return pts
}

/** trecho entre divisas em que se está, olhando no sentido do movimento */
function segment(pts: number[], y: number, dir: number): [number, number] | null {
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]]
    if (dir > 0 ? y >= a && y < b : y > a && y <= b) return [a, b]
  }
  return null
}

const pager = { goal: null as number | null, dir: 0, last: 0, committedAt: 0 }

function glideTo(lenis: Lenis, goal: number, duration: number, easing: (t: number) => number) {
  pager.goal = goal
  lenis.scrollTo(goal, {
    duration,
    easing,
    userData: { initiator: 'pager' },
    onComplete: () => {
      if (pager.goal === goal) pager.goal = null
    },
  })
}

/** decide cada evento da roda antes do Lenis (opção `virtualScroll`) */
function paginate(data: { deltaY: number; event: WheelEvent | TouchEvent }) {
  const lenis = lenisRef
  const e = data.event
  if (!lenis || !e.type.includes('wheel') || e.ctrlKey || !data.deltaY) return true
  // área com rolagem própria (ex.: lista de lotes da reserva): o Lenis deixa nativo
  if (e.target instanceof Element && e.target.closest('[data-lenis-prevent]')) return true
  // com um lote em foco ou na vista do lote, a câmera manda: scroll normal
  const st = getState()
  if (st.focused || st.vista) {
    pager.goal = null
    return true
  }

  const now = performance.now()
  const delta = data.deltaY
  const dir = Math.sign(delta)
  const vh = window.innerHeight
  const pts = snapPoints(lenis)
  // destino antigo de um deslize que outro scroll interrompeu (índice, teclado…)
  if (pager.goal != null && !lenis.isScrolling) pager.goal = null
  let y = pager.goal ?? Math.min(Math.max(lenis.targetScroll, 0), lenis.limit)
  // a um fio da divisa (arredondamento dos passos) conta como em cima dela
  for (const p of pts) if (Math.abs(p - y) < 2) y = p
  const seg = segment(pts, y, dir)
  if (!seg) return true // no começo/fim da página: deixa o Lenis lidar
  const [a, b] = seg
  const L = b - a

  // trecho alto: rola livre por dentro, parando na divisa
  if (L > vh * PAGE.tall) {
    pager.goal = null
    pager.dir = 0
    data.deltaY = Math.min(Math.max(y + delta, a), b) - y
    return true
  }

  if (e.cancelable) e.preventDefault()
  const gap = now - pager.last
  pager.last = now
  // mesmo sentido durante o deslize = parte do mesmo movimento; um gesto novo só
  // depois que ele quase acabou (pausa, ou giro firme de roda)
  const fresh =
    dir !== pager.dir ||
    (now - pager.committedAt > PAGE.repeat && (gap > PAGE.quiet || Math.abs(delta) >= 40))
  if (fresh) pager.dir = 0
  // este gesto já decidiu a divisa: o resto é inércia
  if (pager.dir) return false

  // anda um pedaço proporcional: ~100 px de roda = 1/steps do trecho
  const next = Math.min(Math.max(y + (delta * L) / (PAGE.steps * 100), a), b)
  const progress = dir > 0 ? (next - a) / L : (b - next) / L
  // só cliques em sequência ganham o empurrão até a divisa
  if (progress >= PAGE.commitAt && gap < PAGE.sequence) {
    pager.dir = dir
    pager.committedAt = now
    glideTo(lenis, dir > 0 ? b : a, PAGE.duration, easeOutCubic)
    return false
  }
  // clique solto ou ainda no começo: a página só acompanha (com o lerp do Lenis)
  pager.goal = null
  // posição absoluta (e não delta): vale também se um deslize estava em curso
  lenis.scrollTo(next, { programmatic: false, lerp: LERP })
  return false
}

/** Lenis dirigido pelo ticker do GSAP, para o ScrollTrigger e o scroll suave andarem juntos. */
export function useSmoothScroll() {
  useEffect(() => {
    const lenis = new Lenis({
      lerp: LERP,
      smoothWheel: !REDUCED_MOTION,
      // quem pediu menos movimento fica com o scroll normal, sem os passos
      virtualScroll: REDUCED_MOTION ? undefined : paginate,
    })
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
