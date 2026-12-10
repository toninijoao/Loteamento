#!/usr/bin/env node
/**
 * Digitalização do loteamento: quadras, lotes e áreas especiais -> GeoJSON.
 *
 * A geometria foi lida de public/ref/mapa-infraestrutura.png (1920×1357) e está
 * escrita aqui em PIXELS DO MAPA (x para a direita, y para baixo). O mapa é
 * esquemático, mas está quase em escala (~0,49 m/px: lote de 160 m² ≈ 8×22 m,
 * de 250 m² ≈ 11×27 m), então basta uma transformação de similaridade
 * (escala + rotação + translação) para assentá-lo sobre o satélite.
 *
 * A transformação vem de dois pontos de controle (CONTROL), em metros locais da
 * cena (origem no centro do recorte, +X leste, +Z sul). Para reajustar o
 * encaixe, mexa só neles e rode de novo com --preview, que grava a sobreposição
 * em .cache/debug/lotes-sobre-satelite.jpg.
 *
 *   src/data/loteamento.geojson   FeatureCollection (WGS84, [lng, lat]):
 *     kind = "contorno" | "quadra" | "lote" | "area"
 *     lote: id, quadra, numero, area_m2, tipo, status, frente_rua, modelo_casa
 *
 * Uso: npm run digitize [-- --preview]
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const meta = JSON.parse(await fs.readFile(path.join(ROOT, 'public/terrain/meta.json'), 'utf8'))
const PREVIEW = process.argv.includes('--preview')

// ---------------------------------------------------------------------------
// 1) encaixe mapa -> satélite
// ---------------------------------------------------------------------------
/**
 * Pontos de controle: [pixel do mapa] -> [x, z] em metros locais.
 *  - SO: encontro da Rua dos Advogados com o limite sul da quadra A, junto à rodovia
 *  - SE: fim da Rua Claudemir A. L. Cardoso no limite sul (Área Verde 04)
 */
const CONTROL = [
  { map: [120, 380], local: [-42, 102] },
  { map: [1770, 575], local: [774, 54] },
]

// similaridade em números complexos: local = A·(map − m0) + l0
const [c0, c1] = CONTROL
const dmx = c1.map[0] - c0.map[0], dmy = c1.map[1] - c0.map[1]
const dlx = c1.local[0] - c0.local[0], dlz = c1.local[1] - c0.local[1]
const den = dmx * dmx + dmy * dmy
const Ar = (dlx * dmx + dlz * dmy) / den
const Ai = (dlz * dmx - dlx * dmy) / den
const SCALE = Math.hypot(Ar, Ai) // m por pixel do mapa

const mapToLocal = ([x, y]) => {
  const u = x - c0.map[0], v = y - c0.map[1]
  return [Ar * u - Ai * v + c0.local[0], Ai * u + Ar * v + c0.local[1]]
}

// metros locais <-> WGS84 (mesma projeção do recorte: Web Mercator sobre o bbox)
const { west: W, east: E, north: N, south: S } = meta.bbox
const SIZE = meta.sizeMeters
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
const invMercY = (y) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI
const yN = mercY(N), yS = mercY(S)
const localToLngLat = ([x, z]) => {
  const lng = W + (x / SIZE + 0.5) * (E - W)
  const lat = invMercY(yN - (z / SIZE + 0.5) * (yN - yS))
  return [+lng.toFixed(7), +lat.toFixed(7)]
}
const toRing = (mapPoly) => {
  const ring = mapPoly.map((p) => localToLngLat(mapToLocal(p)))
  ring.push(ring[0])
  return ring
}

// ---------------------------------------------------------------------------
// 2) geometria em pixels do mapa
// ---------------------------------------------------------------------------
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const lerp = (a, b, t) => a + (b - a) * t
/** x de uma aresta inclinada (p -> q) na altura y */
const edgeX = (p, q) => (y) => lerp(p[0], q[0], (y - p[1]) / (q[1] - p[1]))

/** n lotes lado a lado (oeste -> leste) */
const row = (x0, x1, y0, y1, n) =>
  Array.from({ length: n }, (_, i) => rect(lerp(x0, x1, i / n), y0, lerp(x0, x1, (i + 1) / n), y1))

/** n lotes empilhados (norte -> sul); left/right podem ser números ou arestas inclinadas */
const stack = (left, right, y0, y1, n) => {
  const L = typeof left === 'number' ? () => left : left
  const R = typeof right === 'number' ? () => right : right
  return Array.from({ length: n }, (_, i) => {
    const ya = lerp(y0, y1, i / n), yb = lerp(y0, y1, (i + 1) / n)
    return [[L(ya), ya], [R(ya), ya], [R(yb), yb], [L(yb), yb]]
  })
}

/**
 * Quadra de duas fileiras, como B, E, F, J e I no mapa:
 *   01 = ponta oeste de baixo, 02 = ponta oeste de cima,
 *   03.. fileira de cima (oeste -> leste), depois a coluna leste (norte -> sul),
 *   depois a fileira de baixo (leste -> oeste).
 */
function doubleBlock(o) {
  const L = typeof o.west === 'number' ? () => o.west : o.west
  const R = typeof o.east === 'number' ? () => o.east : o.east
  const lots = []
  lots.push([[L(o.ym), o.ym], [o.xwBottom, o.ym], [o.xwBottom, o.y1], [L(o.y1), o.y1]]) // 01
  lots.push([[L(o.y0), o.y0], [o.xwTop, o.y0], [o.xwTop, o.ym], [L(o.ym), o.ym]]) // 02
  lots.push(...row(o.xwTop, o.xe, o.y0, o.ym, o.nTop))
  lots.push(...stack(o.xe, R, o.y0, o.y1, o.nEast))
  lots.push(...row(o.xwBottom, o.xe, o.ym, o.y1, o.nBottom).reverse())
  const front = [o.ruaW, o.ruaW, ...Array(o.nTop).fill(o.ruaN), ...Array(o.nEast).fill(o.ruaE), ...Array(o.nBottom).fill(o.ruaS)]
  return lots.map((poly, i) => ({ poly, numero: i + 1, frente: front[i] }))
}

const singleRow = (x0, x1, y0, y1, n, rua, first = 1) =>
  row(x0, x1, y0, y1, n).map((poly, i) => ({ poly, numero: first + i, frente: rua }))

/** Quadras: lotes, números mistos e área nominal (o mapa traz 160 m² e 250 m²). */
const QUADRAS = [
  { id: 'C', area: 160, mistos: [1, 15, 16, 17, 18, 19], parts: [singleRow(146, 477, 143, 186, 19, 'Rua 02')] },
  { id: 'D', area: 160, mistos: [1, 2, 3, 4], parts: [singleRow(506, 732, 143, 186, 13, 'Rua 02')] },
  {
    id: 'B', area: 160, mistos: [1, 2, 12, 13, 14, 15],
    parts: [doubleBlock({ west: 146, xwTop: 166, xwBottom: 166, xe: 319.6, east: 371.5, y0: 216.5, ym: 260.8, y1: 305, nTop: 9, nEast: 4, nBottom: 9, ruaW: 'Rua 01', ruaN: 'Rua 02', ruaE: 'Rua 04', ruaS: 'Rua 03' })],
  },
  { id: 'A', area: 160, mistos: [1, 13], parts: [singleRow(146.5, 394.6, 333.8, 378, 13, 'Rua 03')] },
  {
    id: 'E', area: 160, mistos: [1, 2, 16, 17, 18, 19],
    parts: [doubleBlock({ west: edgeX([620.8, 212.7], [666.9, 308.8]), xwTop: 661, xwBottom: 678.5, xe: 886, east: 928.5, y0: 212.7, ym: 260.8, y1: 308.8, nTop: 13, nEast: 4, nBottom: 12, ruaW: 'Rua 06', ruaN: 'Rua 02', ruaE: 'Rua 08', ruaS: 'Rua 07' })],
  },
  {
    id: 'F', area: 160, mistos: [1, 2, 16, 17, 18, 19],
    parts: [doubleBlock({ west: 945.8, xwTop: 970.8, xwBottom: 970.8, xe: 1193.8, east: 1238, y0: 212.7, ym: 260.8, y1: 308.8, nTop: 13, nEast: 4, nBottom: 13, ruaW: 'Rua 08', ruaN: 'Rua 02', ruaE: 'Rua 09', ruaS: 'Rua 07' })],
  },
  {
    // G aparece em três pedaços no mapa: a cunha junto à Área Verde 01 (lote 01),
    // a faixa ao sul da Rua 07 (02–14) e a coluna ao longo da Rua 09 (15–23, ~250 m²)
    id: 'G', area: 160, area250: [15, 16, 17, 18, 19, 20, 21, 22, 23], mistos: [1, 13, 14],
    parts: [
      [{ poly: [[404.2, 287.7], [519.6, 269.2], [406.2, 303]], numero: 1, frente: 'Rua 04' }],
      singleRow(985.4, 1242, 333.8, 374.2, 13, 'Rua 07', 2),
      stack(1189, 1255, 374.2, 570, 9).map((poly, i) => ({ poly, numero: 15 + i, frente: 'Rua 09' })),
    ],
  },
  {
    id: 'J', area: 250, mistos: [],
    parts: [doubleBlock({ west: 1261.5, xwTop: 1294.2, xwBottom: 1294.2, xe: 1553.8, east: edgeX([1588.5, 241.5], [1609.6, 351.2]), y0: 241.5, ym: 295.4, y1: 351.2, nTop: 12, nEast: 3, nBottom: 12, ruaW: 'Rua 09', ruaN: 'Rua 10', ruaE: 'Rua 13', ruaS: 'Rua 11' })],
  },
  {
    id: 'I', area: 250, mistos: [],
    parts: [doubleBlock({ west: 1277, xwTop: 1305.8, xwBottom: 1305.8, xe: 1607.7, east: edgeX([1627, 380], [1657.7, 491.5]), y0: 380, ym: 435.8, y1: 491.5, nTop: 14, nEast: 3, nBottom: 14, ruaW: 'Rua 09', ruaN: 'Rua 11', ruaE: 'Rua 13', ruaS: 'Rua 12' })],
  },
  { id: 'H', area: 250, mistos: [], parts: [singleRow(1286.5, 1615.4, 520.4, 576.2, 15, 'Rua 12')] },
]

/** Áreas especiais (não vendáveis). */
const AREAS = [
  { id: 'AV-01', nome: 'Área Verde 01', tipo: 'verde', poly: [[405, 213], [567, 213], [672, 330], [672, 376], [552, 376], [522, 268], [405, 286]] },
  { id: 'AV-02', nome: 'Área Verde 02', tipo: 'verde', poly: rect(735, 143, 1232, 186) },
  { id: 'AV-03', nome: 'Área Verde 03 (K)', tipo: 'verde', poly: [[1256, 142], [1619, 142], [1750, 368], [1750, 395], [1658, 395], [1604, 230], [1256, 213]] },
  { id: 'AV-04', nome: 'Área Verde 04', tipo: 'verde', poly: [[1673, 419], [1765, 419], [1765, 576], [1618, 576], [1618, 520], [1660, 500]] },
  { id: 'AI-01', nome: 'Área Institucional 01', tipo: 'institucional', poly: rect(672, 335, 985, 440) },
  { id: 'AI-02', nome: 'Área Institucional 02', tipo: 'institucional', poly: rect(1721, 424, 1756, 465) },
  { id: 'PAROQUIA', nome: 'Paróquia N. Sra. do Perpétuo Socorro (existente)', tipo: 'existente', poly: [[406, 304], [522, 286], [552, 376], [406, 376]] },
]

/** Limite do loteamento (o "chão" próprio cobre este polígono). */
const CONTORNO = [
  [118, 138], [1622, 138], [1770, 372], [1770, 580], [1180, 580], [1180, 380],
  [988, 380], [988, 444], [670, 444], [670, 380], [118, 380],
]

// ---------------------------------------------------------------------------
// 3) status inicial (determinístico): ~70% disponível, 20% reservado, 10% vendido
// ---------------------------------------------------------------------------
let seed = 20260232
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
const statusFor = () => {
  const r = rand()
  return r < 0.7 ? 'disponivel' : r < 0.9 ? 'reservado' : 'vendido'
}

// ---------------------------------------------------------------------------
// 4) montagem
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0')
const features = []
const hull = (pts) => {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lo = [], up = []
  for (const q of p) { while (lo.length >= 2 && cross(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q) }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up.at(-2), up.at(-1), q) <= 0) up.pop(); up.push(q) }
  return lo.slice(0, -1).concat(up.slice(0, -1))
}

features.push({ type: 'Feature', properties: { kind: 'contorno', nome: 'Loteamento Alto Beira Rio' }, geometry: { type: 'Polygon', coordinates: [toRing(CONTORNO)] } })

let total = 0
const counts = { disponivel: 0, reservado: 0, vendido: 0 }
for (const q of QUADRAS) {
  for (const part of q.parts) {
    // a quadra (calçada) é o contorno convexo de cada pedaço; o app a alarga um pouco
    features.push({
      type: 'Feature',
      properties: { kind: 'quadra', quadra: q.id },
      geometry: { type: 'Polygon', coordinates: [toRing(hull(part.flatMap((l) => l.poly)))] },
    })
    for (const l of part) {
      const misto = q.mistos.includes(l.numero)
      const area = q.area250?.includes(l.numero) ? 250 : q.area
      const status = statusFor()
      counts[status]++
      total++
      features.push({
        type: 'Feature',
        properties: {
          kind: 'lote',
          id: `${q.id}-${pad(l.numero)}`,
          quadra: q.id,
          numero: l.numero,
          area_m2: area,
          tipo: misto ? 'misto' : 'residencial',
          status,
          frente_rua: l.frente,
          modelo_casa: misto ? 'comercial' : area >= 250 ? 'sobrado' : 'terrea',
        },
        geometry: { type: 'Polygon', coordinates: [toRing(l.poly)] },
      })
    }
  }
}
for (const a of AREAS)
  features.push({ type: 'Feature', properties: { kind: 'area', id: a.id, nome: a.nome, tipo: a.tipo }, geometry: { type: 'Polygon', coordinates: [toRing(a.poly)] } })

if (total !== 232) throw new Error(`esperado 232 lotes, gerados ${total}`)

const out = {
  type: 'FeatureCollection',
  properties: {
    fonte: 'public/ref/mapa-infraestrutura.png (esquemático), encaixado sobre o satélite por similaridade',
    controle: CONTROL,
    metros_por_pixel_do_mapa: +SCALE.toFixed(4),
    rotacao_graus: +((Math.atan2(Ai, Ar) * 180) / Math.PI).toFixed(2),
    gerado_em: new Date().toISOString(),
  },
  features,
}
await fs.mkdir(path.join(ROOT, 'src/data'), { recursive: true })
await fs.writeFile(path.join(ROOT, 'src/data/loteamento.geojson'), JSON.stringify(out))
console.log(`✔ src/data/loteamento.geojson — ${total} lotes`, counts, `· ${SCALE.toFixed(3)} m/px · rotação ${out.properties.rotacao_graus}°`)

// ---------------------------------------------------------------------------
// 5) pré-visualização sobre o satélite
// ---------------------------------------------------------------------------
if (PREVIEW) {
  const sharp = (await import('sharp')).default
  const [x0, x1, z0, z1] = [-140, 860, -340, 200] // janela em metros locais
  const SAT_PX = meta.satellite.width / SIZE
  const toPx = (m) => Math.round((m / SIZE + 0.5) * meta.satellite.width)
  const left = toPx(x0), top = toPx(z0), w = toPx(x1) - left, h = toPx(z1) - top
  const OUT_W = 1800, k = OUT_W / w
  const P = (pt) => {
    const [x, z] = mapToLocal(pt)
    return `${((((x / SIZE + 0.5) * meta.satellite.width) - left) * k).toFixed(1)},${((((z / SIZE + 0.5) * meta.satellite.width) - top) * k).toFixed(1)}`
  }
  const poly = (pts, style) => `<polygon points="${pts.map(P).join(' ')}" ${style}/>`
  const color = { disponivel: '#1F9E8A', reservado: '#F5D76E', vendido: '#2b2b2b' }
  let svg = poly(CONTORNO, 'fill="none" stroke="#fff" stroke-width="3"')
  for (const a of AREAS) svg += poly(a.poly, `fill="${a.tipo === 'verde' ? '#5fbf6a' : a.tipo === 'institucional' ? '#f5d76e' : '#ddd'}" fill-opacity=".45" stroke="#fff" stroke-width="1"`)
  seed = 20260232
  for (const q of QUADRAS)
    for (const part of q.parts)
      for (const l of part) {
        const st = statusFor()
        svg += poly(l.poly, `fill="${color[st]}" fill-opacity=".6" stroke="${q.mistos.includes(l.numero) ? '#F0A04B' : '#fff'}" stroke-width="1"`)
      }
  const W2 = OUT_W, H2 = Math.round(h * k)
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W2}" height="${H2}">${svg}</svg>`)
  const dir = path.join(ROOT, '.cache/debug')
  await fs.mkdir(dir, { recursive: true })
  const file = path.join(dir, 'lotes-sobre-satelite.jpg')
  await sharp(path.join(ROOT, 'public/terrain', meta.satellite.file))
    .extract({ left, top, width: w, height: h })
    .resize(W2, H2)
    .composite([{ input: overlay }])
    .jpeg({ quality: 85 })
    .toFile(file)
  console.log(`  pré-visualização: ${file} (${SAT_PX.toFixed(2)} px/m)`)
}
