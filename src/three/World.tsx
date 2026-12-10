import { Suspense, useCallback, useEffect, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { loadWorld, type TerrainMeta, type WorldData } from './world/loadWorld'
import Terrain from './Terrain'
import River from './River'
import Trees from './Trees'
import SiteMarker from './SiteMarker'
import HorizonHaze from './HorizonHaze'

/** Carrega os dados assados e monta terreno, rio e mata. */
export default function World({ onMeta }: { onMeta?: (m: TerrainMeta) => void }) {
  const gl = useThree((s) => s.gl)
  const [world, setWorld] = useState<WorldData | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    loadWorld(gl.capabilities.getMaxAnisotropy())
      .then((w) => {
        if (!alive) return
        setWorld(w)
        onMeta?.(w.meta)
      })
      .catch((err) => {
        console.warn('[World] usando placeholder:', err)
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [gl, onMeta])

  // cena estática: a sombra é calculada uma vez quando a geometria muda,
  // e não a cada frame nem a cada passada de reflexo da água
  const refreshShadows = useCallback(() => {
    gl.shadowMap.needsUpdate = true
  }, [gl])
  useEffect(() => {
    gl.shadowMap.autoUpdate = false
    refreshShadows()
  }, [gl, world, refreshShadows])

  if (!world) {
    return (
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[3000, 3000, 1, 1]} />
        <meshStandardMaterial color={failed ? '#5d7a4a' : '#7d8a6a'} roughness={1} />
      </mesh>
    )
  }
  return (
    <>
      <Terrain world={world} />
      <Trees world={world} onReady={refreshShadows} />
      <Suspense fallback={null}>
        <River world={world} />
      </Suspense>
      <SiteMarker world={world} />
      <HorizonHaze baseY={world.edgeHeight} />
    </>
  )
}
