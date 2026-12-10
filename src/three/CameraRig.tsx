import { useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { scrollState } from '../lib/scroll'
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
  card?: 'bottom' | 'right' | 'left'
}

const LANDSCAPE: Shot[] = [
  // hero: o loteamento ocupa ~52% da largura, à direita do título; o rio aparece acima
  { section: 'inicio', az: -20, tilt: 32, box: [0.45, 0.97, 0.42, 0.66], fit: 'width' },
  // bairro: mudança de lado e de escala — do sudeste, mais perto, só as quadras do oeste e do centro
  { section: 'bairro', az: 42, tilt: 38, box: [0.04, 0.97, 0.05, 0.95], fit: 'contain', region: [-80, 470], card: 'bottom' },
  // rio & marina: o Paranapanema é o assunto — a câmera olha rio acima (do SSE para o NNO),
  // com o card à esquerda, o rio atravessa a metade direita; do loteamento, só a ponta nordeste
  { section: 'rio', az: 35, tilt: 38, box: [0.03, 0.97, 0.05, 0.95], fit: 'contain', region: [700, 800], river: 'all', card: 'left' },
  // escolha: zenital, o loteamento inteiro acima do card
  { section: 'escolha', az: 0, tilt: 3, box: [0.04, 0.96, 0.05, 0.95], fit: 'contain', card: 'bottom' },
  // reserva
  { section: 'reserva', az: 28, tilt: 34, box: [0.06, 0.94, 0.12, 0.88], fit: 'contain' },
]

// retrato: o texto fica embaixo em todas as seções; olhando para o leste, a faixa
// leste–oeste fica de pé e o rio no alto da tela
const PORTRAIT: Shot[] = [
  { section: 'inicio', az: -75, tilt: 32, box: [0.06, 0.94, 0.08, 0.95], fit: 'contain', river: 'nearest', card: 'bottom' },
  { section: 'bairro', az: 105, tilt: 38, box: [0.06, 0.94, 0.07, 0.95], fit: 'contain', region: [-80, 470], card: 'bottom' },
  { section: 'rio', az: 35, tilt: 36, box: [0.05, 0.95, 0.07, 0.95], fit: 'contain', region: [600, 800], river: 'all', card: 'bottom' },
  { section: 'escolha', az: -90, tilt: 3, box: [0.1, 0.9, 0.06, 0.95], fit: 'contain', card: 'bottom' },
  { section: 'reserva', az: -65, tilt: 34, box: [0.06, 0.94, 0.06, 0.95], fit: 'contain', card: 'bottom' },
]

/** recorta o box do plano pela posição real do card da seção (frações da tela) */
function boxFor(shot: Shot): Shot['box'] {
  const [x0, x1, y0, y1] = shot.box
  const section = document.getElementById(shot.section)
  const card = section?.querySelector<HTMLElement>('.copy')
  if (!shot.card || !section || !card) return shot.box
  // offsetTop/offsetLeft ignoram o transform da animação de entrada
  const top = (card.offsetTop - section.offsetTop) / window.innerHeight
  const left = card.offsetLeft / window.innerWidth
  const right = (card.offsetLeft + card.offsetWidth) / window.innerWidth
  if (shot.card === 'bottom') return [x0, x1, y0, Math.min(y1, top - 0.035)]
  if (shot.card === 'left') return [Math.max(x0, right + 0.03), x1, y0, y1]
  return [x0, Math.min(x1, left - 0.03), y0, y1]
}

/** órbita do hero: ±4° de azimute, num ciclo de ~3 min — curta o bastante para não desmontar o quadro */
const ORBIT_AMPLITUDE = 4
const ORBIT_SPEED = 0.035

const DEG = Math.PI / 180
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
function solve(shot: Shot, pts: THREE.Vector3[], fov: number, aspect: number): Pose {
  const tilt = shot.tilt * DEG, az = shot.az * DEG
  const target = new THREE.Vector3()
  pts.forEach((p) => target.add(p))
  target.divideScalar(pts.length)
  let dist = 1500
  solverCam.fov = fov
  solverCam.aspect = aspect
  solverCam.near = 1
  solverCam.far = 60000
  solverCam.updateProjectionMatrix()
  const [bx0, bx1, by0, by1] = boxFor(shot)
  const tanV = Math.tan((fov * DEG) / 2), tanH = tanV * aspect

  for (let it = 0; it < 40; it++) {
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
    const scale = shot.fit === 'width' ? sw : Math.max(sw, sh)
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

const vPos = new THREE.Vector3()
const vTarget = new THREE.Vector3()
const smooth = (t: number) => t * t * (3 - 2 * t)
const mix = (x: number, y: number, t: number) => x + (y - x) * t

export default function CameraRig() {
  const lookAt = useRef(new THREE.Vector3())
  const first = useRef(true)
  const poses = useRef<{ key: string; list: Pose[] }>({ key: '', list: [] })

  useFrame(({ camera, clock, size }, dt) => {
    const cam = camera as THREE.PerspectiveCamera
    const aspect = size.width / size.height
    const shots = aspect < 0.85 ? PORTRAIT : LANDSCAPE
    // a posição dos cards depende do tamanho da janela e das fontes carregadas
    const key = `${MODULE_ID}|${SITE_FRAME.version}|${size.width}x${size.height}|${cam.fov}|${document.fonts.status}`
    if (poses.current.key !== key) {
      poses.current = { key, list: shots.map((s) => solve(s, framePoints(s), cam.fov, aspect)) }
    }
    const list = poses.current.list

    const f = scrollState.progress * (list.length - 1)
    const i = Math.min(Math.floor(f), list.length - 2)
    const t = smooth(Math.min(Math.max(f - i, 0), 1))
    const p0 = list[i], p1 = list[i + 1]

    vTarget.lerpVectors(p0.target, p1.target, t)
    const dist = mix(p0.dist, p1.dist, t)
    const tilt = mix(p0.tilt, p1.tilt, t) * DEG
    // a órbita só existe no hero e some conforme o scroll avança
    const heroWeight = Math.max(0, 1 - f)
    const az = (mix(p0.az, p1.az, t) + Math.sin(clock.elapsedTime * ORBIT_SPEED) * ORBIT_AMPLITUDE * heroWeight) * DEG
    placeCamera(camera, vTarget, dist, tilt, az, vPos)

    if (first.current) {
      camera.position.copy(vPos)
      lookAt.current.copy(vTarget)
      first.current = false
    }
    const k = 1 - Math.exp(-dt * 3) // amortecimento independente de FPS
    camera.position.lerp(vPos, k)
    lookAt.current.lerp(vTarget, k)
    camera.lookAt(lookAt.current)
  })

  return null
}
