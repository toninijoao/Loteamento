#!/usr/bin/env node
/**
 * "Assa" os dados de ambiente a partir do satélite + relevo já baixados
 * (rode `npm run fetch:terrain` antes). Não usa rede.
 *
 *   public/terrain/water-mask.png        R = água (suave, para o shader) · G = id do corpo d'água
 *   public/terrain/elevation-carved.bin  relevo com o leito escavado sob a água (Float32, igual ao elevation.bin)
 *   public/terrain/trees.bin             Float32 [x, z, escala, variação] por árvore, em metros locais
 *   public/terrain/meta.json             ganha as chaves `water` e `trees`
 *
 * Máscara do rio: o polígono do OSM não estava acessível (Overpass), e uma máscara
 * tirada do próprio satélite casa pixel a pixel com a textura. Critérios:
 *   - cor: água tem B > R relativo ao verde ((B-R)/G alto); mata e pasto não
 *   - textura: água é lisa (desvio local de luminância baixo)
 *   - relevo: água está no fundo do vale (abaixo de --max-water-alt)
 * Depois: fechamento morfológico (pontes, barcos), descarte de manchas pequenas,
 * e nível próprio por corpo d'água (percentil baixo do relevo sob a mancha).
 *
 * Mata ciliar: pixels de mata (verde escuro e texturizado) a até --riparian m da água.
 *
 * Uso: npm run bake:env [-- --debug]   (--debug grava sobreposições em .cache/debug/)
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIR = path.join(ROOT, 'public', 'terrain')
const DEBUG_DIR = path.join(ROOT, '.cache', 'debug')

const args = {}
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i]
  if (!a.startsWith('--')) continue
  const next = process.argv[i + 1]
  args[a.slice(2)] = next && !next.startsWith('--') ? (i++, next) : true
}
const N = 1024 // resolução de trabalho (~2,9 m/px em 3 km)
const MAX_WATER_ALT = Number(args['max-water-alt'] ?? 545) // m; platô do loteamento ≈ 580 m
const MIN_WATER_AREA = Number(args['min-water-area'] ?? 15000) // m²; descarta açudes/sombras pequenas
const RIPARIAN_M = Number(args.riparian ?? 220) // faixa de mata ciliar a partir da margem
const TREE_SPACING = Number(args['tree-spacing'] ?? 7) // m entre candidatos a árvore
const MAX_TREE_RADIUS = Number(args['max-tree-radius'] ?? 1250) // m; além disso a borda some na névoa
const SITE_CLEAR_RADIUS = 260 // m em volta da origem (loteamento) sem árvores

const meta = JSON.parse(await fs.readFile(path.join(DIR, 'meta.json'), 'utf8'))
const SIZE = meta.sizeMeters
const PX = SIZE / N // metros por pixel de trabalho
const GRID = meta.elevation.grid
const elevRaw = new Float32Array((await fs.readFile(path.join(DIR, 'elevation.bin'))).buffer.slice(0))

// ---------- utilidades de grade ----------
const idx = (x, y) => y * N + x
/** altitude bilinear num ponto da grade de trabalho */
function elevAt(x, y, src = elevRaw) {
  const fx = (x / (N - 1)) * (GRID - 1)
  const fy = (y / (N - 1)) * (GRID - 1)
  const x0 = Math.floor(fx), y0 = Math.floor(fy)
  const x1 = Math.min(x0 + 1, GRID - 1), y1 = Math.min(y0 + 1, GRID - 1)
  const tx = fx - x0, ty = fy - y0
  return (
    src[y0 * GRID + x0] * (1 - tx) * (1 - ty) +
    src[y0 * GRID + x1] * tx * (1 - ty) +
    src[y1 * GRID + x0] * (1 - tx) * ty +
    src[y1 * GRID + x1] * tx * ty
  )
}
/** distância (em px) até o pixel "ligado" mais próximo — chamfer 3-4 em duas passadas */
function distanceField(on) {
  const d = new Float32Array(N * N).fill(1e9)
  for (let i = 0; i < N * N; i++) if (on[i]) d[i] = 0
  const step = (x, y, dx, dy, w) => {
    const xx = x + dx, yy = y + dy
    if (xx < 0 || yy < 0 || xx >= N || yy >= N) return
    const v = d[idx(xx, yy)] + w
    if (v < d[idx(x, y)]) d[idx(x, y)] = v
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      step(x, y, -1, 0, 1); step(x, y, 0, -1, 1); step(x, y, -1, -1, 1.414); step(x, y, 1, -1, 1.414)
    }
  for (let y = N - 1; y >= 0; y--)
    for (let x = N - 1; x >= 0; x--) {
      step(x, y, 1, 0, 1); step(x, y, 0, 1, 1); step(x, y, 1, 1, 1.414); step(x, y, -1, 1, 1.414)
    }
  return d
}
const dilate = (m, r) => { const d = distanceField(m); return Uint8Array.from(d, (v) => (v <= r ? 1 : 0)) }
const erode = (m, r) => { const inv = Uint8Array.from(m, (v) => 1 - v); return Uint8Array.from(dilate(inv, r), (v) => 1 - v) }
/** componentes conexos (4-vizinhança); devolve rótulos e áreas em px */
function components(m) {
  const label = new Int32Array(N * N)
  const areas = [0]
  const stack = []
  for (let s = 0; s < N * N; s++) {
    if (!m[s] || label[s]) continue
    const id = areas.length
    let area = 0
    label[s] = id
    stack.push(s)
    while (stack.length) {
      const i = stack.pop()
      area++
      const x = i % N, y = (i / N) | 0
      for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, y > 0 ? i - N : -1, y < N - 1 ? i + N : -1]) {
        if (j >= 0 && m[j] && !label[j]) { label[j] = id; stack.push(j) }
      }
    }
    areas.push(area)
  }
  return { label, areas }
}

// ---------- 1) atributos por pixel ----------
console.log(`▸ classificando ${N}×${N} (${PX.toFixed(2)} m/px)`)
const { data: rgb } = await sharp(path.join(DIR, meta.satellite.file))
  .resize(N, N, { kernel: 'lanczos3' })
  .blur(0.6)
  .raw()
  .toBuffer({ resolveWithObject: true })
const lum = new Float32Array(N * N)
for (let i = 0; i < N * N; i++) lum[i] = (rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2]) / 3
const texture = new Float32Array(N * N) // desvio-padrão local 5×5
for (let y = 0; y < N; y++)
  for (let x = 0; x < N; x++) {
    let s = 0, s2 = 0, n = 0
    for (let j = -2; j <= 2; j++)
      for (let k = -2; k <= 2; k++) {
        const yy = Math.min(N - 1, Math.max(0, y + j)), xx = Math.min(N - 1, Math.max(0, x + k))
        const v = lum[idx(xx, yy)]
        s += v; s2 += v * v; n++
      }
    texture[idx(x, y)] = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2))
  }

// ---------- 2) água ----------
// Histerese: sementes onde a água é inequívoca, crescendo só por vizinhos "parecidos
// com água". Evita que a mata escura (que também puxa para o azul) vire rio.
const blueness = new Float32Array(N * N)
const lowEnough = new Uint8Array(N * N)
for (let y = 0; y < N; y++)
  for (let x = 0; x < N; x++) {
    const i = idx(x, y)
    blueness[i] = (rgb[i * 3 + 2] - rgb[i * 3]) / (rgb[i * 3 + 1] + 1)
    lowEnough[i] = elevAt(x, y) < MAX_WATER_ALT ? 1 : 0
  }
const smooth = (i) => texture[i] < 4 + lum[i] * 0.06 // textura relativa ao brilho (mata escura também é "lisa")
const seed_ = (i) => lowEnough[i] && blueness[i] > 0.3 && lum[i] < 110 && smooth(i)
const grow = (i) => lowEnough[i] && blueness[i] > 0.16 && lum[i] < 120 && smooth(i)
let water = new Uint8Array(N * N)
{
  const stack = []
  for (let i = 0; i < N * N; i++) if (seed_(i)) { water[i] = 1; stack.push(i) }
  while (stack.length) {
    const i = stack.pop()
    const x = i % N, y = (i / N) | 0
    for (const j of [x > 0 ? i - 1 : -1, x < N - 1 ? i + 1 : -1, y > 0 ? i - N : -1, y < N - 1 ? i + N : -1]) {
      if (j >= 0 && !water[j] && grow(j)) { water[j] = 1; stack.push(j) }
    }
  }
}
// abre ruído e depois fecha pontes/barcos
water = dilate(erode(water, 1), 1)
water = erode(dilate(water, 3), 3)
// descarta manchas pequenas
let { label, areas } = components(water)
const minPx = MIN_WATER_AREA / (PX * PX)
for (let i = 0; i < N * N; i++) if (water[i] && areas[label[i]] < minPx) water[i] = 0
;({ label, areas } = components(water))

// nível por corpo d'água: percentil 15 do relevo sob a mancha (SRTM pega ruído/copas nas margens)
const bodies = []
for (let id = 1; id < areas.length; id++) {
  const hs = []
  let minX = N, minY = N, maxX = 0, maxY = 0
  for (let y = 0; y < N; y += 2)
    for (let x = 0; x < N; x += 2)
      if (label[idx(x, y)] === id) {
        hs.push(elevAt(x, y))
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
      }
  hs.sort((a, b) => a - b)
  bodies.push({
    id,
    levelMeters: +hs[Math.floor(hs.length * 0.15)].toFixed(2),
    areaM2: Math.round(areas[id] * PX * PX),
    // bbox em metros locais (x leste, z sul, origem no centro)
    bbox: [minX * PX - SIZE / 2, minY * PX - SIZE / 2, maxX * PX - SIZE / 2, maxY * PX - SIZE / 2].map(Math.round),
  })
}
// ids sequenciais, maiores primeiro
bodies.sort((a, b) => b.areaM2 - a.areaM2)
const remap = new Map(bodies.map((b, i) => [b.id, i + 1]))
bodies.forEach((b, i) => (b.id = i + 1))
for (let i = 0; i < N * N; i++) label[i] = water[i] ? remap.get(label[i]) : 0
console.log(`  ${bodies.length} corpos d'água:`)
for (const b of bodies) console.log(`   #${b.id} nível ${b.levelMeters} m · ${(b.areaM2 / 1e4).toFixed(1)} ha`)

// canal G: id do corpo mais próximo, estendido 12 px além da margem — assim a
// interpolação linear do canal R na margem nunca lê um id errado
const idGrow = new Uint8Array(N * N)
{
  const dist = new Float32Array(N * N).fill(1e9)
  for (let i = 0; i < N * N; i++) if (label[i]) { dist[i] = 0; idGrow[i] = label[i] }
  const pass = (order) => {
    for (const [x, y] of order()) {
      const i = idx(x, y)
      for (const [dx, dy, w] of [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1]]) {
        const xx = x + dx, yy = y + dy
        if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue
        const j = idx(xx, yy)
        if (dist[j] + w < dist[i]) { dist[i] = dist[j] + w; idGrow[i] = idGrow[j] }
      }
    }
  }
  pass(function* () { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) yield [x, y] })
  pass(function* () { for (let y = N - 1; y >= 0; y--) for (let x = N - 1; x >= 0; x--) yield [x, y] })
  for (let i = 0; i < N * N; i++) if (dist[i] > 12) idGrow[i] = 0
}

// máscara suave (R) e id (G)
// o sharp pode devolver 3 canais mesmo com entrada de 1: força um canal e confere
const soft = await sharp(Buffer.from(water.map((v) => v * 255)), { raw: { width: N, height: N, channels: 1 } })
  .blur(1.2)
  .extractChannel(0)
  .raw()
  .toBuffer()
if (soft.length !== N * N) throw new Error(`máscara suave com tamanho inesperado: ${soft.length}`)
const maskRGB = Buffer.alloc(N * N * 3)
for (let i = 0; i < N * N; i++) {
  maskRGB[i * 3] = soft[i]
  maskRGB[i * 3 + 1] = idGrow[i] * 32
}
await sharp(maskRGB, { raw: { width: N, height: N, channels: 3 } }).png().toFile(path.join(DIR, 'water-mask.png'))
console.log('  ✔ water-mask.png')

// ---------- 3) relevo escavado ----------
// o leito fica 3 m abaixo do nível; a margem desce suavemente numa faixa de ~25 m
const waterDist = distanceField(water)
const carved = new Float32Array(elevRaw)
for (let j = 0; j < GRID; j++)
  for (let i = 0; i < GRID; i++) {
    const x = Math.round((i / (GRID - 1)) * (N - 1))
    const y = Math.round((j / (GRID - 1)) * (N - 1))
    const d = waterDist[idx(x, y)] * PX
    const id = idGrow[idx(x, y)]
    if (!id || d > 25) continue
    const level = bodies[id - 1].levelMeters
    const t = d <= 0 ? 1 : 1 - d / 25
    const target = level - 3 + (1 - t) * 4 // na água: nível-3; na borda da faixa: nível+1
    const k = j * GRID + i
    if (carved[k] > target) carved[k] = carved[k] * (1 - t) + target * t
  }
await fs.writeFile(path.join(DIR, 'elevation-carved.bin'), Buffer.from(carved.buffer))
console.log('  ✔ elevation-carved.bin')

// ---------- 4) mata ciliar ----------
const forest = new Uint8Array(N * N)
for (let i = 0; i < N * N; i++) {
  const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2]
  const blue = (b - r) / (g + 1)
  forest[i] = !water[i] && g >= r && g >= b * 0.95 && lum[i] < 72 && blue < 0.3 && texture[i] > 4 && waterDist[i] * PX < RIPARIAN_M ? 1 : 0
}
// limpa ruído (cafezal em linhas também é verde-escuro e texturizado, mas fica longe do rio)
const forestClean = dilate(erode(forest, 1), 1)

// amostragem em grade com jitter determinístico
let seed = 1337
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const trees = []
const stepPx = TREE_SPACING / PX
for (let gy = 0; gy < N; gy += stepPx)
  for (let gx = 0; gx < N; gx += stepPx) {
    const x = Math.min(N - 1, Math.round(gx + (rand() - 0.5) * stepPx))
    const y = Math.min(N - 1, Math.round(gy + (rand() - 0.5) * stepPx))
    const jitterKeep = rand()
    if (!forestClean[idx(x, y)] || jitterKeep < 0.12) continue
    const lx = x * PX - SIZE / 2
    const lz = y * PX - SIZE / 2
    const r = Math.hypot(lx, lz)
    if (r > MAX_TREE_RADIUS || r < SITE_CLEAR_RADIUS) continue
    // mais perto da água, árvores maiores
    const near = 1 - Math.min(1, (waterDist[idx(x, y)] * PX) / RIPARIAN_M)
    trees.push(lx, lz, 0.75 + rand() * 0.5 + near * 0.25, rand())
  }
await fs.writeFile(path.join(DIR, 'trees.bin'), Buffer.from(new Float32Array(trees).buffer))
console.log(`  ✔ trees.bin (${trees.length / 4} árvores)`)

// ---------- 5) meta ----------
meta.elevation.rawFile = 'elevation.bin'
meta.elevation.file = 'elevation-carved.bin'
meta.water = {
  mask: 'water-mask.png',
  size: N,
  method: 'satélite (cor + textura) + relevo',
  bodies,
}
meta.trees = { file: 'trees.bin', stride: 4, count: trees.length / 4, layout: ['x', 'z', 'scale', 'variation'] }
await fs.writeFile(path.join(DIR, 'meta.json'), JSON.stringify(meta, null, 2))
console.log('  ✔ meta.json')

// ---------- debug ----------
if (args.debug) {
  await fs.mkdir(DEBUG_DIR, { recursive: true })
  const ov = Buffer.from(rgb)
  for (let i = 0; i < N * N; i++) {
    if (water[i]) { ov[i * 3] = 40; ov[i * 3 + 1] = 140; ov[i * 3 + 2] = 255 }
    else if (forestClean[i]) { ov[i * 3] = 255; ov[i * 3 + 1] = 60; ov[i * 3 + 2] = 160 }
  }
  for (let t = 0; t < trees.length; t += 4) {
    const x = Math.round((trees[t] + SIZE / 2) / PX), y = Math.round((trees[t + 1] + SIZE / 2) / PX)
    const i = idx(Math.min(N - 1, x), Math.min(N - 1, y))
    ov[i * 3] = 255; ov[i * 3 + 1] = 255; ov[i * 3 + 2] = 0
  }
  await sharp(ov, { raw: { width: N, height: N, channels: 3 } }).png().toFile(path.join(DEBUG_DIR, 'overlay.png'))
  console.log(`  debug: ${path.join(DEBUG_DIR, 'overlay.png')}`)
}
console.log('Pronto.')
