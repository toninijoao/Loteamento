import { useLayoutEffect, useMemo } from 'react'
import * as THREE from 'three'
import gsap from 'gsap'
import { useThree } from '@react-three/fiber'
import { loteById, useStore } from '../state/store'
import type { Lote } from '../data/loteamento'
import type { SiteData } from './world/site'
import type { LotFrame } from './world/lotFrame'
import { BRAND_HEX } from '../theme/palette'

/**
 * Casa 3D que "brota" no lote escolhido. Modelagem procedural (sem .glb), em três
 * tipos, conforme o modelo do lote:
 *  - térrea (160 m²): volume único branco com platibanda, painel de ripas de
 *    madeira, pele de vidro e pergolado na garagem;
 *  - sobrado (250 m²): pavimento superior em balanço sobre a entrada, com vidro
 *    na fachada e lateral revestida de madeira;
 *  - comercial (lotes mistos): loja no térreo com vitrine e toldo, residência em cima.
 * A construção é encenada em etapas: terreno, laje, paredes subindo, cobertura
 * descendo e, por fim, os detalhes da fachada.
 */

const mat = (color: string, roughness = 0.85, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness })
const M = {
  branco: mat('#f1ede4'),
  concreto: mat('#b7b1a6', 0.9),
  laje: mat('#dcd6cb', 0.9),
  madeira: mat('#8b5a36', 0.7),
  vidro: mat('#2b3c48', 0.12, 0.35),
  escuro: mat('#3a3936', 0.6),
  grama: mat('#6d8b45', 1),
  piso: mat('#cfc8ba', 0.95),
  toldo: mat(BRAND_HEX.sunDeep, 0.7),
  verde: mat(BRAND_HEX.greenDark, 0.9),
}

/** etapas da construção (ordem de entrada na animação) */
const STAGE = { terreno: 0, laje: 1, paredes: 2, cobertura: 3, detalhes: 4 } as const

type Part = { mesh: THREE.Mesh; stage: number }

class Kit {
  parts: Part[] = []
  private geos: THREE.BufferGeometry[] = []
  constructor(private w: number) {}

  /** caixa com a base apoiada em y0 (para crescer de baixo para cima); x a partir do eixo da testada */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: THREE.Material, stage: number) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0)
    g.translate(0, (y1 - y0) / 2, 0)
    this.geos.push(g)
    const mesh = new THREE.Mesh(g, m)
    mesh.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2)
    // altura final guardada: a animação pode rodar duas vezes (StrictMode) e não pode partir de um estado já animado
    mesh.userData.y0 = y0
    mesh.castShadow = stage !== STAGE.terreno
    mesh.receiveShadow = true
    this.parts.push({ mesh, stage })
    return mesh
  }

  /** x relativo às bordas do lote: a partir da esquerda (l) ou da direita (r) */
  L = (d: number) => -this.w / 2 + d
  R = (d: number) => this.w / 2 - d

  dispose() {
    this.geos.forEach((g) => g.dispose())
  }
}

/** muro baixo na testada com o vão do portão e da garagem */
function terreno(k: Kit, w: number, d: number, garagem: [number, number]) {
  k.box(-w / 2, w / 2, -0.02, 0.06, 0.1, d - 0.1, M.grama, STAGE.terreno)
  k.box(garagem[0], garagem[1], 0, 0.1, 0.1, 5.2, M.piso, STAGE.terreno)
  const muro = (x0: number, x1: number) => x1 - x0 > 0.3 && k.box(x0, x1, 0, 0.9, 0.15, 0.35, M.concreto, STAGE.laje)
  muro(-w / 2, garagem[0] - 1.4) // vão de 1,2 m para o portão social
  muro(garagem[1], w / 2)
}

function terrea(k: Kit, w: number, d: number) {
  const x0 = k.L(1.2), x1 = k.R(0.8)
  const z0 = 5, z1 = Math.min(d - 3, z0 + 11)
  const gar: [number, number] = [x1 - 3, x1]
  terreno(k, w, d, gar)
  k.box(x0 - 0.2, x1 + 0.2, -0.3, 0.25, z0 - 0.2, z1 + 0.2, M.laje, STAGE.laje)
  k.box(x0, x1, 0.25, 3.1, z0, z1, M.branco, STAGE.paredes)
  // platibanda com beiral fino
  k.box(x0 - 0.35, x1 + 0.35, 3.1, 3.55, z0 - 0.35, z1 + 0.35, M.branco, STAGE.cobertura)
  k.box(x0 - 0.36, x1 + 0.36, 3.05, 3.12, z0 - 0.36, z1 + 0.36, M.escuro, STAGE.cobertura)
  // fachada: ripas de madeira, porta, pele de vidro
  const f = z0 - 0.06
  k.box(x0, x0 + 1.4, 0.25, 3.1, f, z0, M.madeira, STAGE.detalhes)
  k.box(x0 + 1.6, x0 + 2.6, 0.25, 2.4, f, z0, M.escuro, STAGE.detalhes)
  k.box(x0 + 2.9, x1 - 0.4, 0.9, 2.6, f, z0, M.vidro, STAGE.detalhes)
  // pergolado da garagem
  for (const x of [gar[0] + 0.1, gar[1] - 0.1]) k.box(x - 0.08, x + 0.08, 0.1, 2.7, 0.8, 0.96, M.escuro, STAGE.detalhes)
  for (let z = 0.9; z < z0; z += 0.55) k.box(gar[0], gar[1], 2.7, 2.82, z, z + 0.12, M.madeira, STAGE.detalhes)
}

function sobrado(k: Kit, w: number, d: number) {
  const x0 = k.L(1.5), x1 = k.R(1.5)
  const z0 = 5.5, z1 = Math.min(d - 3, z0 + 12)
  const gar: [number, number] = [x1 - 3.2, x1 - 0.2]
  terreno(k, w, d, gar)
  k.box(x0 - 0.2, x1 + 0.2, -0.3, 0.25, z0 - 0.2, z1 + 0.2, M.laje, STAGE.laje)
  k.box(x0, x1, 0.25, 3.1, z0, z1, M.branco, STAGE.paredes)
  // pavimento superior em balanço de 1,5 m sobre a entrada
  const zs = z0 - 1.5
  k.box(x0, x1, 3.1, 3.35, zs, z1, M.laje, STAGE.paredes)
  k.box(x0, x1, 3.35, 6.1, zs + 0.1, z1 - 2.5, M.branco, STAGE.paredes)
  k.box(x0 - 0.3, x1 + 0.3, 6.1, 6.6, zs - 0.2, z1 - 2.2, M.branco, STAGE.cobertura)
  k.box(x0 - 0.31, x1 + 0.31, 6.05, 6.12, zs - 0.21, z1 - 2.19, M.escuro, STAGE.cobertura)
  // terraço nos fundos
  k.box(x0, x1, 3.35, 4.4, z1 - 0.1, z1, M.vidro, STAGE.detalhes)
  // fachada: térreo com porta e garagem, superior com vidro e ripado
  const f0 = z0 - 0.06, f1 = zs + 0.04
  k.box(x0 + 0.5, x0 + 1.5, 0.25, 2.5, f0, z0, M.madeira, STAGE.detalhes)
  k.box(gar[0], gar[1], 0.25, 2.6, f0, z0, M.escuro, STAGE.detalhes)
  k.box(x0 + 0.4, x1 - 2.2, 3.7, 5.8, f1, zs + 0.1, M.vidro, STAGE.detalhes)
  k.box(x1 - 1.9, x1, 3.35, 6.1, f1, zs + 0.1, M.madeira, STAGE.detalhes)
  k.box(x0 - 0.06, x0, 3.35, 6.1, zs + 1, z1 - 3, M.madeira, STAGE.detalhes)
}

function comercial(k: Kit, w: number, d: number) {
  const x0 = k.L(0.3), x1 = k.R(0.3)
  const z0 = 0.6, z1 = Math.min(d - 4, 13)
  k.box(-w / 2, w / 2, -0.02, 0.06, 0.1, d - 0.1, M.grama, STAGE.terreno)
  k.box(-w / 2, w / 2, 0, 0.1, 0.1, z0 + 0.1, M.piso, STAGE.terreno)
  k.box(x0, x1, -0.3, 0.25, z0, z1, M.laje, STAGE.laje)
  // loja: pé-direito alto
  k.box(x0, x1, 0.25, 3.8, z0 + 0.3, z1, M.branco, STAGE.paredes)
  // residência em cima, recuada
  k.box(x0, x1, 3.8, 6.6, z0 + 2.5, z1, M.branco, STAGE.paredes)
  k.box(x0 - 0.2, x1 + 0.2, 6.6, 7.05, z0 + 2.3, z1 + 0.2, M.branco, STAGE.cobertura)
  // faixa do letreiro e toldo
  k.box(x0, x1, 3.0, 3.8, z0, z0 + 0.3, M.verde, STAGE.cobertura)
  k.box(x0 - 0.1, x1 + 0.1, 2.85, 3.0, z0 - 1.2, z0 + 0.3, M.toldo, STAGE.cobertura)
  // vitrine com montantes; terraço com guarda-corpo de vidro
  k.box(x0 + 0.3, x1 - 0.3, 0.25, 2.85, z0 + 0.24, z0 + 0.3, M.vidro, STAGE.detalhes)
  for (let x = x0 + 0.3; x <= x1 - 0.25; x += (x1 - x0 - 0.6) / 3) k.box(x - 0.06, x + 0.06, 0.25, 2.85, z0 + 0.2, z0 + 0.32, M.escuro, STAGE.detalhes)
  k.box(x0, x1, 3.8, 4.85, z0 + 0.3, z0 + 0.36, M.vidro, STAGE.detalhes)
  k.box(x0 + 0.6, x1 - 0.6, 4.3, 6.1, z0 + 2.44, z0 + 2.5, M.vidro, STAGE.detalhes)
}

const BUILDERS: Record<Lote['modelo_casa'], (k: Kit, w: number, d: number) => void> = { terrea, sobrado, comercial }

/** altura do topo da casa (para a câmera da vista e o enquadramento) */
export const HOUSE_HEIGHT: Record<Lote['modelo_casa'], number> = { terrea: 3.55, sobrado: 6.6, comercial: 7.05 }

function House({ lote, frame, site }: { lote: Lote; frame: LotFrame; site: SiteData }) {
  const gl = useThree((s) => s.gl)
  const { group, kit } = useMemo(() => {
    // a malha dos lotes é recuada 0,35 m de cada lado (linha de divisa)
    const w = frame.width - 0.8, d = frame.depth - 0.8
    const kit = new Kit(w)
    BUILDERS[lote.modelo_casa](kit, w, d)
    const group = new THREE.Group()
    const inner = new THREE.Group()
    inner.position.z = 0.4
    kit.parts.forEach((p) => inner.add(p.mesh))
    group.add(inner)
    const [fx, fz] = frame.front
    const [cx, cz] = frame.center
    group.position.set(fx, site.groundY(cx, cz) + 0.9, fz)
    group.rotation.y = Math.atan2(frame.inward[0], frame.inward[1])
    return { group, kit }
  }, [lote, frame, site])

  useLayoutEffect(() => {
    // a sombra do sol é estática (só recalculada quando algo muda): durante a obra, todo frame
    const refresh = () => {
      gl.shadowMap.needsUpdate = true
    }
    const tl = gsap.timeline({ delay: 0.9, onUpdate: refresh, onComplete: refresh })
    const START = [0, 0.3, 0.6, 1.25, 1.6]
    kit.parts.forEach(({ mesh, stage }, i) => {
      const at = START[stage] + (i % 5) * 0.04
      if (stage === STAGE.cobertura) {
        // a cobertura desce de cima e assenta
        const y = mesh.userData.y0 as number
        mesh.position.y = y + 7
        mesh.visible = false
        tl.set(mesh, { visible: true }, at)
        tl.to(mesh.position, { y, duration: 0.7, ease: 'power3.in' }, at)
      } else {
        mesh.position.y = mesh.userData.y0 as number
        mesh.scale.set(1, 0.001, 1)
        if (stage === STAGE.detalhes || stage === STAGE.terreno) mesh.scale.set(0.001, 0.001, 0.001)
        tl.to(mesh.scale, { x: 1, y: 1, z: 1, duration: stage === STAGE.paredes ? 0.75 : 0.45, ease: stage === STAGE.detalhes ? 'back.out(1.6)' : 'power3.out' }, at)
      }
    })
    refresh()
    return () => {
      tl.kill()
      refresh()
    }
  }, [kit, gl])

  useLayoutEffect(() => () => kit.dispose(), [kit])

  return <primitive object={group} />
}

/** a casa do lote selecionado (uma de cada vez; trocar de lote reconstrói a animação) */
export default function Casa({ site, frames }: { site: SiteData; frames: Map<string, LotFrame> }) {
  const selected = useStore((s) => s.selected)
  const lote = loteById(selected)
  const frame = selected ? frames.get(selected) : undefined
  if (!lote || !frame) return null
  return <House key={lote.id} lote={lote} frame={frame} site={site} />
}
