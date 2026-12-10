import { Suspense } from 'react'
import { Canvas } from '@react-three/fiber'
import { Sky } from '@react-three/drei'
import Terrain, { type TerrainMeta } from './Terrain'
import CameraRig from './CameraRig'
import SiteMarker from './SiteMarker'

const SUN: [number, number, number] = [-600, 380, -500] // fim de tarde, sol a oeste
const FOG = '#c9d6dc'

export default function Experience({ onMeta }: { onMeta?: (m: TerrainMeta) => void }) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.75]}
      camera={{ fov: 40, near: 1, far: 8000, position: [-900, 750, 1100] }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <color attach="background" args={[FOG]} />
      <fog attach="fog" args={[FOG, 1400, 3600]} />
      <Sky sunPosition={SUN} turbidity={6} rayleigh={1.6} mieCoefficient={0.006} distance={4500} />
      <hemisphereLight args={['#dfeaf2', '#4a5a3a', 0.9]} />
      <directionalLight position={SUN} intensity={2.2} color="#ffe2bf" />
      <Suspense fallback={null}>
        <Terrain onMeta={onMeta} />
      </Suspense>
      <SiteMarker />
      <CameraRig />
    </Canvas>
  )
}
