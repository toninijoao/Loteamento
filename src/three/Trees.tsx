import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { WorldData } from './world/loadWorld'
import { FADE } from './env'

/**
 * Mata ciliar instanciada: uma copa arredondada + tronco por árvore, posicionados
 * pelos pontos assados em trees.bin (x, z, escala, variação). A altura vem do relevo.
 */

function treeGeometry() {
  const tint = (g: THREE.BufferGeometry, c: THREE.Color) => {
    const n = g.attributes.position.count
    const colors = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    g.deleteAttribute('uv')
    return g
  }
  // copa: dois lóbulos de icosaedro deformados por ruído (silhueta irregular de mata nativa)
  const lobe = (radius: number, x: number, y: number, z: number, seed: number) => {
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(radius, 1)
    g.deleteAttribute('normal')
    g.deleteAttribute('uv')
    g = mergeVertices(g)
    const p = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i)
      const n = 1 + 0.16 * Math.sin(vx * 1.7 + seed) * Math.cos(vz * 1.9 - seed) + 0.1 * Math.sin(vy * 2.3 + seed * 2)
      p.setXYZ(i, vx * n, vy * n * 0.72, vz * n)
    }
    g.computeVertexNormals()
    g.translate(x, y, z)
    return g
  }
  const canopy = mergeGeometries([lobe(3.9, 0, 7, 0, 0.3), lobe(2.9, 2.1, 8.2, -1.2, 2.1)])
  const trunk = new THREE.CylinderGeometry(0.28, 0.42, 5.5, 5, 1, true)
  trunk.translate(0, 2.75, 0)
  return mergeGeometries([tint(canopy, new THREE.Color(1, 1, 1)), tint(trunk, new THREE.Color(0.42, 0.33, 0.25))])
}

const PALETTE = ['#334d25', '#2a4420', '#3b5728', '#2e4824', '#4a6332'].map((c) => new THREE.Color(c))
const IPE = new THREE.Color('#e3b23c') // ipê-amarelo ocasional

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export default function Trees({ world, onReady }: { world: WorldData; onReady?: () => void }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const geometry = useMemo(treeGeometry, [])
  const material = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), [])
  const data = world.trees
  const stride = world.meta.trees?.stride ?? 4
  const count = data ? data.length / stride : 0

  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh || !data) return
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const s = new THREE.Vector3()
    const c = new THREE.Color()
    const up = new THREE.Vector3(0, 1, 0)
    let n = 0
    for (let i = 0; i < count; i++) {
      const x = data[i * stride]
      const z = data[i * stride + 1]
      const variation = data[i * stride + 3]
      // árvores diminuem e somem junto com a borda esmaecida
      const scale = data[i * stride + 2] * (1 - smoothstep(FADE.start + 50, FADE.start + 300, Math.hypot(x, z)))
      if (scale < 0.08) continue
      p.set(x, world.sampleHeight(x, z) - 0.6, z)
      q.setFromAxisAngle(up, variation * Math.PI * 2)
      s.set(scale * (0.9 + variation * 0.25), scale * (0.85 + ((variation * 7.3) % 1) * 0.35), scale * (0.9 + variation * 0.2))
      m.compose(p, q, s)
      mesh.setMatrixAt(n, m)
      if (variation > 0.988) c.copy(IPE)
      else c.copy(PALETTE[Math.floor(variation * 97) % PALETTE.length]).multiplyScalar(0.9 + ((variation * 13.7) % 1) * 0.25)
      mesh.setColorAt(n, c)
      n++
    }
    mesh.count = n
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
    onReady?.()
  }, [data, count, stride, world, onReady])

  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])

  if (!data || !count) return null
  return <instancedMesh ref={ref} args={[geometry, material, count]} castShadow receiveShadow />
}
