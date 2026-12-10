import { useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'

/**
 * Marcador provisório do loteamento (anel pulsante na origem).
 * Será substituído pelos polígonos reais das quadras/lotes na fase 3.
 */
export default function SiteMarker() {
  const ring = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    if (!ring.current) return
    const s = 1 + ((clock.elapsedTime * 0.5) % 1) * 0.6
    ring.current.scale.setScalar(s)
    ;(ring.current.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1.6 - s)
  })
  return (
    <group position={[0, 2, 0]}>
      <mesh ref={ring} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[110, 118, 96]} />
        <meshBasicMaterial color="#1F9E8A" transparent depthWrite={false} depthTest={false} fog={false} />
      </mesh>
    </group>
  )
}
