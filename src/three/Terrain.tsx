import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { WorldData } from './world/loadWorld'
import { FADE } from './env'

/**
 * Malha de relevo com o satélite. No anel FADE a textura funde para a cor média
 * ("chão distante") e o relevo já vem aplainado do loader; além dele, um anel
 * plano da mesma cor vai até o horizonte e some na névoa — a borda quadrada
 * do recorte deixa de existir.
 */
export default function Terrain({ world }: { world: WorldData }) {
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

  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ map: world.satellite, roughness: 0.96, metalness: 0 })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uFarColor = { value: world.farColor }
      shader.uniforms.uFade = { value: new THREE.Vector2(FADE.start, FADE.end) }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vFadePos;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvFadePos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uFarColor;\nuniform vec2 uFade;\nvarying vec3 vFadePos;')
        .replace(
          '#include <map_fragment>',
          '#include <map_fragment>\n' +
            'diffuseColor.rgb = mix(diffuseColor.rgb, uFarColor, smoothstep(uFade.x, uFade.y, length(vFadePos.xz)));',
        )
    }
    return m
  }, [world])

  const skirtColor = useMemo(() => world.farColor.clone(), [world])

  useEffect(() => () => { geometry.dispose(); material.dispose() }, [geometry, material])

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
