import { useEffect, useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import gsap from 'gsap'
import { useThree } from '@react-three/fiber'
import { loteById, useStore } from '../state/store'
import type { Lote } from '../data/loteamento'
import type { SiteData } from './world/site'
import type { LotFrame } from './world/lotFrame'
import { lotMatrix, useModel, type BakedModel } from './models'

/**
 * Casa 3D (.glb, ver models.ts): nenhuma casa fica fixa no mapa; o sobrado só
 * "brota" no lote escolhido, com um plano de corte subindo do chão ao telhado.
 */

/** altura do topo da casa no lote (o sobrado tem ~6 m) */
export function houseHeight(_lote: Lote) {
  return 6.2
}

// ---------------------------------------------------------------- casas .glb

/** a malha dos lotes fica 0,9 m acima do plano do chão (camadas em Loteamento.tsx) */
const LOT_TOP = 0.9
/** recuo frontal do sobrado (garagem e jardim de entrada), em m */
const RECUO = 4

/**
 * Escala do sobrado (16 m de fachada) para a testada do lote: a largura encaixa
 * com 0,6 m de cada lado; altura e profundidade encolhem menos, para a casa não
 * virar maquete de brinquedo nos lotes estreitos.
 */
function casaScale(model: BakedModel, fr: LotFrame) {
  const sx = Math.min(1, (fr.width - 1.2) / model.size.x)
  const s = Math.max(sx, 0.6, Math.min(0.85, sx * 1.35, (fr.depth - RECUO - 2) / model.size.z))
  return new THREE.Vector3(sx, s, s)
}

/**
 * O sobrado .glb no lote escolhido, "construído" de baixo para cima: um plano de
 * corte sobe do chão ao telhado (clipping por material) enquanto a casa assenta.
 */
function GlbHouse({ model, frame, site }: { model: BakedModel; frame: LotFrame; site: SiteData }) {
  const gl = useThree((s) => s.gl)
  const { group, plane, mats, top } = useMemo(() => {
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)
    const scale = casaScale(model, frame)
    const y = site.groundY(frame.center[0], frame.center[1]) + LOT_TOP
    const group = new THREE.Group()
    lotMatrix(frame.front, frame.inward, y, scale, RECUO).decompose(group.position, group.quaternion, group.scale)
    const mats: THREE.Material[] = []
    for (const { geometry, material } of model.parts) {
      const m = material.clone()
      m.clippingPlanes = [plane]
      mats.push(m)
      const mesh = new THREE.Mesh(geometry, m)
      mesh.castShadow = !(material as THREE.MeshStandardMaterial).transparent
      mesh.receiveShadow = true
      group.add(mesh)
    }
    return { group, plane, mats, top: { y0: y, h: model.size.y * scale.y } }
  }, [model, frame, site])

  useLayoutEffect(() => {
    gl.localClippingEnabled = true
    const refresh = () => {
      gl.shadowMap.needsUpdate = true
    }
    const st = { h: 0 }
    plane.constant = top.y0 - 0.05
    group.scale.multiplyScalar(0.94)
    const final = group.scale.clone().divideScalar(0.94)
    const tl = gsap.timeline({ delay: 0.9, onUpdate: refresh, onComplete: refresh })
    tl.to(st, {
      h: top.h + 0.6,
      duration: 2,
      ease: 'power2.inOut',
      onUpdate: () => {
        plane.constant = top.y0 + st.h
      },
    })
    tl.to(group.scale, { x: final.x, y: final.y, z: final.z, duration: 1.2, ease: 'back.out(1.4)' }, 0.6)
    refresh()
    return () => {
      tl.kill()
      group.scale.copy(final)
      refresh()
    }
  }, [group, plane, top, gl])

  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats])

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
