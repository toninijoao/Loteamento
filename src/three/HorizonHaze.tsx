import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { FOG_COLOR } from './env'

/**
 * Faixa de bruma no horizonte: um cilindro aberto que acompanha a câmera, na cor
 * da névoa, opaco na linha do horizonte e transparente alguns graus acima.
 * Funde o chão enevoado com o Sky em qualquer direção (o céu muda de cor
 * conforme o azimute; a névoa não), sem costura visível.
 */
const RADIUS = 5000
const HEIGHT = 950 // ≈ 10° acima do horizonte

export default function HorizonHaze({ baseY }: { baseY: number }) {
  const ref = useRef<THREE.Mesh>(null)
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        fog: false,
        // a névoa do three entra depois do tone mapping; a bruma precisa da mesma cor crua
        toneMapped: false,
        uniforms: { uColor: { value: new THREE.Color(FOG_COLOR) } },
        vertexShader: /* glsl */ `
          varying float vH;
          #include <common>
          #include <logdepthbuf_pars_vertex>
          void main() {
            vH = uv.y;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            #include <logdepthbuf_vertex>
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying float vH;
          #include <common>
          #include <logdepthbuf_pars_fragment>
          void main() {
            #include <logdepthbuf_fragment>
            float a = 1.0 - smoothstep(0.0, 1.0, vH);
            gl_FragColor = vec4(uColor, a * a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    [],
  )
  useFrame(({ camera }) => {
    if (ref.current) ref.current.position.set(camera.position.x, baseY + HEIGHT / 2, camera.position.z)
  })
  return (
    <mesh ref={ref} material={material} renderOrder={-1} frustumCulled={false}>
      <cylinderGeometry args={[RADIUS, RADIUS, HEIGHT, 64, 1, true]} />
    </mesh>
  )
}
