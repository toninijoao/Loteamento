import { useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { scrollState } from '../lib/scroll'

/**
 * Câmera dirigida pelo scroll. Cada chave corresponde a uma seção da página
 * (mesma ordem de ui/Sections.tsx). Origem = loteamento; leste (+X) = rio.
 */
const KEYS: { pos: [number, number, number]; target: [number, number, number] }[] = [
  { pos: [-900, 750, 1100], target: [0, 0, 0] }, // hero: aérea ampla
  { pos: [-260, 320, 380], target: [0, 0, 0] }, // descida sobre o loteamento
  { pos: [-180, 90, 160], target: [650, 0, -150] }, // rio & marina (olhando para leste)
  { pos: [0, 520, 60], target: [0, 0, 0] }, // escolha: quase zenital
  { pos: [120, 260, 260], target: [0, 0, 0] }, // reserva
]

const vPos = new THREE.Vector3()
const vTarget = new THREE.Vector3()
const a = new THREE.Vector3()
const b = new THREE.Vector3()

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

    // órbita lenta no hero, que some à medida que o scroll avança
    const orbit = Math.max(0, 1 - f) * clock.elapsedTime * 0.04
    if (orbit) vPos.applyAxisAngle(THREE.Object3D.DEFAULT_UP, orbit)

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
