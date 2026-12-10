import { useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { scrollState } from '../lib/scroll'

/**
 * Câmera dirigida pelo scroll. Cada chave corresponde a uma seção da página
 * (mesma ordem de ui/Sections.tsx). Origem = centro do recorte; leste (+X) = rio,
 * cujo espelho d'água (trecho NE) está em y ≈ -75 m, a ~930 m a leste.
 */
const KEYS: { pos: [number, number, number]; target: [number, number, number] }[] = [
  // hero: de sudoeste para nordeste, como a foto aérea oficial — loteamento no
  // primeiro plano e o rio atravessando o fundo
  { pos: [-300, 420, 520], target: [560, -70, -260] },
  // descida sobre o loteamento
  { pos: [-120, 200, 330], target: [260, -20, -40] },
  // rio & marina: sobre o próprio rio, ~40 m acima da água, olhando rio acima (norte)
  { pos: [990, -32, 230], target: [905, -75, -260] },
  // escolha: quase zenital sobre o loteamento
  { pos: [250, 480, 90], target: [250, -20, -40] },
  // reserva
  { pos: [560, 150, 380], target: [250, -20, -40] },
]

const vPos = new THREE.Vector3()
const vTarget = new THREE.Vector3()
const a = new THREE.Vector3()
const b = new THREE.Vector3()
const offset = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

const smooth = (t: number) => t * t * (3 - 2 * t)

export default function CameraRig() {
  const lookAt = useRef(new THREE.Vector3())
  const first = useRef(true)

  useFrame(({ camera, clock }, dt) => {
    const f = scrollState.progress * (KEYS.length - 1)
    const i = Math.min(Math.floor(f), KEYS.length - 2)
    const t = smooth(Math.min(Math.max(f - i, 0), 1))

    vPos.lerpVectors(a.fromArray(KEYS[i].pos), b.fromArray(KEYS[i + 1].pos), t)
    vTarget.lerpVectors(a.fromArray(KEYS[i].target), b.fromArray(KEYS[i + 1].target), t)

    // hero: balanço lento em torno do alvo (±6°), sem perder o rio do quadro;
    // some conforme o scroll avança
    const heroWeight = Math.max(0, 1 - f)
    if (heroWeight > 0) {
      const yaw = Math.sin(clock.elapsedTime * 0.11) * 0.1 * heroWeight
      offset.subVectors(vPos, vTarget).applyAxisAngle(UP, yaw)
      vPos.addVectors(vTarget, offset)
    }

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
