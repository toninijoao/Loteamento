import { forwardRef, useEffect, useMemo, useRef } from 'react'
import { Uniform, Vector3 } from 'three'
import gsap from 'gsap'
import { BlendFunction, Effect, KernelSize, ToneMappingMode, type TiltShiftEffect } from 'postprocessing'
import { getState, subscribe } from '../state/store'
import { Bloom, EffectComposer, SMAA, TiltShift, ToneMapping, Vignette } from '@react-three/postprocessing'

/**
 * Grading de fim de tarde, depois do tone mapping (espaço de exibição):
 *  - saturação −15%
 *  - split toning: luzes puxadas para o âmbar, sombras para um marrom-rosado quente
 *  - um leve "lift" nas sombras, que tira o preto duro de render
 */
const gradeShader = /* glsl */ `
  uniform float uSaturation;
  uniform vec3 uShadowTint;
  uniform vec3 uHighlightTint;
  uniform float uLift;

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 c = inputColor.rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, 1.0 + uSaturation);
    vec3 tint = mix(uShadowTint, uHighlightTint, smoothstep(0.05, 0.85, l));
    c *= tint;
    c = uLift + c * (1.0 - uLift);
    outputColor = vec4(clamp(c, 0.0, 1.0), inputColor.a);
  }
`

class WarmGradeEffect extends Effect {
  constructor() {
    super('WarmGradeEffect', gradeShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, Uniform>([
        ['uSaturation', new Uniform(-0.15)],
        ['uShadowTint', new Uniform(new Vector3(1.0, 0.95, 0.93))],
        ['uHighlightTint', new Uniform(new Vector3(1.05, 1.0, 0.9))],
        ['uLift', new Uniform(0.025)],
      ]),
    })
  }
}

const WarmGrade = forwardRef<WarmGradeEffect>(function WarmGrade(_, ref) {
  const effect = useMemo(() => new WarmGradeEffect(), [])
  return <primitive ref={ref} object={effect} dispose={null} />
})

/**
 * Efeito maquete: tilt-shift suave (faixa nítida no meio do quadro, desfoque
 * crescendo para cima e para baixo), bloom leve (só o que passa do branco em HDR:
 * o brilho do sol na água e nas fachadas), grading quente, vinheta leve e SMAA.
 * O SMAA substitui o MSAA do composer (mais barato, ~1 passada a mais).
 * Não roda no celular: lá a cena vai sem pós-processamento (lib/quality).
 */
/** faixa nítida do tilt-shift: estreita na maquete, larga no lote (a casa fica nítida), nenhuma na vista */
const FOCUS_AREA = { mapa: 0.42, lote: 0.95, vista: 3 }

export default function Post() {
  const tilt = useRef<TiltShiftEffect>(null)
  useEffect(() => {
    let last = ''
    const sync = () => {
      const s = getState()
      const mode = s.selected && s.vista ? 'vista' : s.selected && s.mapActive ? 'lote' : 'mapa'
      if (mode === last || !tilt.current) return
      last = mode
      gsap.to(tilt.current, { focusArea: FOCUS_AREA[mode], duration: 1.6, ease: 'power2.inOut', overwrite: 'auto' })
    }
    sync()
    return subscribe(sync)
  }, [])
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      <Bloom mipmapBlur luminanceThreshold={1} luminanceSmoothing={0.2} intensity={0.35} radius={0.6} />
      <TiltShift ref={tilt} focusArea={FOCUS_AREA.mapa} feather={0.32} offset={0.04} rotation={0} kernelSize={KernelSize.MEDIUM} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <WarmGrade />
      <Vignette offset={0.32} darkness={0.42} />
      <SMAA />
    </EffectComposer>
  )
}
