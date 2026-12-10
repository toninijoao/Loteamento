import { pointInPoly, type Poly, type SiteData } from './site'

/**
 * Referencial de um lote para implantar a casa e posicionar a câmera:
 *  - `front`: ponto médio da testada (o lado voltado para a rua);
 *  - `inward`: vetor unitário da testada para o fundo do lote;
 *  - `width` / `depth`: testada e profundidade (m).
 * Coordenadas locais da casa: x ao longo da testada, z da testada para o fundo.
 */
export type LotFrame = {
  front: [number, number]
  inward: [number, number]
  width: number
  depth: number
  center: [number, number]
}

/**
 * A testada é o lado sem lote vizinho do outro lado (os lotes das quadras duplas
 * encostam pelo fundo e pelas laterais). Entre os lados livres (lotes de esquina),
 * fica o mais curto, que é a testada usual; se nenhum for livre, o mais curto.
 */
export function computeLotFrames(site: SiteData): Map<string, LotFrame> {
  const frames = new Map<string, LotFrame>()
  const PROBE = 1.5
  // índice grosseiro por proximidade, para não testar 232 polígonos por lado
  const boxes = site.lotes.map((l) => {
    const xs = l.poly.map((p) => p[0]), zs = l.poly.map((p) => p[1])
    return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  })
  const occupied = (x: number, z: number, self: number) =>
    site.lotes.some(
      (l, i) => i !== self && x >= boxes[i][0] && x <= boxes[i][1] && z >= boxes[i][2] && z <= boxes[i][3] && pointInPoly(x, z, l.poly),
    )
  const inGreen = (x: number, z: number) => site.areas.some((a) => pointInPoly(x, z, a.poly))

  site.lotes.forEach((l, i) => {
    const p: Poly = l.poly
    const cx = p.reduce((s, q) => s + q[0], 0) / p.length
    const cz = p.reduce((s, q) => s + q[1], 0) / p.length
    type Edge = { a: [number, number]; b: [number, number]; len: number; n: [number, number]; mid: [number, number]; score: number }
    const edges: Edge[] = p.map((a, k) => {
      const b = p[(k + 1) % p.length]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      // normal apontando para fora do lote
      let n: [number, number] = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len]
      if ((mid[0] - cx) * n[0] + (mid[1] - cz) * n[1] < 0) n = [-n[0], -n[1]]
      const ox = mid[0] + n[0] * PROBE, oz = mid[1] + n[1] * PROBE
      // livre e de frente para rua (não para uma área verde) é o melhor; depois livre; depois qualquer
      const score = occupied(ox, oz, i) ? 2 : inGreen(ox + n[0] * 6, oz + n[1] * 6) ? 1 : 0
      return { a, b, len, n, mid, score }
    })
    const best = Math.min(...edges.map((e) => e.score))
    const front = edges.filter((e) => e.score === best && e.len > 2).sort((e1, e2) => e1.len - e2.len)[0] ?? edges[0]
    const inward: [number, number] = [-front.n[0], -front.n[1]]
    const depth = Math.max(...p.map((q) => (q[0] - front.mid[0]) * inward[0] + (q[1] - front.mid[1]) * inward[1]))
    frames.set(l.id, {
      front: front.mid,
      inward,
      width: front.len,
      depth,
      center: [front.mid[0] + (inward[0] * depth) / 2, front.mid[1] + (inward[1] * depth) / 2],
    })
  })
  return frames
}
