import { useRef } from 'react'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { scrollState } from '../lib/scroll'
import { CAPITULOS } from '../ui/Indice'
import { RIVER_POINTS, SITE } from './env'

const RIO = CAPITULOS.findIndex((c) => c.id === 'rio')

/** etiqueta de lugar ancorada no rio, que aparece só no capítulo "rio" */
export default function Lugares() {
  const el = useRef<HTMLDivElement>(null)
  const [x, z, dy] = RIVER_POINTS[0]
  useFrame(() => {
    if (!el.current) return
    const d = Math.abs(scrollState.f - RIO)
    const o = d < 0.25 ? 1 : 0
    if (el.current.style.opacity !== String(o)) el.current.style.opacity = String(o)
  })
  return (
    <Html position={[x, SITE.y + dy + 4, z]} center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
      <div ref={el} className="place" style={{ opacity: 0 }}>
        Rio Paranapanema
      </div>
    </Html>
  )
}
