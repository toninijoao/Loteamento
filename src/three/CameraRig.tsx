import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import gsap from 'gsap'
import { useFrame } from '@react-three/fiber'
import { scrollState } from '../lib/scroll'
import { getState, loteById, subscribe } from '../state/store'
import { casaPlacement, houseHeight } from './Casa'
import { RIVER_POINTS, SITE, SITE_FRAME } from './env'

/**
 * Câmera dirigida pelo scroll, sempre do alto, como quem olha uma maquete.
 *
 * Cada seção da página (mesma ordem de ui/Sections.tsx) é um "plano" descrito
 * pelo que deve aparecer e onde, e não por coordenadas fixas:
 *   tilt = inclinação a partir da vertical (0° = zenital); nunca passa de ~36°
 *   az   = de onde a câmera olha (0° = do sul para o norte, −90° = do oeste)
 *   box  = retângulo da tela [x0, x1, y0, y1] (0–1, y para baixo) que o contorno
 *          do loteamento (e o rio, se `river`) deve ocupar
 *   fit  = 'width' encaixa só a largura (e centraliza na vertical); 'contain' encaixa tudo
 *   region = faixa leste–oeste (x, em m) do loteamento a enquadrar; sem ela, o loteamento inteiro
 *   card = lado em que fica o card de texto da seção: o box é recortado pela posição
 *          real do card na página (medida no DOM), então o mapa nunca fica por baixo dele
 * Um pequeno solver projeta os pontos e ajusta alvo e distância até o
 * enquadramento bater, para qualquer proporção de tela. Há um conjunto de
 * planos para paisagem e outro para retrato (celular), onde o texto fica embaixo.
 */
type Shot = {
  az: number
  tilt: number
  box: [number, number, number, number]
  fit: 'width' | 'contain'
  river?: 'nearest' | 'all'
  region?: [number, number]
  section: string
  card?: 'bottom' | 'right' | 'left' | 'auto'
  /** seletor dos cards a evitar (padrão: o card de texto da seção) */
  cards?: string
}

const LANDSCAPE: Shot[] = [
  // hero: o loteamento ocupa ~57% da largura, à direita do título; o rio aparece acima
  { section: 'inicio', az: -20, tilt: 34, box: [0.42, 0.99, 0.36, 0.7], fit: 'width' },
  // os lotes: o loteamento inteiro visto do sul, com o rio ao fundo, acima dos cards de tamanho
  { section: 'tamanhos', az: 12, tilt: 30, box: [0.05, 0.95, 0.06, 0.95], fit: 'contain', river: 'nearest', card: 'bottom' },
  // bairro: mudança de lado e de escala — do sudeste, mais perto, só as quadras do oeste e do centro
  { section: 'bairro', az: 42, tilt: 38, box: [0.04, 0.97, 0.05, 0.95], fit: 'contain', region: [-80, 470], card: 'bottom' },
  // rio & marina: o Paranapanema é o assunto — a câmera olha rio acima (do SSE para o NNO),
  // com o card à esquerda, o rio atravessa a metade direita; do loteamento, só a ponta nordeste
  { section: 'rio', az: 35, tilt: 38, box: [0.03, 0.97, 0.05, 0.95], fit: 'contain', region: [700, 800], river: 'all', card: 'left' },
  // três tipos de sonho: o bairro inteiro visto do oeste, com o rio ao fundo, acima dos cards
  { section: 'sonhos', az: -100, tilt: 36, box: [0.06, 0.94, 0.06, 0.95], fit: 'contain', river: 'nearest', card: 'bottom' },
  // escolha: zenital, o loteamento inteiro acima do card
  { section: 'escolha', az: 0, tilt: 24, box: [0.04, 0.96, 0.05, 0.95], fit: 'contain', card: 'bottom' },
  // reserva: o loteamento inteiro à direita do formulário
  { section: 'reserva', az: 28, tilt: 34, box: [0.04, 0.96, 0.08, 0.92], fit: 'contain', card: 'left' },
]

// retrato: o texto fica embaixo em todas as seções; olhando para o leste, a faixa
// leste–oeste fica de pé e o rio no alto da tela
const PORTRAIT: Shot[] = [
  // hero: o produto em destaque — olhando para o norte, a faixa leste–oeste deita na
  // largura da tela e o loteamento ocupa toda a largura acima do título
  { section: 'inicio', az: -15, tilt: 22, box: [0.02, 0.98, 0.09, 0.95], fit: 'width', card: 'bottom' },
  { section: 'tamanhos', az: -90, tilt: 30, box: [0.06, 0.94, 0.08, 0.95], fit: 'contain', card: 'bottom' },
  { section: 'bairro', az: 105, tilt: 38, box: [0.06, 0.94, 0.07, 0.95], fit: 'contain', region: [-80, 470], card: 'bottom' },
  { section: 'rio', az: 35, tilt: 36, box: [0.05, 0.95, 0.07, 0.95], fit: 'contain', region: [600, 800], river: 'all', card: 'bottom' },
  { section: 'sonhos', az: -110, tilt: 36, box: [0.06, 0.94, 0.08, 0.95], fit: 'contain', river: 'nearest', card: 'bottom' },
  { section: 'escolha', az: -90, tilt: 20, box: [0.1, 0.9, 0.06, 0.95], fit: 'contain', card: 'bottom' },
  { section: 'reserva', az: -65, tilt: 34, box: [0.06, 0.94, 0.06, 0.95], fit: 'contain', card: 'bottom' },
]

/** posição do elemento na página, somando a cadeia de offsetParent (ignora transforms da animação de entrada) */
function pageOffset(el: HTMLElement) {
  let x = 0, y = 0
  for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft
    y += e.offsetTop
  }
  return { x, y }
}

/** recorta o box do plano pela posição real dos cards da seção (frações da tela) */
function boxFor(shot: Shot): Shot['box'] {
  const [x0, x1, y0, y1] = shot.box
  const section = document.getElementById(shot.section)
  const cards = section ? [...section.querySelectorAll<HTMLElement>(shot.cards ?? '.copy')].filter((c) => c.offsetParent) : []
  if (!shot.card || !section || !cards.length) return shot.box
  const sy = pageOffset(section).y
  const top = Math.min(...cards.map((c) => pageOffset(c).y - sy)) / window.innerHeight
  const left = Math.min(...cards.map((c) => pageOffset(c).x)) / window.innerWidth
  const right = Math.max(...cards.map((c) => pageOffset(c).x + c.offsetWidth)) / window.innerWidth
  const above: Shot['box'] = [x0, x1, y0, Math.min(y1, top - 0.035)]
  const beside: Shot['box'] = [Math.max(x0, right + 0.03), x1, y0, y1]
  if (shot.card === 'bottom') return above
  if (shot.card === 'left') return beside
  if (shot.card === 'auto') {
    // cards embaixo à esquerda: usa a maior área livre (acima deles ou à direita)
    const area = (b: Shot['box']) => (b[1] - b[0]) * (b[3] - b[2]) * (window.innerWidth / window.innerHeight)
    return area(beside) > area(above) ? beside : above
  }
  return [x0, Math.min(x1, left - 0.03), y0, y1]
}

/** órbita do hero: ±4° de azimute, num ciclo de ~3 min — curta o bastante para não desmontar o quadro */
const ORBIT_AMPLITUDE = 4
const ORBIT_SPEED = 0.035

const DEG = Math.PI / 180
/** fração do caminho entre duas seções em que a câmera fica parada, em cada ponta */
const HOLD = 0.12
/** campo de visão da cena; na vista do lote a lente fecha (teleobjetiva leve) para o rio, a ~1 km, ganhar tamanho */
const BASE_FOV = 36
const VISTA_FOV = 27
/** muda a cada recarga do módulo (HMR), para os enquadramentos serem recalculados ao editar os planos */
const MODULE_ID = Math.random().toString(36).slice(2)

type Pose = { target: THREE.Vector3; dist: number; tilt: number; az: number }

const solverCam = new THREE.PerspectiveCamera()
const ndc = new THREE.Vector3()
const right = new THREE.Vector3()
const fwd = new THREE.Vector3()

function placeCamera(cam: THREE.Camera, target: THREE.Vector3, dist: number, tilt: number, az: number, out = cam.position) {
  const h = Math.sin(tilt) * dist
  out.set(target.x + Math.sin(az) * h, target.y + Math.cos(tilt) * dist, target.z + Math.cos(az) * h)
}

/** ajusta alvo e distância até os pontos ocuparem `shot.box` na tela */
function solve(shot: Shot, pts: THREE.Vector3[], fov: number, aspect: number, dist0 = 1500): Pose {
  const tilt = shot.tilt * DEG, az = shot.az * DEG
  const target = new THREE.Vector3()
  pts.forEach((p) => target.add(p))
  target.divideScalar(pts.length)
  let dist = dist0
  solverCam.fov = fov
  solverCam.aspect = aspect
  solverCam.near = 1
  solverCam.far = 60000
  solverCam.updateProjectionMatrix()
  const [bx0, bx1, by0, by1] = boxFor(shot)
  const tanV = Math.tan((fov * DEG) / 2), tanH = tanV * aspect

  for (let it = 0; it < 80; it++) {
    placeCamera(solverCam, target, dist, tilt, az)
    solverCam.lookAt(target)
    solverCam.updateMatrixWorld()
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
    for (const p of pts) {
      ndc.copy(p).project(solverCam)
      const u = (ndc.x + 1) / 2, v = (1 - ndc.y) / 2
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v)
    }
    const sw = (u1 - u0) / (bx1 - bx0), sh = (v1 - v0) / (by1 - by0)
    // passo limitado: alvo e distância corrigidos juntos divergem se a escala muda demais de uma vez
    const scale = Math.min(2, Math.max(0.5, shot.fit === 'width' ? sw : Math.max(sw, sh)))
    const du = (u0 + u1) / 2 - (bx0 + bx1) / 2
    const dv = (v0 + v1) / 2 - (by0 + by1) / 2
    // eixos da tela projetados no chão
    right.setFromMatrixColumn(solverCam.matrixWorld, 0).setY(0).normalize()
    fwd.set(-Math.sin(az), 0, -Math.cos(az))
    target.addScaledVector(right, du * 2 * dist * tanH)
    target.addScaledVector(fwd, (-dv * 2 * dist * tanV) / Math.max(0.3, Math.cos(tilt)))
    dist *= scale
    if (Math.abs(scale - 1) < 1e-3 && Math.abs(du) < 1e-3 && Math.abs(dv) < 1e-3) break
  }
  return { target, dist, tilt: shot.tilt, az: shot.az }
}

function framePoints(shot: Shot): THREE.Vector3[] {
  const y = SITE.y
  const [rx0, rx1] = shot.region ?? [-Infinity, Infinity]
  const pts = SITE_FRAME.points.length
    ? SITE_FRAME.points.filter(([x]) => x >= rx0 && x <= rx1).map(([x, z]) => new THREE.Vector3(x, y, z))
    : [new THREE.Vector3(SITE.x - 420, y, SITE.z), new THREE.Vector3(SITE.x + 420, y, SITE.z)]
  const river = shot.river === 'all' ? RIVER_POINTS : shot.river === 'nearest' ? [RIVER_POINTS[1]] : []
  for (const [x, z, dy] of river) pts.push(new THREE.Vector3(x, y + dy, z))
  return pts
}

/**
 * Área livre da tela ao lado do card do lote (fixo: à direita na paisagem,
 * embaixo no retrato). offsetLeft/offsetTop ignoram a animação de entrada.
 */
function freeBox(portrait: boolean): Shot['box'] {
  const card = document.querySelector<HTMLElement>('.lot-card')
  if (portrait) {
    const top = card ? card.offsetTop / window.innerHeight - 0.03 : 0.95
    return [0.08, 0.92, 0.1, Math.max(0.35, Math.min(0.95, top))]
  }
  const left = card ? card.offsetLeft / window.innerWidth - 0.03 : 0.97
  return [0.04, Math.max(0.4, Math.min(0.97, left)), 0.12, 0.92]
}

/**
 * Voo até o lote escolhido (de qualquer seção): a câmera para do outro lado da rua,
 * de frente para a fachada e pouco acima da altura de um pedestre, como na foto de
 * uma casa pronta. Enquadra a casa, o jardim da frente e a calçada, na área livre ao
 * lado do card.
 */
function focusPose(id: string, fov: number, aspect: number): Pose | null {
  const fr = SITE_FRAME.lots.get(id)
  const lote = loteById(id)
  if (!fr || !lote) return null
  const pl = casaPlacement(fr)
  const [fx, fz] = fr.front
  const [ix, iz] = fr.inward
  // eixo ao longo da testada
  const ax = -iz, az0 = ix
  const y = SITE_FRAME.groundY(fx, fz)
  const at = (u: number, v: number, h: number) => new THREE.Vector3(fx + ax * u + ix * v, y + h, fz + az0 * u + iz * v)
  const hw = fr.width / 2 + 0.6
  const pts = [
    // testada e calçada
    at(-hw, -1.5, 0.9), at(hw, -1.5, 0.9),
    // a casa inteira, do chão ao topo
    at(-pl.w / 2, pl.recuo, 0.9), at(pl.w / 2, pl.recuo, 0.9),
    at(-pl.w / 2, pl.recuo, pl.h + 1.6), at(pl.w / 2, pl.recuo, pl.h + 1.6),
  ]
  // de frente para a fachada, do outro lado da rua
  const az = Math.atan2(-ix, -iz) / DEG
  const shot: Shot = { section: 'escolha', az, tilt: 76, fit: 'contain', box: freeBox(aspect < 0.85) }
  return solve(shot, pts, fov, aspect, 40)
}

/**
 * vista do lote: a ~15 m de altura sobre o lote (um terceiro andar), voltada para o
 * trecho de rio mais próximo. Na altura de um térreo as árvores das áreas verdes
 * escondem o rio; daqui ele aparece no meio do quadro.
 */
function vistaPose(id: string) {
  const fr = SITE_FRAME.lots.get(id)
  const lote = loteById(id)
  if (!fr || !lote) return null
  const [cx, cz] = fr.center
  const y = SITE_FRAME.groundY(cx, cz)
  const eye = new THREE.Vector3(cx, y + Math.max(15, houseHeight(fr) + 8), cz)
  const [rx, rz, dy] = RIVER_POINTS.reduce((a, b) => (Math.hypot(b[0] - cx, b[1] - cz) < Math.hypot(a[0] - cx, a[1] - cz) ? b : a))
  // mira um pouco acima da água: o horizonte e o céu entram no quadro
  return { eye, look: new THREE.Vector3(rx, y + dy * 0.35, rz) }
}

const vPos = new THREE.Vector3()
const vTarget = new THREE.Vector3()
const smooth = (t: number) => t * t * (3 - 2 * t)
const mix = (x: number, y: number, t: number) => x + (y - x) * t

export default function CameraRig() {
  const lookAt = useRef(new THREE.Vector3())
  const first = useRef(true)
  const poses = useRef<{ key: string; list: Pose[]; tops: number[] }>({ key: '', list: [], tops: [] })
  const focus = useRef<{ key: string; pose: Pose | null; vista: ReturnType<typeof vistaPose> }>({ key: '', pose: null, vista: null })
  // pesos animados (GSAP): 0 = câmera do scroll, 1 = no lote / na vista
  const w = useRef({ focus: 0, vista: 0 })

  useEffect(() => {
    let last = { focus: false, vista: false }
    const sync = () => {
      const s = getState()
      const next = { focus: s.focused && s.selected != null, vista: s.vista && s.selected != null }
      if (next.focus !== last.focus) gsap.to(w.current, { focus: next.focus ? 1 : 0, duration: 1.8, ease: 'power2.inOut', overwrite: 'auto' })
      if (next.vista !== last.vista) gsap.to(w.current, { vista: next.vista ? 1 : 0, duration: 2.2, ease: 'power2.inOut', overwrite: 'auto' })
      last = next
    }
    sync()
    return subscribe(sync)
  }, [])

  useFrame(({ camera, clock, size }, dt) => {
    const cam = camera as THREE.PerspectiveCamera
    const aspect = size.width / size.height
    const shots = aspect < 0.85 ? PORTRAIT : LANDSCAPE
    // a posição dos cards depende do tamanho da janela e das fontes carregadas
    const key = `${MODULE_ID}|${SITE_FRAME.version}|${size.width}x${size.height}|${BASE_FOV}|${document.fonts.status}`
    if (poses.current.key !== key) {
      poses.current = {
        key,
        list: shots.map((s) => solve(s, framePoints(s), BASE_FOV, aspect)),
        tops: shots.map((s) => {
          const el = document.getElementById(s.section)
          return el ? pageOffset(el).y : 0
        }),
      }
    }
    const { list, tops } = poses.current

    // capítulo atual a partir da posição real das seções (o rodapé não desloca a última)
    const y = window.scrollY
    let i = 0
    while (i < tops.length - 2 && y >= tops[i + 1]) i++
    const raw = Math.min(Math.max((y - tops[i]) / Math.max(1, tops[i + 1] - tops[i]), 0), 1)
    scrollState.f = i + raw
    // pausa: com o texto de uma seção na tela a câmera fica parada; ela anda entre uma e outra
    const t = smooth(Math.min(Math.max((raw - HOLD) / (1 - 2 * HOLD), 0), 1))
    const f = i + t
    const p0 = list[i], p1 = list[i + 1]

    vTarget.lerpVectors(p0.target, p1.target, t)
    let dist = mix(p0.dist, p1.dist, t)
    let tiltDeg = mix(p0.tilt, p1.tilt, t)
    // a órbita só existe no hero e some conforme o scroll avança
    const heroWeight = Math.max(0, 1 - f)
    let azDeg = mix(p0.az, p1.az, t) + Math.sin(clock.elapsedTime * ORBIT_SPEED) * ORBIT_AMPLITUDE * heroWeight

    // lote escolhido: o enquadramento depende do lote, da janela e de onde estão os cards
    const sel = getState().selected
    const card = document.querySelector<HTMLElement>('.lot-card')
    const fkey = `${key}|${sel}|${card ? `${card.offsetLeft},${card.offsetTop}` : 0}`
    if (sel && focus.current.key !== fkey) {
      focus.current = { key: fkey, pose: focusPose(sel, BASE_FOV, aspect), vista: vistaPose(sel) }
      if (import.meta.env.DEV) (window as unknown as { __focus: unknown }).__focus = { ...focus.current, frame: SITE_FRAME.lots.get(sel), site: SITE.toArray() }
    }
    const wf = w.current.focus, wv = w.current.vista
    const fp = focus.current.pose
    if (fp && wf > 0) {
      vTarget.lerp(fp.target, wf)
      // a distância em escala logarítmica: o voo desacelera ao chegar perto
      dist = Math.exp(mix(Math.log(dist), Math.log(fp.dist), wf))
      tiltDeg = mix(tiltDeg, fp.tilt, wf)
      const dAz = ((((fp.az - azDeg) % 360) + 540) % 360) - 180
      azDeg += dAz * wf
    }
    placeCamera(camera, vTarget, dist, tiltDeg * DEG, azDeg * DEG, vPos)
    const vp = focus.current.vista
    if (vp && wv > 0) {
      vPos.lerp(vp.eye, wv)
      vTarget.lerp(vp.look, wv)
    }

    if (first.current) {
      camera.position.copy(vPos)
      lookAt.current.copy(vTarget)
      first.current = false
    }
    // amortecimento independente de FPS; no lote, mais firme (o GSAP já suaviza o voo)
    const k = 1 - Math.exp(-dt * mix(3, 7, Math.max(w.current.focus, w.current.vista)))
    camera.position.lerp(vPos, k)
    lookAt.current.lerp(vTarget, k)
    camera.lookAt(lookAt.current)
    const fov = mix(BASE_FOV, VISTA_FOV, w.current.vista)
    if (Math.abs(cam.fov - fov) > 1e-3) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
  })

  return null
}
