import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import gsap from 'gsap'
import { scrollState } from '../lib/scroll'
import { LITE, REDUCED_MOTION } from '../lib/quality'
import { useModel } from './models'
import { SITE_FRAME } from './env'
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
const BAIRRO = CAPITULOS.findIndex((c) => c.id === 'bairro')

const C = {
  asfalto: '#56595c',
  calcada: '#e6e2d8',
  /** linha de divisa entre os lotes: branca, como nas imagens de lançamento */
  divisa: '#f2f1ea',
  verde: '#3f8a2e',
  institucional: '#b89a52',
  borda: '#7a6850',
  /** gramado dos lotes, verde vivo: é o que faz o loteamento saltar do satélite */
  gramado: '#62c23a',
  /** terra nua, antes de os lotes "acenderem" na entrada */
  terra: '#8a6c4a',
  muro: '#ece8de',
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

/**
 * Lotes destacados por um filtro "levantam" como placas: altura (m), inclinação
 * (m por m, ~4°) e a direção em que o lote sobe mais (x, z; para o sul, em direção à câmera).
 */
const LIFT = { altura: 6, espessura: 1.4, inclinacao: 0.08, dir: [0.35, 1] as [number, number] }

/**
 * "Camada virtual": uma placa translúcida, de vidro esverdeado, que flutua acima de
 * cada lote destacado pelo filtro (o lote de verdade continua no chão, visível por
 * baixo). Usa a mesma geometria dos lotes: topo + laterais, e descarta os não destacados.
 */
function makeGhostMaterial(uLift: { value: number }, uHover: { value: number }) {
  const d = new THREE.Vector2(...LIFT.dir).normalize()
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uLift, uHover, uTime: { value: 0 } },
    // a cena usa profundidade logarítmica: sem estes trechos a placa some atrás do terreno
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec2 aCenter;
      attribute float aTop;
      attribute float aWall;
      attribute float aSel;
      attribute float aHover;
      uniform float uLift;
      uniform float uHover;
      varying float vWall;
      varying float vTop;
      varying float vOn;
      varying vec2 vLocal;
      void main() {
        vec3 p = position;
        float tiltD = dot(p.xz - aCenter, vec2(${d.x.toFixed(3)}, ${d.y.toFixed(3)}));
        float top = ${LIFT.altura.toFixed(2)} + ${LIFT.inclinacao.toFixed(3)} * tiltD;
        // filtro (aSel·uLift) ou mouse em cima (aHover·uHover): vale o maior
        float on = max(aSel * uLift, aHover * uHover);
        // a base da placa (laterais, aTop = 0) fica ESPESSURA abaixo do topo
        p.y += on * (top - (1.0 - aTop) * aWall * ${LIFT.espessura.toFixed(2)});
        vWall = aWall;
        vTop = aTop;
        vOn = on;
        vLocal = p.xz - aCenter;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>
      uniform float uTime;
      varying float vWall;
      varying float vTop;
      varying float vOn;
      varying vec2 vLocal;
      void main() {
        #include <logdepthbuf_fragment>
        if (vOn < 0.02) discard;
        vec3 glass = vec3(0.30, 0.85, 0.32); // verde vivo, no tom do gramado
        // topo: véu leve com um brilho que corre devagar; laterais: mais claras no alto
        float sheen = 0.5 + 0.5 * sin(dot(vLocal, vec2(0.12, 0.05)) - uTime * 1.6);
        float a = mix(0.32 + 0.10 * sheen, 0.25 + 0.45 * vTop, vWall);
        glass += 0.12 * sheen; // brilho que corre, levemente mais claro
        gl_FragColor = vec4(glass, a * clamp(vOn, 0.0, 1.0));
      }
    `,
  })
}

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

  /**
   * Laterais do polígono (para o lote "levantar" no filtro): em repouso têm altura
   * zero; `top` recebe 0 (base) ou 1 (topo) por vértice, e o shader sobe só o topo.
   */
  wall(p: Poly, color: string, lift: number, top: number[]) {
    this.c.set(color)
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length]
      // as duas faces (sem DoubleSide, que inverteria a normal e deixaria a lateral preta)
      const quad: [[number, number], number][] = [
        [a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1],
        [a, 0], [b, 1], [b, 0], [a, 0], [a, 1], [b, 1],
      ]
      for (const [q, up] of quad) {
        this.v(q[0], q[1], lift, TEX.liso, 1)
        top.push(up)
      }
    }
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
type LotUniforms = {
  uReveal: { value: number }
  uType: { value: number }
  uStatus: { value: number }
  uBare: { value: THREE.Color }
  uLawn: { value: THREE.Color }
  /** 0–1: quanto os lotes destacados pelo filtro estão levantados */
  uLift: { value: number }
  /** 0–1: quanto o lote sob o mouse está levantado */
  uHover: { value: number }
}

function makeGroundMaterial(transparent = false, lots?: LotUniforms) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, transparent, depthWrite: !transparent })
  // lotes: a cor do vértice é a do status; o shader mistura com a cor por tipo e
  // com a terra nua, conforme a narrativa (uReveal / uStatus)
  const LOT_V = lots
    ? 'attribute vec3 aTypeColor;\nattribute float aLotX;\nattribute vec2 aFx;\nattribute vec2 aCenter;\nattribute float aTop;\nattribute float aWall;\nattribute float aSel;\nuniform float uLift;\nvarying vec3 vTypeColor;\nvarying float vLotX;\nvarying vec2 vFx;\nvarying float vWall;\n'
    : ''
  const LOT_VM = lots ? 'vTypeColor = aTypeColor;\nvLotX = aLotX;\nvFx = aFx;\nvWall = aWall;\n' : ''
  const LOT_F = lots
    ? 'uniform float uReveal;\nuniform float uType;\nuniform float uStatus;\nuniform vec3 uBare;\nuniform vec3 uLawn;\nvarying vec3 vTypeColor;\nvarying float vLotX;\nvarying vec2 vFx;\nvarying float vWall;\n'
    : ''
  const LOT_FM = lots
    ? /* glsl */ `
        // gramado por padrão; cor por tipo na seção do bairro; cor do status na escolha
        vec3 col = mix(mix(uLawn, vTypeColor, uType), diffuseColor.rgb, uStatus);
        // entrada: varredura de oeste para leste, cada lote acende quando a frente passa
        float lit = smoothstep(vLotX - 0.05, vLotX + 0.03, uReveal * 1.12 - 0.04);
        col = mix(uBare, col, lit);
        col = mix(col, vec3(0.36, 0.32, 0.26), vFx.y * 0.9); // fora do filtro
        col = mix(col, vec3(1.0, 0.98, 0.9), vFx.x);          // hover / selecionado
        diffuseColor.rgb = col;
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
          // grama aparada: variação leve de tom e listras de corte, sem apagar a cor
          vec3 grass = vec3(0.16, 0.22, 0.07);
          diffuseColor.rgb = mix(diffuseColor.rgb, grass, 0.1);
          float mow = step(0.5, fract(dot(vWXZ, vec2(0.6, 0.8)) * 0.4));
          diffuseColor.rgb *= 0.9 + 0.16 * blot + 0.06 * (grain - 0.5) + 0.04 * mow;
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

type Tree = { x: number; z: number; r: number; h: number; tone: number; trunk: number }

/** árvores espalhadas nas áreas verdes e enfileiradas nas calçadas (determinístico) */
function scatterTrees(site: SiteData) {
  let seed = 4242
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const trees: Tree[] = []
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
        trees.push({ x: px, z: pz, r: 2.2 + rand() * 2.2, h: 0.7 + rand() * 0.5, tone: rand(), trunk: 0 })
      }
  }
  // arborização viária: uma árvore a cada ~12 m na calçada de cada quadra
  const STEP = 12
  const blocked = site.areas.map((a) => a.poly)
  for (const q of site.quadras) {
    const ring = offsetPoly(q.poly, CALCADA * 0.5)
    for (let k = 0; k < ring.length; k++) {
      const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length]
      const len = Math.hypot(bx - ax, bz - az)
      if (len < 10) continue
      const n = Math.max(1, Math.floor((len - 6) / STEP))
      for (let t = 0; t <= n; t++) {
        const u = (3 + ((len - 6) * t) / n) / len
        const x = ax + (bx - ax) * u, z = az + (bz - az) * u
        if (!pointInPoly(x, z, site.outline) || blocked.some((p) => pointInPoly(x, z, p))) continue
        trees.push({ x, z, r: 1.5 + rand() * 0.6, h: 1, tone: rand(), trunk: 2.1 })
      }
    }
  }
  return trees
}

/** no celular, uma árvore a cada duas (a árvore realista tem ~6 mil triângulos) */
const TREE_STRIDE = LITE ? 2 : 1

/**
 * Todas as árvores são a árvore realista do modelo .glb (models.ts), num
 * InstancedMesh por material: ~580 árvores em 2 draw calls. Cada uma tem a altura
 * sorteada em scatterTrees (calçada ~6 m, áreas verdes 4–12 m) e um giro próprio.
 */
function Trees({ site }: { site: SiteData }) {
  const gl = useThree((s) => s.gl)
  const model = useModel('arvore')
  const meshes = useMemo(() => {
    if (!model) return []
    const trees = scatterTrees(site).filter((_, i) => i % TREE_STRIDE === 0)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3()
    const up = new THREE.Vector3(0, 1, 0)
    const mats = trees.map((t) => {
      const h = t.trunk + 2 * t.r * t.h * 1.1
      const k = h / model.size.y
      const w = k * (0.9 + 0.25 * t.tone)
      p.set(t.x, site.groundY(t.x, t.z) + (t.trunk > 0 ? LAYER.calcada : LAYER.area), t.z)
      q.setFromAxisAngle(up, t.tone * Math.PI * 2)
      return m.compose(p, q, s.set(w, k, w)).clone()
    })
    return model.parts.map(({ geometry, material }) => {
      const im = new THREE.InstancedMesh(geometry, material, mats.length)
      mats.forEach((mm, i) => im.setMatrixAt(i, mm))
      im.castShadow = true
      im.receiveShadow = true
      im.computeBoundingSphere()
      return im
    })
  }, [model, site])
  useEffect(() => {
    gl.shadowMap.needsUpdate = true
    return () => meshes.forEach((im) => im.dispose())
  }, [gl, meshes])

  // lote em foco: as árvores da calçada entre a câmera (do outro lado da rua) e a
  // fachada somem, para a casa aparecer inteira
  useEffect(() => {
    if (!meshes.length) return
    const base = Array.from({ length: meshes[0].count }, (_, i) => meshes[0].getMatrixAt(i, new THREE.Matrix4()).clone())
    const pos = base.map((m) => new THREE.Vector3().setFromMatrixPosition(m))
    const zero = new THREE.Matrix4().makeScale(0, 0, 0)
    let hidden: number[] = []
    const sync = () => {
      const s = getState()
      const fr = s.focused && s.selected ? SITE_FRAME.lots.get(s.selected) : undefined
      const next: number[] = []
      if (fr) {
        const [fx, fz] = fr.front, [ix, iz] = fr.inward
        pos.forEach((p, i) => {
          const dx = p.x - fx, dz = p.z - fz
          const v = dx * ix + dz * iz, u = Math.abs(dx * -iz + dz * ix)
          if (v > -16 && v < 3 && u < fr.width / 2 + 4) next.push(i)
        })
      }
      if (next.join() === hidden.join()) return
      for (const im of meshes) {
        hidden.forEach((i) => im.setMatrixAt(i, base[i]))
        next.forEach((i) => im.setMatrixAt(i, zero))
        im.instanceMatrix.needsUpdate = true
      }
      hidden = next
      gl.shadowMap.needsUpdate = true
    }
    sync()
    return subscribe(sync)
  }, [meshes, gl])
  return (
    <>
      {meshes.map((im) => (
        <primitive key={im.uuid} object={im} />
      ))}
    </>
  )
}

/**
 * Muro baixo em volta do loteamento, como nas imagens de lançamento: segue o
 * contorno e abre onde uma rua atravessa a divisa (nenhuma quadra ou área a
 * até ~26 m para dentro daquele ponto).
 */
const MURO = { altura: 2.2, espessura: 0.25, passo: 2 }

function Muro({ site }: { site: SiteData }) {
  const mesh = useMemo(() => {
    const solid = [...site.quadras.map((q) => offsetPoly(q.poly, CALCADA + 0.5)), ...site.areas.map((a) => a.poly)]
    const sgn = Math.sign(signedArea(site.outline)) || 1
    const segs: { x: number; z: number; ang: number; len: number }[] = []
    const o = site.outline
    for (let k = 0; k < o.length; k++) {
      const [ax, az] = o[k], [bx, bz] = o[(k + 1) % o.length]
      const len = Math.hypot(bx - ax, bz - az)
      if (len < 0.5) continue
      const ex = (bx - ax) / len, ez = (bz - az) / len
      // normal para dentro (offsetPoly usa a mesma convenção, com o sinal trocado)
      const nx = -sgn * ez, nz = sgn * ex
      const n = Math.max(1, Math.round(len / MURO.passo))
      for (let t = 0; t < n; t++) {
        const u = (t + 0.5) / n
        const x = ax + (bx - ax) * u, z = az + (bz - az) * u
        const wall = [3, 8, 14, 20, 26].some((d) => solid.some((p) => pointInPoly(x + nx * d, z + nz * d, p)))
        if (wall) segs.push({ x: x + nx * 0.3, z: z + nz * 0.3, ang: Math.atan2(-ez, ex), len: len / n + 0.05 })
      }
    }
    const geo = new THREE.BoxGeometry(1, 1, 1)
    geo.translate(0, 0.5, 0)
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: C.muro, roughness: 0.85 }), segs.length)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3()
    const up = new THREE.Vector3(0, 1, 0)
    segs.forEach((g, i) => {
      p.set(g.x, site.groundY(g.x, g.z) + LAYER.rua, g.z)
      q.setFromAxisAngle(up, g.ang)
      sc.set(g.len, MURO.altura, MURO.espessura)
      im.setMatrixAt(i, m.compose(p, q, sc))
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

/** cor do status de cada lote (o shader mistura com gramado/tipo conforme a seção) */
function lotColor(i: number, role: number, s: State, out: THREE.Color) {
  return out.set(role === ROLE.misto ? LOT_COLORS.misto : LOT_COLORS[statusOf(LOTES[i], s)])
}

/** [clarear, apagar]: hover e seleção clareiam; fora do filtro fica quase terra */
function lotFx(i: number, role: number, s: State): [number, number] {
  const lote = LOTES[i]
  if (!matches(lote, s)) return [0, 1]
  if (s.highlightArea && lote.area_m2 !== s.highlightArea) return [0, 0.75]
  // com a casa construída no lote, o gramado fica natural: só o contorno marca a seleção
  if (s.selected === lote.id) return [role === ROLE.fill ? (s.focused ? 0 : 0.45) : 1, 0]
  if (s.hovered === lote.id) return [0.3, 0]
  // na lista de reserva: fica mais claro, para achar os escolhidos no mapa
  if (s.carrinho.includes(lote.id)) return [role === ROLE.fill ? 0.5 : 0.3, 0]
  return [0, 0]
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
  const { geo, mat, ghost, uniforms, lotOf, role } = useMemo(() => {
    const b = new Builder(site.groundY)
    const lotOf: number[] = [], role: number[] = [], top: number[] = [], wall: number[] = []
    const mark = (from: number, i: number, r: number, isWall = false) => {
      for (let v = from; v < b.count; v++) {
        lotOf.push(i), role.push(r), wall.push(isWall ? 1 : 0)
        if (!isWall) top.push(1)
      }
    }
    site.lotes.forEach((l, i) => {
      const lot = offsetPoly(l.poly, -LOT_GAP)
      let from = b.count
      b.fill(lot, LOT_COLORS.disponivel, LAYER.lote, TEX.lote)
      mark(from, i, ROLE.fill)
      from = b.count
      b.wall(lot, LOT_COLORS.disponivel, LAYER.lote, top)
      mark(from, i, ROLE.fill, true)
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
    geo.setAttribute('aFx', new THREE.BufferAttribute(new Float32Array(lotOf.length * 2), 2))
    // levantar no filtro: centro do lote, topo/base e lateral por vértice, e quem está destacado
    const centers = site.lotes.map((l) => centroid(l.poly))
    const center = new Float32Array(lotOf.length * 2)
    lotOf.forEach((li, v) => center.set(centers[li], v * 2))
    geo.setAttribute('aCenter', new THREE.BufferAttribute(center, 2))
    geo.setAttribute('aTop', new THREE.BufferAttribute(Float32Array.from(top), 1))
    geo.setAttribute('aWall', new THREE.BufferAttribute(Float32Array.from(wall), 1))
    geo.setAttribute('aSel', new THREE.BufferAttribute(new Float32Array(lotOf.length), 1))
    geo.setAttribute('aHover', new THREE.BufferAttribute(new Float32Array(lotOf.length), 1))
    // as laterais têm área zero em repouso: normal para cima (a luz é a do topo; o shader escurece)
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute
    wall.forEach((w, v) => w && nrm.setXYZ(v, 0, 1, 0))
    const uniforms: LotUniforms = {
      uReveal: { value: 0 },
      uType: { value: 0 },
      uStatus: { value: 0 },
      uBare: { value: new THREE.Color(C.terra) },
      uLawn: { value: new THREE.Color(C.gramado) },
      uLift: { value: 0 },
      uHover: { value: 0 },
    }
    const mat = makeGroundMaterial(false, uniforms)
    const ghost = makeGhostMaterial(uniforms.uLift, uniforms.uHover)
    return { geo, mat, ghost, uniforms, lotOf: Int32Array.from(lotOf), role: Uint8Array.from(role) }
  }, [site])

  // narrativa: na entrada os lotes "acendem" de oeste para leste em gramado verde;
  // na seção do bairro ganham a cor do tipo; a partir da escolha, a do status
  const t0 = useRef(-1)
  useFrame(({ clock }) => {
    if (t0.current < 0) t0.current = clock.elapsedTime
    const f = scrollState.f
    const clamp = (v: number) => Math.min(Math.max(v, 0), 1)
    ghost.uniforms.uTime.value = clock.elapsedTime
    uniforms.uReveal.value = REDUCED_MOTION ? 1 : clamp((clock.elapsedTime - t0.current - 0.6) / 2.4)
    uniforms.uType.value = clamp((f - (BAIRRO - 0.65)) / 0.5) * (1 - clamp((f - (BAIRRO + 0.2)) / 0.5))
    uniforms.uStatus.value = clamp((f - (ESCOLHA - 1) - 0.15) / 0.7)
  })

  useEffect(() => {
    const attr = geo.getAttribute('color') as THREE.BufferAttribute
    const fxAttr = geo.getAttribute('aFx') as THREE.BufferAttribute
    const arr = attr.array as Float32Array
    const fx = fxAttr.array as Float32Array
    const c = new THREE.Color()
    const paint = () => {
      const s = getState()
      // uma cor por (lote, papel): calcula uma vez e copia para os vértices
      const cache = new Map<number, [THREE.Color, [number, number]]>()
      for (let v = 0; v < lotOf.length; v++) {
        const k = lotOf[v] * 2 + role[v]
        let e = cache.get(k)
        if (!e) cache.set(k, (e = [lotColor(lotOf[v], role[v], s, c).clone(), lotFx(lotOf[v], role[v], s)]))
        arr[v * 3] = e[0].r
        arr[v * 3 + 1] = e[0].g
        arr[v * 3 + 2] = e[0].b
        fx[v * 2] = e[1][0]
        fx[v * 2 + 1] = e[1][1]
      }
      attr.needsUpdate = true
      fxAttr.needsUpdate = true
      syncLift(s)
      syncHover(s)
    }

    // mouse em cima de um lote: a camada virtual sobe só nele (antes do clique e do zoom)
    const hovAttr = geo.getAttribute('aHover') as THREE.BufferAttribute
    const hovArr = hovAttr.array as Float32Array
    const idxOf = new Map(LOTES.map((l, i) => [l.id, i]))
    let lastHover: string | null = null
    let htl: gsap.core.Timeline | null = null
    const syncHover = (s: State) => {
      // no zoom de um lote (casa aberta) ou na vista daqui, nenhum lote levanta no hover
      const id = s.hovered && !s.vista && !(s.focused && s.selected) ? s.hovered : null
      if (id === lastHover) return
      lastHover = id
      const li = id ? idxOf.get(id) : undefined
      htl?.kill()
      htl = gsap.timeline()
      // troca de lote: o anterior desce rápido, o novo sobe com quique
      if (uniforms.uHover.value > 0.01) htl.to(uniforms.uHover, { value: 0, duration: 0.12, ease: 'power2.in' })
      htl.call(() => {
        for (let v = 0; v < lotOf.length; v++) hovArr[v] = li !== undefined && lotOf[v] === li ? 1 : 0
        hovAttr.needsUpdate = true
      })
      if (li !== undefined) htl.to(uniforms.uHover, { value: 1, duration: REDUCED_MOTION ? 0.15 : 0.45, ease: 'back.out(2)' })
    }

    // quem levanta: com algum filtro (ou o destaque de tamanho) ativo, os lotes que
    // passam; o lote com a casa aberta fica no chão (a casa não pode ficar enterrada)
    const selAttr = geo.getAttribute('aSel') as THREE.BufferAttribute
    const selArr = selAttr.array as Float32Array
    let lastSig = ''
    let tl: gsap.core.Timeline | null = null
    const syncLift = (s: State) => {
      const f = s.filters
      // com uma casa aberta todos descem: a cena do lote fica limpa, sem placas em volta
      const active =
        !(s.focused && s.selected) &&
        (!f.status.disponivel || !f.status.reservado || !f.status.vendido || f.area !== 'todos' || f.tipo !== 'todos' || s.highlightArea != null)
      const up = LOTES.map((l) => active && matches(l, s) && (!s.highlightArea || l.area_m2 === s.highlightArea))
      const sig = up.map((u) => (u ? 1 : 0)).join('')
      if (sig === lastSig) return
      lastSig = sig
      const apply = () => {
        for (let v = 0; v < lotOf.length; v++) selArr[v] = up[lotOf[v]] ? 1 : 0
        selAttr.needsUpdate = true
      }
      tl?.kill()
      tl = gsap.timeline()
      // os que estavam no alto descem; troca o conjunto; os novos sobem com um pequeno quique
      if (uniforms.uLift.value > 0.01) tl.to(uniforms.uLift, { value: 0, duration: 0.25, ease: 'power2.in' })
      tl.call(apply)
      if (active) tl.to(uniforms.uLift, { value: 1, duration: REDUCED_MOTION ? 0.2 : 0.75, ease: 'back.out(1.7)' })
    }
    paint()
    const unsub = subscribe(paint)
    return () => {
      unsub()
      tl?.kill()
      htl?.kill()
    }
  }, [geo, lotOf, role, uniforms])

  useEffect(() => () => { geo.dispose(); mat.dispose() }, [geo, mat])

  const centers = useMemo(() => site.lotes.map((l) => centroid(l.poly)), [site])
  const lotAt = (e: ThreeEvent<PointerEvent | MouseEvent>) => (e.faceIndex == null ? null : LOTES[lotOf[e.faceIndex * 3]])

  // o mapa responde em qualquer seção; só na vista do lote não
  const active = useStore((s) => !s.vista)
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
      {/* a camada virtual não intercepta cliques: o lote de baixo continua clicável */}
      <mesh geometry={geo} material={ghost} renderOrder={2} raycast={() => null} frustumCulled={false} />
      <LotBadges site={site} centers={centers} />
    </>
  )
}

/** agrupa ids de lote por quadra (índices em LOTES, em ordem de número) */
function porQuadra(ids: string[]) {
  const grupos = new Map<string, number[]>()
  for (const id of ids) {
    const i = LOTES.findIndex((l) => l.id === id)
    if (i < 0) continue
    const q = LOTES[i].quadra
    grupos.set(q, [...(grupos.get(q) ?? []), i])
  }
  return [...grupos].map(([quadra, idx]) => ({ quadra, idx: idx.sort((m, n) => LOTES[m].numero - LOTES[n].numero) }))
}

/** etiquetas flutuantes ancoradas no lote: a do hover e a do lote escolhido */
function LotBadges({ site, centers }: { site: SiteData; centers: [number, number][] }) {
  const hovered = useStore((s) => s.hovered)
  const selected = useStore((s) => s.selected)
  const overrides = useStore((s) => s.overrides)
  const carrinho = useStore((s) => s.carrinho)
  const focused = useStore((s) => s.focused)
  const active = useStore((s) => !s.vista)
  if (!active) return null
  // o lote escolhido já tem o card (e a casa): a etiqueta fica só para o hover nos outros
  const ids = hovered && hovered !== selected ? [hovered] : []
  // marquinha "✓" nos lotes da lista de reserva (menos o do hover, que já tem a etiqueta,
  // e o que está aberto com a casa)
  const marcas = carrinho.filter((id) => !ids.includes(id) && !(focused && id === selected))
  return (
    <>
      {porQuadra(marcas).map(({ quadra, idx }) => {
        // lotes vizinhos da mesma quadra: uma marquinha só, no meio deles
        const x = idx.reduce((t, i) => t + centers[i][0], 0) / idx.length
        const z = idx.reduce((t, i) => t + centers[i][1], 0) / idx.length
        const nums = idx.map((i) => String(LOTES[i].numero).padStart(2, '0')).join(' · ')
        return (
          <Html key={`c-${quadra}`} position={[x, site.groundY(x, z) + 1.5, z]} center zIndexRange={[4, 0]} style={{ pointerEvents: 'none' }}>
            <div className="badge badge--carrinho">
              ✓ {quadra}-{nums}
            </div>
          </Html>
        )
      })}
      {ids.map((id) => {
        const i = LOTES.findIndex((l) => l.id === id)
        if (i < 0) return null
        const lote = LOTES[i]
        const [x, z] = centers[i]
        const st = overrides[id] ?? lote.status
        return (
          <Html key={id} position={[x, site.groundY(x, z) + 1.5, z]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
            <div className={`badge badge--${st}${id === selected ? ' badge--sel' : ''}${carrinho.includes(id) ? ' badge--na-lista' : ''}`}>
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
      <Muro site={site} />
    </group>
  )
}
