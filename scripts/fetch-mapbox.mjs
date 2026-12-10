#!/usr/bin/env node
/**
 * Baixa UMA VEZ o satélite e o relevo de um quadrado em torno do loteamento
 * e "assa" em arquivos estáticos para a cena Three.js:
 *
 *   public/terrain/satellite.jpg         mosaico de satélite recortado exatamente no bbox
 *   public/terrain/elevation.bin         Float32 LE, GRID×GRID, altitude em metros (linha 0 = norte)
 *   public/terrain/elevation-preview.png heightmap normalizado (só para inspeção)
 *   public/terrain/meta.json             bbox, tamanho em metros, min/max de altitude, fontes
 *
 * Fontes (com fallback automático):
 *   Satélite: 1) Mapbox Raster Tiles (mapbox.satellite)
 *             2) Mapbox Static Images API (estilo satellite-v9), se a conta não tiver
 *                acesso aos raster tiles (a Mapbox responde 429 com x-rate-limit-limit: -1)
 *   Relevo:   1) Mapbox Terrain-RGB
 *             2) AWS Terrain Tiles / Terrarium (SRTM, dados abertos, sem token)
 *
 * Uso:  npm run fetch:terrain
 *       npm run fetch:terrain -- --size 3000 --zoom 17 --dem-zoom 14 --grid 513
 *
 * Token: MAPBOX_TOKEN no .env (carregado via `node --env-file=.env`).
 * Tiles/imagens brutos ficam em .cache/ para não baixar de novo.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = path.join(ROOT, 'public', 'terrain')
const CACHE_DIR = path.join(ROOT, '.cache')

// ---------- parâmetros ----------
const args = {}
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i]
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[++i]
}
const CENTER = {
  lat: Number(args.lat ?? -23.168524),
  lng: Number(args.lng ?? -49.385022),
}
const SIZE_M = Number(args.size ?? 3000) // lado do quadrado, em metros de chão
const SAT_ZOOM = Number(args.zoom ?? 17) // em tiles de 512 px @2x: 17 ≈ 0,55 m/px · 18 ≈ 0,27 m/px
const DEM_ZOOM = Number(args['dem-zoom'] ?? 14) // relevo: SRTM ~30 m, z14 já sobra
const GRID = Number(args.grid ?? 513) // vértices por lado da malha de relevo
const MAX_TEX = 8192 // teto de textura (GPUs mobile)
const CONCURRENCY = 4

const TOKEN = process.env.MAPBOX_TOKEN?.trim()
if (!TOKEN || !TOKEN.startsWith('pk.') || TOKEN.length < 60) {
  console.error(
    '✖ MAPBOX_TOKEN ausente ou inválido no .env.\n' +
      '  Crie um token público (começa com "pk.eyJ…", ~90 caracteres) em\n' +
      '  https://account.mapbox.com/access-tokens/ e cole em .env:\n' +
      '  MAPBOX_TOKEN=pk.eyJ...',
  )
  process.exit(1)
}
const hide = (s) => s.replaceAll(TOKEN, '***')

// ---------- Web Mercator ----------
const R = 6378137
const WORLD_M = 2 * Math.PI * R
const toMerc = ({ lat, lng }) => ({
  x: (R * lng * Math.PI) / 180,
  y: R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)),
})
const fromMerc = ({ x, y }) => ({
  lng: (x / R) * (180 / Math.PI),
  lat: (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI),
})
/** mercator (m) -> pixel global, para um mundo de `worldPx` pixels de lado */
const mercToPx = ({ x, y }, worldPx) => ({
  px: ((x + WORLD_M / 2) * worldPx) / WORLD_M,
  py: ((WORLD_M / 2 - y) * worldPx) / WORLD_M,
})
const pxToMerc = (px, py, worldPx) => ({
  x: (px * WORLD_M) / worldPx - WORLD_M / 2,
  y: WORLD_M / 2 - (py * WORLD_M) / worldPx,
})

// bbox quadrado em metros de chão -> metros mercator (escala 1/cos(lat))
const c = toMerc(CENTER)
const half = SIZE_M / 2 / Math.cos((CENTER.lat * Math.PI) / 180)
const NW = { x: c.x - half, y: c.y + half }
const SE = { x: c.x + half, y: c.y - half }
const sw = fromMerc({ x: NW.x, y: SE.y })
const ne = fromMerc({ x: SE.x, y: NW.y })

// ---------- download com cache, retry e detecção de bloqueio ----------
class BlockedError extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchCached(url, cacheFile) {
  try {
    return await fs.readFile(cacheFile)
  } catch {}
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch(url)
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer())
      await fs.mkdir(path.dirname(cacheFile), { recursive: true })
      await fs.writeFile(cacheFile, buf)
      return buf
    }
    if (res.status === 401 || res.status === 403) {
      throw new BlockedError(`HTTP ${res.status} (token sem permissão para ${new URL(url).pathname.split('/').slice(0, 3).join('/')})`)
    }
    // limite -1 = API não liberada para a conta (não adianta esperar)
    if (res.status === 429 && res.headers.get('x-rate-limit-limit') === '-1') {
      throw new BlockedError('HTTP 429 com x-rate-limit-limit -1 (API não liberada para esta conta)')
    }
    if (res.status === 404) return null // tile inexistente
    const retryAfter = Number(res.headers.get('retry-after'))
    await sleep(retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt)
  }
  throw new Error(`Falha ao baixar ${hide(url)}`)
}

async function pool(items, worker, label) {
  const results = new Array(items.length)
  let next = 0
  let done = 0
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        results[i] = await worker(items[i], i)
        process.stdout.write(`\r  ${++done}/${items.length} ${label}`)
      }
    }),
  )
  process.stdout.write('\n')
  return results
}

/**
 * Costura imagens de uma grade regular no espaço de pixels global e recorta no bbox.
 * `cells`: [{ col, row, buf }] com imagens de `cellPx` px; `origin`: pixel global do canto NO da célula (0,0).
 * Retorna raw RGB { data, width, height }.
 */
async function stitchAndCrop({ cells, cols, rows, cellPx, origin, worldPx, decodeRaw }) {
  const composites = []
  for (const { col, row, buf } of cells) {
    if (!buf) continue
    // PNGs de relevo: decodifica sem nenhuma conversão de cor/gama
    const input = decodeRaw ? await sharp(buf).removeAlpha().raw().toBuffer() : await sharp(buf).removeAlpha().toBuffer()
    composites.push({
      input,
      raw: decodeRaw ? { width: cellPx, height: cellPx, channels: 3 } : undefined,
      left: col * cellPx,
      top: row * cellPx,
    })
  }
  const a = mercToPx(NW, worldPx)
  const b = mercToPx(SE, worldPx)
  const left = Math.round(a.px - origin.px)
  const top = Math.round(a.py - origin.py)
  const width = Math.round(b.px - a.px)
  const height = Math.round(b.py - a.py)

  const W = cols * cellPx
  const H = rows * cellPx
  // o composite do sharp pode devolver RGBA: lê o nº real de canais e só então tira o alfa
  const { data: canvas, info } = await sharp({
    create: { width: W, height: H, channels: 3, background: { r: 0, g: 0, b: 0 } },
  })
    .composite(composites)
    .raw()
    .toBuffer({ resolveWithObject: true })
  const data = await sharp(canvas, { raw: { width: W, height: H, channels: info.channels } })
    .extract({ left, top, width, height })
    .removeAlpha()
    .raw()
    .toBuffer()
  return { data, width, height }
}

/** Mosaico de tiles XYZ (`tilePx` px por tile no zoom `z`). */
async function tileMosaic({ name, z, tilePx, ext, urlFor, decodeRaw }) {
  const worldPx = tilePx * 2 ** z
  const a = mercToPx(NW, worldPx)
  const b = mercToPx(SE, worldPx)
  const tx0 = Math.floor(a.px / tilePx)
  const ty0 = Math.floor(a.py / tilePx)
  const cols = Math.floor(b.px / tilePx) - tx0 + 1
  const rows = Math.floor(b.py / tilePx) - ty0 + 1
  const tiles = []
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) tiles.push({ col, row })
  console.log(`  ${name}: z${z}, ${cols}×${rows} = ${tiles.length} tiles`)

  // testa o primeiro tile antes de disparar o resto (detecta bloqueio cedo)
  const cacheOf = ({ col, row }) => path.join(CACHE_DIR, name, String(z), `${tx0 + col}_${ty0 + row}.${ext}`)
  await fetchCached(urlFor(z, tx0, ty0), cacheOf(tiles[0]))

  const bufs = await pool(tiles, (t) => fetchCached(urlFor(z, tx0 + t.col, ty0 + t.row), cacheOf(t)), 'tiles')
  return stitchAndCrop({
    cells: tiles.map((t, i) => ({ ...t, buf: bufs[i] })),
    cols,
    rows,
    cellPx: tilePx,
    origin: { px: tx0 * tilePx, py: ty0 * tilePx },
    worldPx,
    decodeRaw,
  })
}

/**
 * Mosaico pela Static Images API: grade de imagens 1280×1280@2x centradas em pontos
 * exatos do espaço de pixels, sem logo/atribuição (a atribuição vai no rodapé do site).
 * Zoom estático z (mundo de 512·2^z px lógicos) @2x == raster z+1 @2x em resolução.
 */
async function staticMosaic({ z }) {
  const LOGICAL = 1280
  const worldLogical = 512 * 2 ** z
  const a = mercToPx(NW, worldLogical)
  const b = mercToPx(SE, worldLogical)
  const cols = Math.ceil((b.px - a.px) / LOGICAL)
  const rows = Math.ceil((b.py - a.py) / LOGICAL)
  const origin = { px: Math.floor(a.px), py: Math.floor(a.py) }
  const cells = []
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) cells.push({ col, row })
  console.log(`  satellite (static): z${z}@2x, ${cols}×${rows} = ${cells.length} imagens`)

  const bufs = await pool(
    cells,
    ({ col, row }) => {
      const m = pxToMerc(origin.px + (col + 0.5) * LOGICAL, origin.py + (row + 0.5) * LOGICAL, worldLogical)
      const { lat, lng } = fromMerc(m)
      const url =
        `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/` +
        `${lng.toFixed(7)},${lat.toFixed(7)},${z},0,0/${LOGICAL}x${LOGICAL}@2x` +
        `?logo=false&attribution=false&access_token=${TOKEN}`
      const key = `${z}_${origin.px + col * LOGICAL}_${origin.py + row * LOGICAL}.jpg`
      return fetchCached(url, path.join(CACHE_DIR, 'satellite-static', key))
    },
    'imagens',
  )
  // em @2x tudo dobra: célula = 2560 px, mundo = 2× maior
  return stitchAndCrop({
    cells: cells.map((cl, i) => ({ ...cl, buf: bufs[i] })),
    cols,
    rows,
    cellPx: LOGICAL * 2,
    origin: { px: origin.px * 2, py: origin.py * 2 },
    worldPx: worldLogical * 2,
  })
}

async function withFallback(label, attempts) {
  for (const [name, run] of attempts) {
    try {
      console.log(`▸ ${label} via ${name}`)
      return { result: await run(), source: name }
    } catch (err) {
      if (!(err instanceof BlockedError)) throw err
      console.warn(`  ⚠ ${name} indisponível: ${err.message}`)
    }
  }
  throw new Error(`Nenhuma fonte disponível para ${label}.`)
}

// ---------- execução ----------
console.log(
  `Centro ${CENTER.lat}, ${CENTER.lng} · ${SIZE_M} m × ${SIZE_M} m\n` +
    `bbox SW ${sw.lat.toFixed(6)}, ${sw.lng.toFixed(6)}  NE ${ne.lat.toFixed(6)}, ${ne.lng.toFixed(6)}`,
)
await fs.mkdir(OUT_DIR, { recursive: true })

// 1) satélite
const { result: sat, source: satSource } = await withFallback('satélite', [
  [
    'Mapbox Raster Tiles',
    () =>
      tileMosaic({
        name: 'satellite',
        z: SAT_ZOOM,
        tilePx: 512,
        ext: 'jpg',
        urlFor: (z, x, y) => `https://api.mapbox.com/v4/mapbox.satellite/${z}/${x}/${y}@2x.jpg90?access_token=${TOKEN}`,
      }),
  ],
  ['Mapbox Static Images', () => staticMosaic({ z: SAT_ZOOM - 1 })],
])
const satSize = Math.min(MAX_TEX, sat.width)
await sharp(sat.data, { raw: { width: sat.width, height: sat.height, channels: 3 } })
  .resize(satSize, satSize, { fit: 'fill' })
  .jpeg({ quality: 88, mozjpeg: true })
  .toFile(path.join(OUT_DIR, 'satellite.jpg'))
console.log(`  ✔ satellite.jpg ${satSize}×${satSize} (origem ${sat.width}×${sat.height}, ${(SIZE_M / satSize).toFixed(2)} m/px)`)

// 2) relevo
const decoders = {
  'Mapbox Terrain-RGB': (r, g, b) => -10000 + (r * 65536 + g * 256 + b) * 0.1,
  'AWS Terrarium': (r, g, b) => r * 256 + g + b / 256 - 32768,
}
const { result: dem, source: demSource } = await withFallback('relevo', [
  [
    'Mapbox Terrain-RGB',
    () =>
      tileMosaic({
        name: 'terrain-rgb',
        z: DEM_ZOOM,
        tilePx: 512,
        ext: 'png',
        decodeRaw: true,
        urlFor: (z, x, y) => `https://api.mapbox.com/v4/mapbox.terrain-rgb/${z}/${x}/${y}@2x.pngraw?access_token=${TOKEN}`,
      }),
  ],
  [
    'AWS Terrarium',
    () =>
      tileMosaic({
        name: 'terrarium',
        z: DEM_ZOOM,
        tilePx: 256,
        ext: 'png',
        decodeRaw: true,
        urlFor: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
      }),
  ],
])
const decode = decoders[demSource]
const heights = new Float32Array(dem.width * dem.height)
for (let i = 0; i < heights.length; i++) heights[i] = decode(dem.data[i * 3], dem.data[i * 3 + 1], dem.data[i * 3 + 2])

// reamostra (bilinear) para GRID×GRID: interpola a altura decodificada, nunca o RGB
const grid = new Float32Array(GRID * GRID)
let min = Infinity
let max = -Infinity
for (let j = 0; j < GRID; j++) {
  const fy = (j / (GRID - 1)) * (dem.height - 1)
  const y0 = Math.floor(fy)
  const y1 = Math.min(y0 + 1, dem.height - 1)
  const ty = fy - y0
  for (let i = 0; i < GRID; i++) {
    const fx = (i / (GRID - 1)) * (dem.width - 1)
    const x0 = Math.floor(fx)
    const x1 = Math.min(x0 + 1, dem.width - 1)
    const tx = fx - x0
    const h =
      heights[y0 * dem.width + x0] * (1 - tx) * (1 - ty) +
      heights[y0 * dem.width + x1] * tx * (1 - ty) +
      heights[y1 * dem.width + x0] * (1 - tx) * ty +
      heights[y1 * dem.width + x1] * tx * ty
    grid[j * GRID + i] = h
    if (h < min) min = h
    if (h > max) max = h
  }
}
await fs.writeFile(path.join(OUT_DIR, 'elevation.bin'), Buffer.from(grid.buffer))
const preview = Buffer.alloc(GRID * GRID)
for (let i = 0; i < grid.length; i++) preview[i] = Math.round(((grid[i] - min) / (max - min || 1)) * 255)
await sharp(preview, { raw: { width: GRID, height: GRID, channels: 1 } })
  .png()
  .toFile(path.join(OUT_DIR, 'elevation-preview.png'))
console.log(`  ✔ elevation.bin ${GRID}×${GRID} · altitude ${min.toFixed(1)}–${max.toFixed(1)} m`)

// 3) metadados para a cena
const meta = {
  center: CENTER,
  sizeMeters: SIZE_M,
  bbox: { west: sw.lng, south: sw.lat, east: ne.lng, north: ne.lat },
  satellite: { file: 'satellite.jpg', width: satSize, height: satSize, source: satSource },
  elevation: {
    file: 'elevation.bin',
    format: 'float32le',
    grid: GRID,
    rowOrder: 'north-to-south',
    source: demSource,
    minMeters: min,
    maxMeters: max,
  },
  attribution:
    '© Mapbox © OpenStreetMap' + (demSource === 'AWS Terrarium' ? ' · Relevo: SRTM/NASA via AWS Terrain Tiles' : ''),
  generatedAt: new Date().toISOString(),
}
await fs.writeFile(path.join(OUT_DIR, 'meta.json'), JSON.stringify(meta, null, 2))
console.log(`  ✔ meta.json (satélite: ${satSource} · relevo: ${demSource})\nPronto.`)
