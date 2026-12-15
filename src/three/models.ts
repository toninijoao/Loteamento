import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * Modelos de casa (.glb do Sketchfab, CC BY 4.0: créditos no rodapé).
 *
 * Cada modelo é "assado" uma vez ao carregar: todas as malhas (e instâncias)
 * vão para o espaço do modelo e são fundidas por material, então uma casa custa
 * ~10–30 draw calls em vez de centenas. Depois o modelo é normalizado para o
 * referencial do lote (ver world/lotFrame.ts): metros, x centrado, base em y = 0,
 * fachada em z = 0 e a casa crescendo para +z (para o fundo do lote).
 */
export type BakedPart = { geometry: THREE.BufferGeometry; material: THREE.Material }
export type BakedModel = {
  parts: BakedPart[]
  /** largura (x), altura (y) e profundidade (z) depois de normalizado, em m */
  size: THREE.Vector3
}

type Spec = {
  url: string
  /** escala para metros */
  unit: number
  /** descarta malhas pelo nome do material ou pela caixa (no espaço do modelo, já em m) */
  keep?: (material: string, box: THREE.Box3) => boolean
  /** centraliza também em z, sem girar (árvores) */
  center?: boolean
  /** endireita o modelo: gira em y até as paredes ficarem paralelas aos eixos */
  align?: boolean
}

export const MODELS = {
  /** "Modern Home", Ciolan-T. Sebastian — sobrado moderno, ~12,6 mil triângulos */
  casa: {
    url: '/modelos/modern-home.glb',
    unit: 0.001,
    // o plano de chão do modelo (o nosso lote já tem gramado)
    keep: (m) => m !== 'Area_Light_1200_Lumen_White_0',
    // no arquivo a casa está girada ~25° em relação aos eixos
    align: true,
  },
  /** uma árvore do jardim de "Minimalist House Scene Architecture Design", andikapratamaw (tronco + copa, ~6 mil triângulos) */
  arvore: {
    url: '/modelos/mansao.glb',
    unit: 1,
    center: true,
    keep: (m, b) =>
      (m === 'Bark' || m === 'Branches') && b.max.y > 5 && b.min.x > 3 && b.max.x < 12.5 && b.min.z > 1 && b.max.z < 11,
  },
} satisfies Record<string, Spec>
export type ModelName = keyof typeof MODELS

let loader: GLTFLoader | null = null
function getLoader() {
  if (!loader) {
    const draco = new DRACOLoader().setDecoderPath('/draco/')
    loader = new GLTFLoader().setDRACOLoader(draco)
  }
  return loader
}

const ATTRS = ['position', 'normal', 'uv']

/**
 * Folhagem com alphaTest some de longe: nos mipmaps menores a média do alfa fica
 * abaixo do corte. Compensa o alfa pelo nível de mip estimado no fragmento
 * (técnica do Ben Golus), então a copa continua cheia vista do alto.
 */
function keepFoliageAtDistance(material: THREE.Material) {
  const m = material as THREE.MeshStandardMaterial
  if (!m.map) return
  const size = (m.map.image as { width?: number } | undefined)?.width ?? 1024
  m.customProgramCacheKey = () => 'lb-foliage'
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      /* glsl */ `{
        vec2 duv = vMapUv * ${size.toFixed(1)};
        vec2 dx = dFdx(duv), dy = dFdy(duv);
        float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
        diffuseColor.a *= 1.0 + mip * 0.35;
      }
      #include <alphatest_fragment>`,
    )
  }
}

/**
 * Giro em y (rad) que deixa as paredes do modelo paralelas aos eixos x e z: soma o
 * comprimento das arestas horizontais por direção (módulo 90°) e acha o pico, com
 * resolução de 0,1°. Devolve o menor giro (entre -45° e 45°).
 */
function wallAngle(parts: BakedPart[]) {
  const BINS = 900
  const hist = new Float64Array(BINS)
  for (const { geometry } of parts) {
    const pos = geometry.getAttribute('position')
    const idx = geometry.index!
    for (let t = 0; t < idx.count; t += 3) {
      for (let e = 0; e < 3; e++) {
        const i = idx.getX(t + e), j = idx.getX(t + ((e + 1) % 3))
        const dx = pos.getX(j) - pos.getX(i), dy = pos.getY(j) - pos.getY(i), dz = pos.getZ(j) - pos.getZ(i)
        const len = Math.hypot(dx, dz)
        if (len < 0.05 || Math.abs(dy) > 0.05 * len) continue
        const a = (((Math.atan2(dz, dx) * 180) / Math.PI) % 90 + 90) % 90
        hist[Math.floor(a * 10) % BINS] += len
      }
    }
  }
  // pico suavizado (±0,5°), para não cair num bin isolado
  let best = 0, bestV = -1
  for (let b = 0; b < BINS; b++) {
    let v = 0
    for (let k = -5; k <= 5; k++) v += hist[(b + k + BINS) % BINS]
    if (v > bestV) (bestV = v), (best = b)
  }
  let deg = (best + 0.5) / 10
  if (deg > 45) deg -= 90
  // makeRotationY(θ) diminui o ângulo atan2(z, x) em θ: girar por deg leva o pico a 0°
  return (deg * Math.PI) / 180
}

/** cada .glb é baixado e decodificado uma vez, mesmo servindo a mais de um modelo */
const files = new Map<string, ReturnType<GLTFLoader['loadAsync']>>()
function loadFile(url: string) {
  let p = files.get(url)
  if (!p) files.set(url, (p = getLoader().loadAsync(url)))
  return p
}

async function bake(spec: Spec): Promise<BakedModel> {
  const gltf = await loadFile(spec.url)
  // a cena do arquivo é compartilhada: trabalha numa cópia (a geometria é copiada no merge)
  const root = gltf.scene.clone()
  root.scale.setScalar(spec.unit)
  root.updateMatrixWorld(true)

  const groups = new Map<string, { material: THREE.Material; geos: THREE.BufferGeometry[] }>()
  const m = new THREE.Matrix4()
  const box = new THREE.Box3()
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || Array.isArray(mesh.material)) return
    const material = mesh.material as THREE.Material
    box.setFromObject(mesh)
    if (spec.keep && !spec.keep(material.name, box)) return
    // só os atributos em comum, e sempre indexado: o merge exige o mesmo formato
    const src = mesh.geometry
    const base = new THREE.BufferGeometry()
    for (const a of ATTRS) if (src.getAttribute(a)) base.setAttribute(a, src.getAttribute(a).clone())
    if (src.index) base.setIndex(src.index.clone())
    else base.setIndex([...Array(src.getAttribute('position').count).keys()])
    const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null
    const n = instanced ? instanced.count : 1
    for (let i = 0; i < n; i++) {
      const g = base.clone()
      if (instanced) instanced.getMatrixAt(i, m).premultiply(mesh.matrixWorld)
      else m.copy(mesh.matrixWorld)
      g.applyMatrix4(m)
      const key = `${material.uuid}|${ATTRS.filter((a) => g.getAttribute(a)).join()}`
      let grp = groups.get(key)
      if (!grp) groups.set(key, (grp = { material, geos: [] }))
      grp.geos.push(g)
    }
    base.dispose()
  })

  const parts: BakedPart[] = []
  for (const { material, geos } of groups.values()) {
    const geometry = mergeGeometries(geos, false)
    geos.forEach((g) => g.dispose())
    if (!geometry) continue
    if (material.alphaTest > 0) keepFoliageAtDistance(material)
    parts.push({ geometry, material })
  }
  if (spec.align) {
    const rot = new THREE.Matrix4().makeRotationY(wallAngle(parts))
    for (const p of parts) p.geometry.applyMatrix4(rot)
  }
  const bounds = new THREE.Box3()
  for (const p of parts) {
    p.geometry.computeBoundingBox()
    bounds.union(p.geometry.boundingBox!)
  }

  // normaliza: x centrado, base em 0, fachada (o lado +z do modelo) em z = 0 e
  // a casa crescendo para +z: gira 180° em y
  const c = bounds.getCenter(new THREE.Vector3())
  const norm = spec.center
    ? new THREE.Matrix4().makeTranslation(-c.x, -bounds.min.y, -c.z)
    : new THREE.Matrix4().makeRotationY(Math.PI).multiply(new THREE.Matrix4().makeTranslation(-c.x, -bounds.min.y, -bounds.max.z))
  for (const p of parts) {
    p.geometry.applyMatrix4(norm)
    p.geometry.computeBoundingSphere()
    p.geometry.computeBoundingBox()
  }
  return { parts, size: bounds.getSize(new THREE.Vector3()) }
}

const cache = new Map<ModelName, Promise<BakedModel>>()
export function loadModel(name: ModelName) {
  let p = cache.get(name)
  if (!p) {
    p = bake(MODELS[name])
    p.catch((err) => console.warn(`[models] ${name} não carregou:`, err))
    cache.set(name, p)
  }
  return p
}

/** o modelo assado, ou null enquanto carrega (ou se falhar) */
export function useModel(name: ModelName, enabled = true): BakedModel | null {
  const [model, setModel] = useState<BakedModel | null>(null)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    loadModel(name).then(
      (m) => alive && setModel(m),
      () => {},
    )
    return () => {
      alive = false
    }
  }, [name, enabled])
  return model
}

/**
 * Matriz de implantação da casa no lote: origem na testada, +z para o fundo,
 * escala (sx, sy, sz) e recuo frontal em m.
 */
export function lotMatrix(
  front: [number, number],
  inward: [number, number],
  y: number,
  scale: THREE.Vector3,
  recuo: number,
  out = new THREE.Matrix4(),
) {
  const rot = Math.atan2(inward[0], inward[1])
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot)
  const p = new THREE.Vector3(front[0] + inward[0] * recuo, y, front[1] + inward[1] * recuo)
  return out.compose(p, q, scale)
}
