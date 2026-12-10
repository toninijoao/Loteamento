import * as THREE from 'three'
import { FADE, FOG_COLOR } from '../env'

/** Formato de public/terrain/meta.json (scripts/fetch-mapbox.mjs + scripts/bake-environment.mjs). */
export type WaterBody = { id: number; levelMeters: number; areaM2: number; bbox: [number, number, number, number] }
export type TerrainMeta = {
  center: { lat: number; lng: number }
  sizeMeters: number
  bbox: { west: number; south: number; east: number; north: number }
  satellite: { file: string; width: number; height: number; source: string }
  elevation: { file: string; grid: number; minMeters: number; maxMeters: number; source: string }
  water?: { mask: string; size: number; bodies: WaterBody[] }
  trees?: { file: string; stride: number; count: number }
  attribution: string
}

export type WorldData = {
  meta: TerrainMeta
  size: number
  grid: number
  /** altitude absoluta da origem; tudo em Y é relativo a ela */
  base: number
  /** altura (relativa) em que o relevo se aplaina na borda */
  edgeHeight: number
  /** alturas relativas já escavadas sob a água e aplainadas na borda (linha 0 = norte) */
  heights: Float32Array
  satellite: THREE.Texture
  /** cor média do satélite: o "chão distante" da borda e do anel externo */
  farColor: THREE.Color
  waterMask: THREE.Texture | null
  trees: Float32Array | null
  sampleHeight: (x: number, z: number) => number
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function averageColor(image: CanvasImageSource): THREE.Color {
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const ctx = c.getContext('2d')!
  ctx.drawImage(image, 0, 0, 32, 32)
  const d = ctx.getImageData(0, 0, 32, 32).data
  let r = 0, g = 0, b = 0
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2] }
  const n = d.length / 4
  return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace)
}

export async function loadWorld(maxAnisotropy: number): Promise<WorldData> {
  const res = await fetch('/terrain/meta.json')
  if (!res.ok) throw new Error('meta.json ausente — rode `npm run fetch:terrain` e `npm run bake:env`')
  const meta = (await res.json()) as TerrainMeta
  const loader = new THREE.TextureLoader()

  const [elevBuf, satellite, waterMask, treesBuf] = await Promise.all([
    fetch(`/terrain/${meta.elevation.file}`).then((r) => r.arrayBuffer()),
    loader.loadAsync(`/terrain/${meta.satellite.file}`),
    meta.water ? loader.loadAsync(`/terrain/${meta.water.mask}`) : Promise.resolve(null),
    meta.trees ? fetch(`/terrain/${meta.trees.file}`).then((r) => r.arrayBuffer()) : Promise.resolve(null),
  ])
  satellite.colorSpace = THREE.SRGBColorSpace
  satellite.anisotropy = maxAnisotropy
  if (waterMask) waterMask.colorSpace = THREE.NoColorSpace

  const size = meta.sizeMeters
  const grid = meta.elevation.grid
  const raw = new Float32Array(elevBuf)
  const mid = (grid - 1) / 2
  const base = raw[mid * grid + mid]

  // altura de referência da borda: mediana do anel logo antes do fim do esmaecimento
  const ring: number[] = []
  const coord = (i: number) => (i / (grid - 1) - 0.5) * size
  for (let j = 0; j < grid; j += 2)
    for (let i = 0; i < grid; i += 2) {
      const r = Math.hypot(coord(i), coord(j))
      if (r > FADE.end - 120 && r < FADE.end) ring.push(raw[j * grid + i] - base)
    }
  ring.sort((a, b) => a - b)
  const edgeHeight = ring[Math.floor(ring.length / 2)] ?? 0

  const heights = new Float32Array(raw.length)
  for (let j = 0; j < grid; j++)
    for (let i = 0; i < grid; i++) {
      const k = j * grid + i
      const t = smoothstep(FADE.flatten, FADE.end, Math.hypot(coord(i), coord(j)))
      heights[k] = (raw[k] - base) * (1 - t) + edgeHeight * t
    }

  const sampleHeight = (x: number, z: number) => {
    const fx = Math.min(grid - 1, Math.max(0, (x / size + 0.5) * (grid - 1)))
    const fz = Math.min(grid - 1, Math.max(0, (z / size + 0.5) * (grid - 1)))
    const x0 = Math.floor(fx), z0 = Math.floor(fz)
    const x1 = Math.min(x0 + 1, grid - 1), z1 = Math.min(z0 + 1, grid - 1)
    const tx = fx - x0, tz = fz - z0
    return (
      heights[z0 * grid + x0] * (1 - tx) * (1 - tz) +
      heights[z0 * grid + x1] * tx * (1 - tz) +
      heights[z1 * grid + x0] * (1 - tx) * tz +
      heights[z1 * grid + x1] * tx * tz
    )
  }

  return {
    meta,
    size,
    grid,
    base,
    edgeHeight,
    heights,
    satellite,
    // perspectiva aérea: o chão distante já nasce meio enevoado
    farColor: averageColor(satellite.image as CanvasImageSource).lerp(new THREE.Color(FOG_COLOR), 0.35),
    waterMask,
    trees: treesBuf ? new Float32Array(treesBuf) : null,
    sampleHeight,
  }
}
