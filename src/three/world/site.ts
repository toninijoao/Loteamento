import geojsonRaw from '../../data/loteamento.geojson?raw'
import type { TerrainMeta, WorldData } from './loadWorld'

/** Propriedades de um lote (modelo de dados do briefing). */
export type Lote = {
  id: string
  quadra: string
  numero: number
  area_m2: number
  tipo: 'residencial' | 'misto'
  status: 'disponivel' | 'reservado' | 'vendido'
  frente_rua: string
  modelo_casa: 'terrea' | 'sobrado' | 'comercial'
}
export type Area = { id: string; nome: string; tipo: 'verde' | 'institucional' | 'existente' }

type Ring = [number, number][]
type Feature =
  | { properties: { kind: 'contorno' }; geometry: { coordinates: [Ring] } }
  | { properties: { kind: 'quadra'; quadra: string }; geometry: { coordinates: [Ring] } }
  | { properties: { kind: 'lote' } & Lote; geometry: { coordinates: [Ring] } }
  | { properties: { kind: 'area' } & Area; geometry: { coordinates: [Ring] } }

/** polígono em metros locais [x, z], sem o ponto de fechamento */
export type Poly = [number, number][]

export type SiteData = {
  outline: Poly
  quadras: { quadra: string; poly: Poly }[]
  lotes: (Lote & { poly: Poly })[]
  areas: (Area & { poly: Poly })[]
  /** altura do "chão" do loteamento (plano ajustado ao relevo) */
  groundY: (x: number, z: number) => number
  center: [number, number]
}

const geojson = JSON.parse(geojsonRaw) as { features: Feature[] }

/** WGS84 -> metros locais, na mesma projeção (Web Mercator) do recorte de satélite. */
export function makeProjection(meta: TerrainMeta) {
  const { west: W, east: E, north: N, south: S } = meta.bbox
  const size = meta.sizeMeters
  const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
  const yN = mercY(N), yS = mercY(S)
  return ([lng, lat]: [number, number]): [number, number] => [
    ((lng - W) / (E - W) - 0.5) * size,
    ((yN - mercY(lat)) / (yN - yS) - 0.5) * size,
  ]
}

export function pointInPoly(x: number, z: number, poly: Poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

function distToPoly(x: number, z: number, poly: Poly) {
  let d = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j], [bx, bz] = poly[i]
    const vx = bx - ax, vz = bz - az
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)))
    d = Math.min(d, Math.hypot(x - ax - t * vx, z - az - t * vz))
  }
  return d
}

/** Faixa em volta do contorno que ainda fica no plano, e a faixa de transição para o relevo. */
const FLAT_MARGIN = 18
const BLEND = 70

/**
 * Lê o GeoJSON, projeta para metros locais e aplaina o relevo sob o loteamento
 * (o terreno é plano; o SRTM de 30 m traz ruído de alguns metros). O plano é um
 * ajuste por mínimos quadrados ao relevo dentro do contorno, então o corte/aterro
 * é mínimo. Altera `world.heights` no lugar: chame antes de montar o Terrain.
 */
export function prepareSite(world: WorldData): SiteData {
  const project = makeProjection(world.meta)
  const toPoly = (ring: Ring): Poly => ring.slice(0, -1).map(project)

  let outline: Poly = []
  const quadras: SiteData['quadras'] = []
  const lotes: SiteData['lotes'] = []
  const areas: SiteData['areas'] = []
  for (const f of geojson.features) {
    const poly = toPoly(f.geometry.coordinates[0])
    const p = f.properties
    if (p.kind === 'contorno') outline = poly
    else if (p.kind === 'quadra') quadras.push({ quadra: p.quadra, poly })
    else if (p.kind === 'lote') {
      const { kind: _k, ...lote } = p
      lotes.push({ ...lote, poly })
    } else if (p.kind === 'area') {
      const { kind: _k, ...area } = p
      areas.push({ ...area, poly })
    }
  }

  const { grid, size, heights } = world
  const coord = (i: number) => (i / (grid - 1) - 0.5) * size
  const index = (m: number) => Math.round((m / size + 0.5) * (grid - 1))
  const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1])
  const pad = FLAT_MARGIN + BLEND
  const i0 = Math.max(0, index(Math.min(...xs) - pad)), i1 = Math.min(grid - 1, index(Math.max(...xs) + pad))
  const j0 = Math.max(0, index(Math.min(...zs) - pad)), j1 = Math.min(grid - 1, index(Math.max(...zs) + pad))

  // plano h = a·x + b·z + c por mínimos quadrados (equações normais 3×3)
  let sxx = 0, sxz = 0, szz = 0, sx = 0, sz = 0, n = 0, sxh = 0, szh = 0, sh = 0
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const x = coord(i), z = coord(j)
      if (!pointInPoly(x, z, outline)) continue
      const h = heights[j * grid + i]
      sxx += x * x; sxz += x * z; szz += z * z; sx += x; sz += z; n++
      sxh += x * h; szh += z * h; sh += h
    }
  const M = [
    [sxx, sxz, sx],
    [sxz, szz, sz],
    [sx, sz, n],
  ]
  const det3 = (m: number[][]) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  const D = det3(M)
  const rhs = [sxh, szh, sh]
  const solve = (col: number) => det3(M.map((r, k) => r.map((v, c) => (c === col ? rhs[k] : v)))) / D
  const [a, b, c] = Math.abs(D) > 1e-6 ? [solve(0), solve(1), solve(2)] : [0, 0, n ? sh / n : 0]
  const groundY = (x: number, z: number) => a * x + b * z + c

  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const x = coord(i), z = coord(j)
      const d = pointInPoly(x, z, outline) ? 0 : distToPoly(x, z, outline)
      if (d > FLAT_MARGIN + BLEND) continue
      const t = Math.min(1, Math.max(0, (d - FLAT_MARGIN) / BLEND))
      const s = t * t * (3 - 2 * t)
      const k = j * grid + i
      // um palmo abaixo do plano, para o chão próprio nunca brigar com o satélite
      heights[k] = (groundY(x, z) - 0.3) * (1 - s) + heights[k] * s
    }

  const cx = xs.reduce((s, v) => s + v, 0) / xs.length
  const cz = zs.reduce((s, v) => s + v, 0) / zs.length
  return { outline, quadras, lotes, areas, groundY, center: [cx, cz] }
}
