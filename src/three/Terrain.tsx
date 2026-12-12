import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import type { WorldData } from './world/loadWorld'
import type { Poly } from './world/site'
import { scrollState } from '../lib/scroll'
import { CAPITULOS } from '../ui/Indice'
import { FADE } from './env'

const RIO = CAPITULOS.findIndex((c) => c.id === 'rio')

/**
 * Máscara de destaque: o contorno do loteamento pintado em branco e desfocado
 * (~100 m de halo), no mesmo enquadramento do satélite. Fora dela o satélite
 * perde cor e brilho, e o loteamento salta, como numa imagem de lançamento.
 */
function focusMask(outline: Poly, size: number) {
  const N = 1024
  const px = (m: number) => (m / size + 0.5) * N
  const shape = document.createElement('canvas')
  shape.width = shape.height = N
  const g = shape.getContext('2d')!
  g.fillStyle = '#fff'
  g.beginPath()
  outline.forEach(([x, z], i) => (i ? g.lineTo(px(x), px(z)) : g.moveTo(px(x), px(z))))
  g.closePath()
  g.fill()
  const out = document.createElement('canvas')
  out.width = out.height = N
  const o = out.getContext('2d')!
  o.fillStyle = '#000'
  o.fillRect(0, 0, N, N)
  o.filter = `blur(${Math.round((60 / size) * N)}px)`
  o.drawImage(shape, 0, 0)
  const tex = new THREE.CanvasTexture(out)
  tex.flipY = false
  tex.colorSpace = THREE.NoColorSpace
  return tex
}

/**
 * Malha de relevo com o satélite. No anel FADE a textura funde para a cor média
 * ("chão distante") e o relevo já vem aplainado do loader; além dele, um anel
 * plano da mesma cor vai até o horizonte e some na névoa — a borda quadrada
 * do recorte deixa de existir.
 */
export default function Terrain({ world, focus }: { world: WorldData; focus: Poly }) {
  const geometry = useMemo(() => {
    const { size, grid, heights } = world
    const g = new THREE.PlaneGeometry(size, size, grid - 1, grid - 1)
    g.rotateX(-Math.PI / 2) // linha 0 do plano vai para -Z (norte), igual ao elevation.bin
    const pos = g.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) pos.setY(i, heights[i])
    pos.needsUpdate = true
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }, [world])

  const { material, mask, amount } = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ map: world.satellite, roughness: 0.96, metalness: 0 })
    const mask = focusMask(focus, world.size)
    const amount = { value: 1 }
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uFarColor = { value: world.farColor }
      shader.uniforms.uFade = { value: new THREE.Vector2(FADE.start, FADE.end) }
      shader.uniforms.uFocus = { value: mask }
      shader.uniforms.uFocusSize = { value: world.size }
      shader.uniforms.uFocusAmt = amount
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFadePos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvFadePos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec3 uFarColor;\nuniform vec2 uFade;\nuniform sampler2D uFocus;\nuniform float uFocusSize;\nuniform float uFocusAmt;\nvarying vec3 vFadePos;',
        )
        .replace(
          '#include <map_fragment>',
          /* glsl */ `#include <map_fragment>
          {
            // destaque do loteamento: o entorno perde ~45% da cor e ~20% do brilho
            float inFocus = texture2D(uFocus, vFadePos.xz / uFocusSize + 0.5).r;
            float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
            vec3 muted = mix(vec3(lum), diffuseColor.rgb, 0.55) * 0.8;
            diffuseColor.rgb = mix(diffuseColor.rgb, muted, (1.0 - inFocus) * uFocusAmt);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, uFarColor, smoothstep(uFade.x, uFade.y, length(vFadePos.xz)));`,
        )
    }
    return { material: m, mask, amount }
  }, [world, focus])

  // na seção do rio o entorno (mata ciliar, marina) é o assunto: o destaque alivia
  useFrame(() => {
    const d = Math.abs(scrollState.f - RIO)
    amount.value = 1 - 0.6 * Math.max(0, 1 - d / 0.7)
  })

  const skirtColor = useMemo(() => world.farColor.clone(), [world])

  useEffect(() => () => { geometry.dispose(); material.dispose(); mask.dispose() }, [geometry, material, mask])

  return (
    <group>
      <mesh geometry={geometry} material={material} receiveShadow />
      {/* anel externo até o horizonte; um pouco abaixo para não brigar com a borda aplainada */}
      <mesh rotation-x={-Math.PI / 2} position-y={world.edgeHeight - 1.5} receiveShadow>
        <ringGeometry args={[FADE.end - 10, 24000, 160, 1]} />
        <meshStandardMaterial color={skirtColor} roughness={1} />
      </mesh>
    </group>
  )
}
