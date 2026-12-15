import { useEffect, useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import gsap from 'gsap'
import { useThree } from '@react-three/fiber'
import { loteById, useStore } from '../state/store'
import type { SiteData } from './world/site'
import type { LotFrame } from './world/lotFrame'
import { lotMatrix, useModel, type BakedModel } from './models'

/**
 * Casa 3D (.glb, ver models.ts): nenhuma casa fica fixa no mapa; o sobrado só
 * "brota" no lote escolhido, com um plano de corte subindo do chão ao telhado.
 */

// ---------------------------------------------------------------- implantação

/** a malha dos lotes fica 0,85 m acima do plano do chão (camadas em Loteamento.tsx) */
const LOT_TOP = 0.86
/** medidas do "Modern Home" normalizado (models.ts), em m: largura da fachada (x), altura, profundidade (z) */
export const CASA_SIZE = { x: 14.84, y: 7.1, z: 6.52 }
/** afastamento lateral mínimo de cada lado e recuo de fundo, em m */
const LATERAL = 0.15
const FUNDO = 2.5
/** recuo frontal: vaga de carro e jardim de entrada */
const RECUO = 5
/** no modelo normalizado, a garagem e a porta de entrada ocupam de x ≈ -0,3 a x = +8 */
const ENTRADA_X = -0.3

export type Placement = {
  /** escala uniforme: a casa não é esticada nem achatada */
  scale: number
  recuo: number
  /** largura (ao longo da testada), altura e profundidade da casa no lote, em m */
  w: number
  h: number
  d: number
  /** muro de divisa, proporcional à casa (um muro de 1,9 m engoliria a garagem de uma casa reduzida) */
  muro: number
}

/**
 * Como a casa cabe no lote: sempre em escala uniforme, com a fachada principal
 * (garagem, porta de madeira e caixilho de vidro) voltada para a rua. O sobrado tem
 * 15 m de frente; nos lotes de 8–11 m de testada ele é reduzido por inteiro até
 * caber entre as divisas, em vez de achatado só na largura.
 */
export function casaPlacement(fr: LotFrame): Placement {
  const scale = Math.max(0.45, Math.min(1, (fr.width - 2 * LATERAL) / CASA_SIZE.x, (fr.depth - RECUO - FUNDO) / CASA_SIZE.z))
  const d = CASA_SIZE.z * scale
  // o que sobra de profundidade vai para o jardim da frente, até 7 m
  const recuo = Math.min(7, Math.max(RECUO, (fr.depth - d - FUNDO) * 0.45))
  const muro = Math.min(1.9, Math.max(1.1, 2.4 * scale))
  return { scale, recuo, w: CASA_SIZE.x * scale, h: CASA_SIZE.y * scale, d, muro }
}

/** altura do topo da casa no lote */
export function houseHeight(fr: LotFrame) {
  return casaPlacement(fr).h
}

// ---------------------------------------------------------------- casa .glb

const pavingMat = new THREE.MeshStandardMaterial({ color: '#bdb6aa', roughness: 0.9 })
const muroMat = new THREE.MeshStandardMaterial({ color: '#ece6db', roughness: 0.95 })
const capMat = new THREE.MeshStandardMaterial({ color: '#8f8a82', roughness: 0.8 })

/**
 * O sobrado .glb no lote escolhido, "construído" de baixo para cima: um plano de
 * corte sobe do chão ao telhado (clipping por material) enquanto a casa assenta.
 * Junto com a casa sobem o piso da entrada (garagem até a calçada) e os muros de
 * divisa, para o lote parecer uma obra pronta, e não um modelo pousado no gramado.
 */
function GlbHouse({ model, frame, site }: { model: BakedModel; frame: LotFrame; site: SiteData }) {
  const gl = useThree((s) => s.gl)
  const { group, house, plane, mats, top } = useMemo(() => {
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)
    const pl = casaPlacement(frame)
    // altura do gramado do lote a v metros da testada (o terreno sobe ~1 m até o fundo)
    const lawn = (v: number) => site.groundY(frame.front[0] + frame.inward[0] * v, frame.front[1] + frame.inward[1] * v) + LOT_TOP
    const y = lawn(0)
    const ly = (v: number) => lawn(v) - y
    const slope = Math.atan((lawn(frame.depth) - y) / frame.depth)
    // grupo no referencial do lote: origem no meio da testada, no gramado; +z para o fundo
    const group = new THREE.Group()
    lotMatrix(frame.front, frame.inward, y, new THREE.Vector3(1, 1, 1), 0).decompose(group.position, group.quaternion, group.scale)

    const mats: THREE.Material[] = []
    const clip = (m: THREE.Material) => {
      const c = m.clone()
      c.clippingPlanes = [plane]
      mats.push(c)
      return c
    }

    // a casa, nivelada, em escala uniforme, com a fachada no recuo frontal: assenta
    // na altura média do terreno sob ela, sobre um platô de concreto que preenche o desnível
    const zFront = pl.recuo, zBack = pl.recuo + pl.d
    const base = (ly(zFront) + ly(zBack)) / 2 + 0.12
    const house = new THREE.Group()
    for (const { geometry, material } of model.parts) {
      const mesh = new THREE.Mesh(geometry, clip(material))
      mesh.castShadow = !(material as THREE.MeshStandardMaterial).transparent
      mesh.receiveShadow = true
      house.add(mesh)
    }
    house.scale.setScalar(pl.scale)
    house.position.set(0, base, pl.recuo)
    group.add(house)

    const paveMat = clip(pavingMat)
    const plinthW = Math.min(frame.width - 0.3, pl.w + 1)
    const plinthH = base - Math.min(ly(zFront - 0.5), ly(zBack + 0.5)) + 0.3
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(plinthW, plinthH, pl.d + 1), paveMat)
    plinth.position.set(0, base - plinthH / 2, pl.recuo + pl.d / 2)
    plinth.receiveShadow = true
    group.add(plinth)

    // peças que acompanham a rampa do terreno (piso da entrada, muros)
    const onSlope = (o: THREE.Object3D, x: number, z: number, dy: number) => {
      o.position.set(x, ly(z) + dy, z)
      o.rotation.x = -slope
      group.add(o)
    }
    // entrada de carro e de pedestre: da calçada até a garagem e a porta. No modelo
    // normalizado a garagem fica em +x, que, visto da rua, é o lado esquerdo do lote
    const x0 = ENTRADA_X * pl.scale, x1 = frame.width / 2 - 0.15
    const drive = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.3, pl.recuo), paveMat)
    drive.receiveShadow = true
    onSlope(drive, (x0 + x1) / 2, pl.recuo / 2, -0.1)

    // muros de divisa nas laterais e no fundo; nas laterais começam um pouco antes da
    // fachada, e o jardim da frente fica aberto para a rua, como nas fotos de lançamento
    const wallM = clip(muroMat), capM = clip(capMat)
    const t = 0.15
    const wall = (len: number, x: number, z: number, along: 'x' | 'z') => {
      const body = new THREE.Mesh(along === 'x' ? new THREE.BoxGeometry(len, pl.muro + 0.4, t) : new THREE.BoxGeometry(t, pl.muro + 0.4, len), wallM)
      body.castShadow = body.receiveShadow = true
      onSlope(body, x, z, (pl.muro - 0.4) / 2)
      const cap = new THREE.Mesh(along === 'x' ? new THREE.BoxGeometry(len, 0.06, t + 0.06) : new THREE.BoxGeometry(t + 0.06, 0.06, len), capM)
      onSlope(cap, x, z, pl.muro + 0.03)
    }
    const z0 = Math.max(0, pl.recuo - 1)
    wall(frame.depth - z0, -frame.width / 2 + 0.08, (z0 + frame.depth) / 2, 'z')
    wall(frame.depth - z0, frame.width / 2 - 0.08, (z0 + frame.depth) / 2, 'z')
    wall(frame.width, 0, frame.depth - 0.08, 'x')

    return { group, house, plane, mats, top: { y0: y + Math.min(0, ly(frame.depth)) - 0.2, h: base + pl.h + 0.2 } }
  }, [model, frame, site])

  useLayoutEffect(() => {
    gl.localClippingEnabled = true
    const refresh = () => {
      gl.shadowMap.needsUpdate = true
    }
    const st = { h: 0 }
    plane.constant = top.y0 - 0.05
    const final = house.scale.clone()
    house.scale.multiplyScalar(0.94)
    const tl = gsap.timeline({ delay: 0.9, onUpdate: refresh, onComplete: refresh })
    tl.to(st, {
      h: top.h + 0.6,
      duration: 2,
      ease: 'power2.inOut',
      onUpdate: () => {
        plane.constant = top.y0 + st.h
      },
    })
    tl.to(house.scale, { x: final.x, y: final.y, z: final.z, duration: 1.2, ease: 'back.out(1.4)' }, 0.6)
    refresh()
    return () => {
      tl.kill()
      house.scale.copy(final)
      refresh()
    }
  }, [house, plane, top, gl])

  useEffect(
    () => () => {
      mats.forEach((m) => m.dispose())
      group.traverse((o) => {
        const g = (o as THREE.Mesh).geometry
        if (g?.type === 'BoxGeometry') g.dispose()
      })
    },
    [mats, group],
  )

  return <primitive object={group} />
}

/** a casa do lote selecionado (uma de cada vez; trocar de lote reconstrói a animação) */
export default function Casa({ site, frames }: { site: SiteData; frames: Map<string, LotFrame> }) {
  const selected = useStore((s) => s.selected)
  const model = useModel('casa')
  const lote = loteById(selected)
  const frame = selected ? frames.get(selected) : undefined
  if (!lote || !frame) return null
  if (!model) return null
  return <GlbHouse key={lote.id} model={model} frame={frame} site={site} />
}
