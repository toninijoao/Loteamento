import { useCallback, useState } from 'react'
import Experience from './three/Experience'
import Sections from './ui/Sections'
import { useSmoothScroll } from './lib/scroll'
import type { TerrainMeta } from './three/world/loadWorld'

export default function App() {
  useSmoothScroll()
  const [attribution, setAttribution] = useState('© Mapbox © OpenStreetMap')
  const onMeta = useCallback((m: TerrainMeta) => setAttribution(m.attribution), [])
  return (
    <>
      <div className="canvas-wrap" aria-hidden>
        <Experience onMeta={onMeta} />
      </div>
      <Sections attribution={attribution} />
    </>
  )
}
