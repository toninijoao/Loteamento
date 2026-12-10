import { useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import type { WorldData } from './world/loadWorld'
import { SITE } from './env'

/**
 * Marcador provisório do loteamento (anel pulsante no centro estimado).
 * Será substituído pelos polígonos reais das quadras/lotes na fase 3.
 */
export default function SiteMarker({ world }: { world: WorldData }) {
  const ring = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (!ring.current) return
    const s = 1 + ((clock.elapsedTime * 0.4) % 1) * 0.5
    ring.current.scale.setScalar(s)
    ;(ring.current.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1.5 - s) * 2
  })
  return (
    <group position={[SITE.x, world.sampleHeight(SITE.x, SITE.z) + 3, SITE.z]}>
      <mesh ref={ring} rotation-x={-Math.PI / 2} renderOrder={10}>
        <ringGeometry args={[170, 177, 128]} />
        <meshBasicMaterial color="#1F9E8A" transparent depthWrite={false} depthTest={false} fog={false} />
      </mesh>
    </group>
  )
}
