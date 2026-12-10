import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'
import { useThree } from '@react-three/fiber'

/** Formato de public/terrain/meta.json (gerado por scripts/fetch-mapbox.mjs). */
export type TerrainMeta = {
  center: { lat: number; lng: number }
  sizeMeters: number
  bbox: { west: number; south: number; east: number; north: number }
  satellite: { file: string; width: number; height: number; source: string }
  elevation: { file: string; grid: number; minMeters: number; maxMeters: number; source: string }
  attribution: string
}

type Loaded = { meta: TerrainMeta; heights: Float32Array; texture: THREE.Texture }

/**
 * Cena "assada": malha de relevo (1 unidade = 1 m) com a textura de satélite.
 * Origem = centro do loteamento; norte = -Z, leste = +X (rio).
 * Alturas relativas à altitude do centro, para o loteamento ficar em y≈0.
 */
export default function Terrain({ onMeta }: { onMeta?: (m: TerrainMeta) => void }) {
  const [data, setData] = useState<Loaded | null>(null)
  const [missing, setMissing] = useState(false)
  const gl = useThree((s) => s.gl)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const metaRes = await fetch('/terrain/meta.json')
        if (!metaRes.ok) throw new Error('meta.json ausente')
        const meta = (await metaRes.json()) as TerrainMeta
        const [bin, texture] = await Promise.all([
          fetch(`/terrain/${meta.elevation.file}`).then((r) => r.arrayBuffer()),
          new THREE.TextureLoader().loadAsync(`/terrain/${meta.satellite.file}`),
        ])
        texture.colorSpace = THREE.SRGBColorSpace
        texture.anisotropy = gl.capabilities.getMaxAnisotropy()
        if (!alive) return
        setData({ meta, heights: new Float32Array(bin), texture })
        onMeta?.(meta)
      } catch (err) {
        console.warn('[Terrain] usando placeholder — rode `npm run fetch:terrain`.', err)
        if (alive) setMissing(true)
      }
    })()
    return () => {
      alive = false
    }
  }, [gl, onMeta])

  const geometry = useMemo(() => {
    if (!data) return null
    const { grid, minMeters } = data.meta.elevation
    const size = data.meta.sizeMeters
    const g = new THREE.PlaneGeometry(size, size, grid - 1, grid - 1)
    g.rotateX(-Math.PI / 2) // linha 0 do plano vai para -Z (norte), igual ao elevation.bin
    const mid = Math.floor(grid / 2)
    const base = data.heights[mid * grid + mid] ?? minMeters
    const pos = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) pos.setY(i, data.heights[i] - base)
    pos.needsUpdate = true
    g.computeVertexNormals()
    return g
  }, [data])

  useEffect(() => () => geometry?.dispose(), [geometry])

  if (geometry && data) {
    return (
      <mesh geometry={geometry} receiveShadow>
        <meshStandardMaterial map={data.texture} roughness={0.95} metalness={0} />
      </mesh>
    )
  }

  // placeholder enquanto carrega / se os arquivos não existirem
  return (
    <mesh rotation-x={-Math.PI / 2} receiveShadow>
      <planeGeometry args={[3000, 3000, 1, 1]} />
      <meshStandardMaterial color={missing ? '#5d7a4a' : '#6c8a58'} roughness={1} />
    </mesh>
  )
}
