import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useFrame, useLoader } from '@react-three/fiber'
import { Water } from 'three/examples/jsm/objects/Water.js'
import type { WaterBody, WorldData } from './world/loadWorld'
import { FADE, SUN_COLOR, SUN_DIR } from './env'
import { QUALITY } from '../lib/quality'

/**
 * Rio Paranapanema: um plano de água (Water do three/examples, com espelho
 * planar que reflete o Sky e as margens) por nível d'água. O shader foi
 * estendido para recortar pela máscara assada (R = água, G = id do corpo) e
 * esmaecer junto com a borda do terreno.
 */

type Group = { level: number; ids: number[]; bbox: [number, number, number, number] }

/** junta corpos com nível parecido (o rio partido por uma ponte vira um plano só) */
function groupBodies(bodies: WaterBody[]): Group[] {
  const groups: Group[] = []
  for (const b of [...bodies].sort((a, z) => a.levelMeters - z.levelMeters)) {
    // ignora corpos inteiramente dentro da faixa esmaecida
    const [x0, z0, x1, z1] = b.bbox
    const nearest = Math.hypot(Math.max(x0, 0, -x1), Math.max(z0, 0, -z1))
    if (nearest > FADE.flatten - 50) continue
    const g = groups.find((g) => Math.abs(g.level - b.levelMeters) < 2 && g.ids.length < 4)
    if (g) {
      g.ids.push(b.id)
      g.level = Math.min(g.level, b.levelMeters)
      g.bbox = [Math.min(g.bbox[0], x0), Math.min(g.bbox[1], z0), Math.max(g.bbox[2], x1), Math.max(g.bbox[3], z1)]
    } else groups.push({ level: b.levelMeters, ids: [b.id], bbox: [x0, z0, x1, z1] })
  }
  return groups
}

const MASK_UNIFORMS = /* glsl */ `
uniform sampler2D uMask;
uniform float uMaskSize;
uniform vec4 uIds;
uniform vec2 uFade;
`
const MASK_APPLY = /* glsl */ `
  vec2 muv = vec2( worldPosition.x / uMaskSize + 0.5, 0.5 - worldPosition.z / uMaskSize );
  vec4 m = texture2D( uMask, muv );
  float wid = floor( m.g * 255.0 / 32.0 + 0.5 );
  vec4 hit = step( abs( vec4( wid ) - uIds ), vec4( 0.5 ) );
  float inGroup = clamp( hit.x + hit.y + hit.z + hit.w, 0.0, 1.0 );
  float edge = 1.0 - smoothstep( uFade.x, uFade.y, length( worldPosition.xz ) );
  float a = smoothstep( 0.3, 0.62, m.r ) * inGroup * edge;
  if ( a < 0.01 ) discard;
  gl_FragColor = vec4( outgoingLight, alpha * a );
`

export default function River({ world }: { world: WorldData }) {
  const normals = useLoader(THREE.TextureLoader, '/textures/waternormals.jpg')
  normals.wrapS = normals.wrapT = THREE.RepeatWrapping

  const waters = useMemo(() => {
    if (!world.meta.water || !world.waterMask) return []
    const list = groupBodies(world.meta.water.bodies).map((g) => {
      const pad = 40
      const [x0, z0, x1, z1] = g.bbox
      const w = x1 - x0 + pad * 2
      const d = z1 - z0 + pad * 2
      const water = new Water(new THREE.PlaneGeometry(w, d), {
        textureWidth: QUALITY.waterRes,
        textureHeight: QUALITY.waterRes,
        waterNormals: normals,
        sunDirection: SUN_DIR.clone(),
        sunColor: new THREE.Color(SUN_COLOR),
        waterColor: new THREE.Color('#1d5a50'),
        distortionScale: 2.2,
        fog: true,
        alpha: 0.97,
      })
      water.rotation.x = -Math.PI / 2
      water.position.set((x0 + x1) / 2, g.level - world.base, (z0 + z1) / 2)

      const mat = water.material as THREE.ShaderMaterial
      mat.transparent = true
      mat.uniforms.size.value = 2.4 // escala das ondulações (maior = mais fina)
      mat.uniforms.uMask = { value: world.waterMask }
      mat.uniforms.uMaskSize = { value: world.size }
      mat.uniforms.uIds = { value: new THREE.Vector4(...[0, 1, 2, 3].map((i) => g.ids[i] ?? -1)) }
      mat.uniforms.uFade = { value: new THREE.Vector2(FADE.start, FADE.flatten) }
      mat.fragmentShader = mat.fragmentShader
        .replace('uniform vec3 waterColor;', 'uniform vec3 waterColor;\n' + MASK_UNIFORMS)
        .replace('gl_FragColor = vec4( outgoingLight, alpha );', MASK_APPLY)
        // mais reflexo do céu mesmo olhando de cima (os 2% físicos deixam o rio preto visto do alto)
        .replace('float rf0 = 0.02;', 'float rf0 = 0.1;')
      return water
    })

    // cada espelho esconde os outros planos de água durante o próprio render
    // (senão um reflexo dispararia o espelho do outro, em cascata)
    for (const w of list) {
      const original = w.onBeforeRender.bind(w)
      w.onBeforeRender = (...args) => {
        for (const o of list) if (o !== w) o.visible = false
        original(...args)
        for (const o of list) if (o !== w) o.visible = true
      }
    }
    return list
  }, [world, normals])

  useEffect(
    () => () => {
      for (const w of waters) {
        w.geometry.dispose()
        ;(w.material as THREE.Material).dispose()
      }
    },
    [waters],
  )

  useFrame((_, dt) => {
    for (const w of waters) (w.material as THREE.ShaderMaterial).uniforms.time.value += dt * 0.5
  })

  return (
    <>
      {waters.map((w) => (
        <primitive key={w.uuid} object={w} />
      ))}
    </>
  )
}
