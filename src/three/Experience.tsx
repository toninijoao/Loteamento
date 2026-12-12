import { useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { PerformanceMonitor, Sky } from '@react-three/drei'
import World from './World'
import CameraRig from './CameraRig'
import type { TerrainMeta } from './world/loadWorld'
import Post from './Post'
import { FOG_COLOR, FOG_FAR, FOG_NEAR, SUN_COLOR, SUN_DIR } from './env'
import { QUALITY } from '../lib/quality'

const SUN_POS = SUN_DIR.clone().multiplyScalar(2500)

export default function Experience({ onMeta }: { onMeta?: (m: TerrainMeta) => void }) {
  // começa no perfil do aparelho (lib/quality); se o FPS cair durante a visita,
  // baixa a resolução de render e, persistindo, desliga o pós-processamento
  const [dpr, setDpr] = useState(QUALITY.dpr[1])
  const [post, setPost] = useState(QUALITY.post)
  return (
    <Canvas
      shadows="percentage"
      dpr={dpr}
      camera={{ fov: 36, near: 1, far: 30000, position: [200, 1500, 800] }}
      gl={{ antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true }}
      onCreated={(state) => {
        // só em dev: permite inspecionar a cena pelo console / Playwright
        if (import.meta.env.DEV) (window as unknown as { __r3f: unknown }).__r3f = state
      }}
    >
      <PerformanceMonitor
        bounds={(refresh) => (refresh > 90 ? [50, 90] : [40, 58])}
        flipflops={3}
        onDecline={() => setDpr((d) => Math.max(QUALITY.dpr[0], +(d - 0.25).toFixed(2)))}
        onIncline={() => setDpr((d) => Math.min(QUALITY.dpr[1], +(d + 0.25).toFixed(2)))}
        onFallback={() => {
          setDpr(QUALITY.dpr[0])
          setPost(false)
        }}
      />
      <color attach="background" args={[FOG_COLOR]} />
      <fog attach="fog" args={[FOG_COLOR, FOG_NEAR, FOG_FAR]} />
      <Sky
        distance={20000}
        sunPosition={SUN_DIR.toArray()}
        turbidity={7}
        rayleigh={1.2}
        mieCoefficient={0.005}
        mieDirectionalG={0.85}
      />
      <hemisphereLight args={['#d6e4ee', '#6b5a40', 1.05]} />
      <directionalLight
        position={SUN_POS.toArray()}
        intensity={3.1}
        color={SUN_COLOR}
        castShadow
        shadow-mapSize={[QUALITY.shadowMap, QUALITY.shadowMap]}
        shadow-bias={-0.0004}
        shadow-normalBias={1.2}
        shadow-camera-left={-1300}
        shadow-camera-right={1300}
        shadow-camera-top={1300}
        shadow-camera-bottom={-1300}
        shadow-camera-near={100}
        shadow-camera-far={6000}
      />
      <World onMeta={onMeta} />
      <CameraRig />
      {post && <Post />}
    </Canvas>
  )
}
