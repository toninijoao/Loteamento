import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { scrollState } from '../lib/scroll'
import { CAPITULOS } from '../ui/Indice'
import { LOTES, STATUS_LABEL } from '../data/loteamento'
import { getState, matches, select, setHovered, statusOf, subscribe, useStore, type State } from '../state/store'
import { pointInPoly, type Poly, type SiteData } from './world/site'
import { BRAND_HEX } from '../theme/palette'

/**
 * O loteamento por cima do satélite, como terreno de verdade e não um adesivo:
 *  - ruas de asfalto cinza-escuro, com meio-fio/calçada clara em volta das quadras;
 *  - lotes de terra/grama com textura procedural sutil, tingidos pela cor do status
 *    (paleta oficial), separados por uma linha de terra mais escura;
 *  - lotes mistos com contorno laranja (sun-deep);
 *  - áreas verdes gramadas e com árvores instanciadas;
 *  - uma faixa de terra em volta do contorno que esmaece até o satélite.
 * Camadas separadas por poucos centímetros sobre o plano do chão (site.groundY).
 */
export const LOT_COLORS = {
  disponivel: BRAND_HEX.green,
  reservado: BRAND_HEX.sun,
  vendido: BRAND_HEX.ink,
  misto: BRAND_HEX.sunDeep,
} as const

/** cores por tipo, como no mapa oficial de infraestrutura (seção "bairro") */
const TYPE_COLORS = { residencial: '#1f9e8a', misto: '#f0a04b' } as const
const ESCOLHA = CAPITULOS.findIndex((c) => c.id === 'escolha')

const C = {
  asfalto: '#3f4043',
  calcada: '#cfc9bd',
  divisa: '#6d5f4b',
  verde: BRAND_HEX.greenDark,
  institucional: '#b89a52',
  borda: '#7a6850',
}

/** altura de cada camada sobre o plano do chão (m) */
const LAYER = { rua: 0.35, calcada: 0.55, area: 0.6, quadra: 0.7, lote: 0.85, borda: 0.95 }
/** largura da calçada + meio-fio em volta de cada quadra */
const CALCADA = 2.2
/** recuo de cada lote (a linha de divisa de terra aparece entre eles) e largura do contorno dos mistos */
const LOT_GAP = 0.35
const MISTO_BORDER = 1.1
/** faixa de transição em volta do contorno, de opaca a transparente sobre o satélite */
const FEATHER = 16

/** tipo de textura procedural por vértice */
const TEX = { liso: 0, asfalto: 1, solo: 2, lote: 3 } as const

function signedArea(p: Poly) {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const [x0, z0] = p[i], [x1, z1] = p[(i + 1) % p.length]
    a += x0 * z1 - x1 * z0
  }
  return a / 2
}

/** desloca um polígono para fora (d > 0) ou para dentro (d < 0), com esquadria limitada */
function offsetPoly(p: Poly, d: number): Poly {
  const s = Math.sign(signedArea(p)) || 1
  const n = p.length
  return p.map((pt, i) => {
    const prev = p[(i - 1 + n) % n], next = p[(i + 1) % n]
    const e1 = [pt[0] - prev[0], pt[1] - prev[1]], e2 = [next[0] - pt[0], next[1] - pt[1]]
    const l1 = Math.hypot(e1[0], e1[1]) || 1, l2 = Math.hypot(e2[0], e2[1]) || 1
    const n1 = [(s * e1[1]) / l1, (-s * e1[0]) / l1]
    const n2 = [(s * e2[1]) / l2, (-s * e2[0]) / l2]
    const k = d / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1])
    return [pt[0] + (n1[0] + n2[0]) * k, pt[1] + (n1[1] + n2[1]) * k]
  })
}

class Builder {
  pos: number[] = []
  col: number[] = []
  tex: number[] = []
  /** vértices emitidos até agora (para marcar a que lote cada um pertence) */
  get count() {
    return this.tex.length
  }
  private c = new THREE.Color()
  constructor(private groundY: (x: number, z: number) => number, private alpha = false) {}

  private v(x: number, z: number, lift: number, t: number, a: number) {
    this.pos.push(x, this.groundY(x, z) + lift, z)
    this.col.push(this.c.r, this.c.g, this.c.b)
    if (this.alpha) this.col.push(a)
    this.tex.push(t)
  }

  private tri(pts: [number, number, number][], lift: number, t: number) {
    const [a, b, c] = pts
    // normal para +Y: (b−a)×(c−a) aponta para cima quando o produto 2D em (x, z) é negativo
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    for (const p of cross > 0 ? [a, c, b] : [a, b, c]) this.v(p[0], p[1], lift, t, p[2])
  }

  /** polígono simples (côncavo ou convexo, com furos opcionais), virado para cima */
  fill(p: Poly, color: string, lift: number, t: number = TEX.liso, holes: Poly[] = []) {
    this.c.set(color)
    const v2 = (q: Poly) => q.map(([x, z]) => new THREE.Vector2(x, z))
    const all = [...p, ...holes.flat()]
    const tris = THREE.ShapeUtils.triangulateShape(v2(p), holes.map(v2))
    for (const [a, b, c] of tris) this.tri([[...all[a], 1], [...all[b], 1], [...all[c], 1]], lift, t)
  }

  /** faixa entre dois polígonos com os mesmos vértices; alpha vai de aIn (inner) a aOut (outer) */
  ring(outer: Poly, inner: Poly, color: string, lift: number, t: number = TEX.liso, aIn = 1, aOut = 1) {
    this.c.set(color)
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length
      const o1: [number, number, number] = [...outer[i], aOut], o2: [number, number, number] = [...outer[j], aOut]
      const i1: [number, number, number] = [...inner[i], aIn], i2: [number, number, number] = [...inner[j], aIn]
      this.tri([o1, o2, i2], lift, t)
      this.tri([o1, i2, i1], lift, t)
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, this.alpha ? 4 : 3))
    g.setAttribute('aTex', new THREE.Float32BufferAttribute(this.tex, 1))
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
}

/** Ruído de valor + fbm em coordenadas de mundo: grão do asfalto e manchas de terra/grama. */
const NOISE_GLSL = /* glsl */ `
  float lb_hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float lb_noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(lb_hash(i), lb_hash(i + vec2(1, 0)), u.x), mix(lb_hash(i + vec2(0, 1)), lb_hash(i + vec2(1, 1)), u.x), u.y);
  }
  float lb_fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * lb_noise(p); p *= 2.03; a *= 0.5; } return s; }
`

/** uniforms da narrativa dos lotes (ver Lotes) */
type LotUniforms = { uReveal: { value: number }; uStatus: { value: number }; uBare: { value: THREE.Color } }

function makeGroundMaterial(transparent = false, lots?: LotUniforms) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, transparent, depthWrite: !transparent })
  // lotes: a cor do vértice é a do status; o shader mistura com a cor por tipo e
  // com a terra nua, conforme a narrativa (uReveal / uStatus)
  const LOT_V = lots ? 'attribute vec3 aTypeColor;\nattribute float aLotX;\nvarying vec3 vTypeColor;\nvarying float vLotX;\n' : ''
  const LOT_VM = lots ? 'vTypeColor = aTypeColor;\nvLotX = aLotX;\n' : ''
  const LOT_F = lots ? 'uniform float uReveal;\nuniform float uStatus;\nuniform vec3 uBare;\nvarying vec3 vTypeColor;\nvarying float vLotX;\n' : ''
  const LOT_FM = lots
    ? /* glsl */ `
        vec3 typed = mix(vTypeColor, diffuseColor.rgb, uStatus);
        // varredura de oeste para leste: cada lote acende quando a frente passa por ele
        float lit = smoothstep(vLotX - 0.05, vLotX + 0.03, uReveal * 1.12 - 0.04);
        diffuseColor.rgb = mix(uBare, typed, lit);
      `
    : ''
  // o three reaproveita o programa entre materiais com o mesmo onBeforeCompile (pelo texto da função): uma chave por variante
  m.customProgramCacheKey = () => (lots ? 'lb-lots' : transparent ? 'lb-ground-t' : 'lb-ground')
  m.onBeforeCompile = (shader) => {
    if (lots) Object.assign(shader.uniforms, lots)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTex;\nvarying float vTex;\nvarying vec2 vWXZ;\n' + LOT_V)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTex = aTex;\nvWXZ = (modelMatrix * vec4(transformed, 1.0)).xz;\n' + LOT_VM)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTex;\nvarying vec2 vWXZ;\n' + LOT_F + NOISE_GLSL)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        ${LOT_FM}
        float grain = lb_noise(vWXZ * 1.7);
        float blot = lb_fbm(vWXZ * 0.07);
        if (vTex > 0.5 && vTex < 1.5) {
          // asfalto: grão fino e remendos levemente mais claros
          diffuseColor.rgb *= 0.9 + 0.16 * grain + 0.12 * (blot - 0.5);
        } else if (vTex > 2.5) {
          // lote: a cor do status sobre terra/grama — reconhecível do alto, sem cara de adesivo
          vec3 grass = vec3(0.16, 0.22, 0.07), soil = vec3(0.30, 0.19, 0.10);
          vec3 natural = mix(soil, grass, smoothstep(0.35, 0.65, blot));
          diffuseColor.rgb = mix(diffuseColor.rgb, natural, 0.32);
          diffuseColor.rgb *= 0.86 + 0.26 * blot + 0.1 * (grain - 0.5);
        } else if (vTex > 1.5) {
          // terra/grama: variação de tom, manchas de terra exposta e grão
          float fine = lb_noise(vWXZ * 0.45);
          diffuseColor.rgb *= 0.8 + 0.32 * blot + 0.12 * (fine - 0.5) + 0.08 * (grain - 0.5);
          vec3 earth = vec3(0.26, 0.16, 0.085);
          diffuseColor.rgb = mix(diffuseColor.rgb, earth, smoothstep(0.58, 0.78, blot) * 0.28);
        }`,
      )
  }
  return m
}

/** árvores espalhadas nas áreas verdes (determinístico) */
function scatterTrees(site: SiteData) {
  let seed = 4242
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const trees: { x: number; z: number; r: number; h: number; tone: number }[] = []
  const SPACING = 7.5
  for (const a of site.areas) {
    if (a.tipo !== 'verde') continue
    const inner = offsetPoly(a.poly, -2.5)
    const xs = a.poly.map((p) => p[0]), zs = a.poly.map((p) => p[1])
    for (let x = Math.min(...xs); x < Math.max(...xs); x += SPACING)
      for (let z = Math.min(...zs); z < Math.max(...zs); z += SPACING) {
        const px = x + (rand() - 0.5) * SPACING * 0.9
        const pz = z + (rand() - 0.5) * SPACING * 0.9
        const keep = rand()
        if (keep < 0.3 || !pointInPoly(px, pz, inner)) continue
        trees.push({ x: px, z: pz, r: 2.2 + rand() * 2.2, h: 0.7 + rand() * 0.5, tone: rand() })
      }
  }
  return trees
}

const TREE_TONES = ['#3c5a2a', '#4a6b31', BRAND_HEX.greenDark, '#5b7a3a', '#35502a']

function Trees({ site }: { site: SiteData }) {
  const mesh = useMemo(() => {
    const trees = scatterTrees(site)
    const geo = new THREE.IcosahedronGeometry(1, 1)
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true })
    const im = new THREE.InstancedMesh(geo, mat, trees.length)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3()
    const col = new THREE.Color()
    trees.forEach((t, i) => {
      const r = t.r
      p.set(t.x, site.groundY(t.x, t.z) + LAYER.area + r * t.h * 1.1, t.z)
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.tone * Math.PI * 2)
      s.set(r, r * t.h * 1.1, r)
      im.setMatrixAt(i, m.compose(p, q, s))
      im.setColorAt(i, col.set(TREE_TONES[Math.floor(t.tone * TREE_TONES.length)]))
    })
    im.castShadow = true
    im.receiveShadow = true
    im.computeBoundingSphere()
    return im
  }, [site])
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose() }, [mesh])
  return <primitive object={mesh} />
}

// ---------------------------------------------------------------- lotes interativos

/** papel de cada vértice na malha dos lotes */
const ROLE = { fill: 0, misto: 1 } as const
const DIM = new THREE.Color('#5d5243')
const LIGHT = new THREE.Color('#ffffff')

/** cor de cada lote conforme status, filtro, hover e seleção */
function lotColor(i: number, role: number, s: State, out: THREE.Color) {
  const lote = LOTES[i]
  out.set(role === ROLE.misto ? LOT_COLORS.misto : LOT_COLORS[statusOf(lote, s)])
  // fora do filtro: quase terra, ainda dá para ler o desenho das quadras
  if (!matches(lote, s)) return out.lerp(DIM, 0.9)
  if (s.selected === lote.id) return role === ROLE.fill ? out.lerp(LIGHT, 0.5) : out.set(BRAND_HEX.paper)
  if (s.hovered === lote.id) return out.lerp(LIGHT, 0.3)
  return out
}

function centroid(p: Poly): [number, number] {
  let x = 0, z = 0
  for (const [px, pz] of p) (x += px), (z += pz)
  return [x / p.length, z / p.length]
}

/**
 * Os 232 lotes numa malha só. `lotOf[v]` diz a que lote o vértice v pertence: o
 * raycast do R3F devolve a face, e a face dá o lote. As cores são repintadas a
 * partir do store (sem reconstruir a geometria) a cada mudança de estado.
 */
function Lotes({ site }: { site: SiteData }) {
  const { geo, mat, uniforms, lotOf, role } = useMemo(() => {
    const b = new Builder(site.groundY)
    const lotOf: number[] = [], role: number[] = []
    const mark = (from: number, i: number, r: number) => {
      for (let v = from; v < b.count; v++) lotOf.push(i), role.push(r)
    }
    site.lotes.forEach((l, i) => {
      const lot = offsetPoly(l.poly, -LOT_GAP)
      let from = b.count
      b.fill(lot, LOT_COLORS.disponivel, LAYER.lote, TEX.lote)
      mark(from, i, ROLE.fill)
      if (l.tipo === 'misto') {
        from = b.count
        b.ring(lot, offsetPoly(l.poly, -LOT_GAP - MISTO_BORDER), LOT_COLORS.misto, LAYER.borda)
        mark(from, i, ROLE.misto)
      }
    })
    const geo = b.geometry()
    // cor por tipo (mapa oficial) e posição leste–oeste de cada lote, por vértice
    const xs = site.lotes.map((l) => l.poly.reduce((s, p) => s + p[0], 0) / l.poly.length)
    const x0 = Math.min(...xs), x1 = Math.max(...xs)
    const typeCol = new Float32Array(lotOf.length * 3), lotX = new Float32Array(lotOf.length)
    const c = new THREE.Color()
    lotOf.forEach((li, v) => {
      const l = site.lotes[li]
      c.set(role[v] === ROLE.misto ? LOT_COLORS.misto : TYPE_COLORS[l.tipo]).toArray(typeCol, v * 3)
      lotX[v] = (xs[li] - x0) / (x1 - x0)
    })
    geo.setAttribute('aTypeColor', new THREE.BufferAttribute(typeCol, 3))
    geo.setAttribute('aLotX', new THREE.BufferAttribute(lotX, 1))
    const uniforms: LotUniforms = { uReveal: { value: 0 }, uStatus: { value: 0 }, uBare: { value: new THREE.Color(C.divisa) } }
    return { geo, mat: makeGroundMaterial(false, uniforms), uniforms, lotOf: Int32Array.from(lotOf), role: Uint8Array.from(role) }
  }, [site])

  // narrativa: terra nua no hero; na descida os lotes acendem na cor do tipo;
  // a caminho da escolha passam para a cor do status
  useFrame(() => {
    const f = scrollState.f
    uniforms.uReveal.value = Math.min(Math.max((f - 0.1) / 0.8, 0), 1)
    uniforms.uStatus.value = Math.min(Math.max(f - (ESCOLHA - 1) - 0.15, 0) / 0.7, 1)
  })

  useEffect(() => {
    const attr = geo.getAttribute('color') as THREE.BufferAttribute
    const arr = attr.array as Float32Array
    const c = new THREE.Color()
    const paint = () => {
      const s = getState()
      // uma cor por (lote, papel): calcula uma vez e copia para os vértices
      const cache = new Map<number, THREE.Color>()
      for (let v = 0; v < lotOf.length; v++) {
        const k = lotOf[v] * 2 + role[v]
        let col = cache.get(k)
        if (!col) cache.set(k, (col = lotColor(lotOf[v], role[v], s, c).clone()))
        arr[v * 3] = col.r
        arr[v * 3 + 1] = col.g
        arr[v * 3 + 2] = col.b
      }
      attr.needsUpdate = true
    }
    paint()
    const unsub = subscribe(paint)
    return () => {
      unsub()
    }
  }, [geo, lotOf, role])

  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])

  const centers = useMemo(() => site.lotes.map((l) => centroid(l.poly)), [site])
  const lotAt = (e: ThreeEvent<PointerEvent | MouseEvent>) => (e.faceIndex == null ? null : LOTES[lotOf[e.faceIndex * 3]])

  // na vista do lote o mapa não responde
  const active = useStore((s) => s.mapActive && !s.vista)
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    if (!active) return
    e.stopPropagation()
    const lote = lotAt(e)
    // lotes fora do filtro não respondem
    const id = lote && matches(lote) ? lote.id : null
    setHovered(id)
    document.body.style.cursor = id ? 'pointer' : ''
  }
  const onOut = () => {
    setHovered(null)
    document.body.style.cursor = ''
  }
  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (!active) return
    e.stopPropagation()
    const lote = lotAt(e)
    if (lote && matches(lote)) select(lote.id)
  }
  useEffect(() => {
    if (!active) onOut()
  }, [active])

  return (
    <>
      <mesh geometry={geo} material={mat} receiveShadow onPointerMove={onMove} onPointerOut={onOut} onClick={onClick} />
      <LotBadges site={site} centers={centers} />
    </>
  )
}

/** etiquetas flutuantes ancoradas no lote: a do hover e a do lote escolhido */
function LotBadges({ site, centers }: { site: SiteData; centers: [number, number][] }) {
  const hovered = useStore((s) => s.hovered)
  const selected = useStore((s) => s.selected)
  const overrides = useStore((s) => s.overrides)
  const active = useStore((s) => s.mapActive && !s.vista)
  if (!active) return null
  // o lote escolhido já tem o card (e a casa): a etiqueta fica só para o hover nos outros
  const ids = hovered && hovered !== selected ? [hovered] : []
  return (
    <>
      {ids.map((id) => {
        const i = LOTES.findIndex((l) => l.id === id)
        if (i < 0) return null
        const lote = LOTES[i]
        const [x, z] = centers[i]
        const st = overrides[id] ?? lote.status
        return (
          <Html key={id} position={[x, site.groundY(x, z) + 1.5, z]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
            <div className={`badge badge--${st}${id === selected ? ' badge--sel' : ''}`}>
              <strong>
                Quadra {lote.quadra} · Lote {String(lote.numero).padStart(2, '0')}
              </strong>
              <span>
                {lote.area_m2} m² · {STATUS_LABEL[st]}
              </span>
            </div>
          </Html>
        )
      })}
    </>
  )
}

export default function Loteamento({ site }: { site: SiteData }) {
  const { solid, feather, matSolid, matFeather } = useMemo(() => {
    const b = new Builder(site.groundY)
    // construções que já existem (a paróquia) ficam como furo: aparece o satélite de verdade
    const existentes = site.areas.filter((a) => a.tipo === 'existente').map((a) => a.poly)
    b.fill(site.outline, C.asfalto, LAYER.rua, TEX.asfalto, existentes)
    for (const a of site.areas) {
      if (a.tipo === 'existente') continue
      // sem meio-fio: as áreas encostam no contorno, e a linha clara viraria a borda de um adesivo
      b.fill(a.poly, C[a.tipo], LAYER.area, TEX.solo)
    }
    for (const q of site.quadras) {
      b.fill(offsetPoly(q.poly, CALCADA), C.calcada, LAYER.calcada)
      b.fill(q.poly, C.divisa, LAYER.quadra, TEX.solo)
    }

    // faixa de transição: terra opaca junto ao contorno, transparente FEATHER m para fora
    const f = new Builder(site.groundY, true)
    f.ring(offsetPoly(site.outline, FEATHER), site.outline, C.borda, LAYER.rua - 0.05, TEX.solo, 0.85, 0)

    return { solid: b.geometry(), feather: f.geometry(), matSolid: makeGroundMaterial(), matFeather: makeGroundMaterial(true) }
  }, [site])

  useEffect(
    () => () => {
      solid.dispose(); feather.dispose(); matSolid.dispose(); matFeather.dispose()
    },
    [solid, feather, matSolid, matFeather],
  )

  return (
    <group>
      <mesh geometry={feather} material={matFeather} receiveShadow renderOrder={1} />
      <mesh geometry={solid} material={matSolid} receiveShadow />
      <Lotes site={site} />
      <Trees site={site} />
    </group>
  )
}
