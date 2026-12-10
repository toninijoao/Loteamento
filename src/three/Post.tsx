import { forwardRef, useMemo } from 'react'
import { Uniform, Vector3 } from 'three'
import { BlendFunction, Effect, KernelSize, ToneMappingMode } from 'postprocessing'
import { EffectComposer, TiltShift, ToneMapping, Vignette } from '@react-three/postprocessing'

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
 * crescendo para cima e para baixo), grading quente e vinheta leve.
 * Não roda no celular: lá a cena vai sem pós-processamento.
 */
export default function Post() {
  return (
    <EffectComposer multisampling={4} enableNormalPass={false}>
      <TiltShift focusArea={0.42} feather={0.32} offset={0.04} rotation={0} kernelSize={KernelSize.MEDIUM} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <WarmGrade />
      <Vignette offset={0.32} darkness={0.42} />
    </EffectComposer>
  )
}
