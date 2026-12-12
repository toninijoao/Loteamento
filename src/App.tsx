import { lazy, Suspense, useCallback, useState } from 'react'
import Sections from './ui/Sections'
import { useSmoothScroll } from './lib/scroll'
import type { TerrainMeta } from './three/world/loadWorld'

// a cena 3D (three + R3F + pós, ~1 MB) vem num chunk à parte: o texto e o
// formulário aparecem antes de o WebGL terminar de baixar
const Experience = lazy(() => import('./three/Experience'))

export default function App() {
  useSmoothScroll()
  const [attribution, setAttribution] = useState('© Mapbox © OpenStreetMap')
  const onMeta = useCallback((m: TerrainMeta) => setAttribution(m.attribution), [])
  return (
    <>
      <div className="canvas-wrap" aria-hidden>
        <Suspense fallback={null}>
          <Experience onMeta={onMeta} />
        </Suspense>
      </div>
      <Sections attribution={attribution} />
    </>
  )
}
