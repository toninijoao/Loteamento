/**
 * Paleta oficial do Alto Beira Rio. As mesmas strings estão como tokens CSS em
 * src/styles/global.css (mantenha os dois em sincronia). O Three.js não lê
 * oklch(), então a cena converte para hex com `oklchToHex`.
 */
export const BRAND = {
  blue: 'oklch(58% .12 240)',
  green: 'oklch(62% .13 135)',
  greenDark: 'oklch(48% .12 138)',
  ink: 'oklch(18% .02 40)',
  paper: 'oklch(97% .01 85)',
  sun: 'oklch(82% .16 78)',
  /** derivado do sun (mais escuro e alaranjado): contorno dos lotes mistos, como o laranja do mapa oficial */
  sunDeep: 'oklch(68% .17 55)',
} as const

/** oklch(L% C H) -> #rrggbb (sRGB, com recorte de gama simples) */
export function oklchToHex(css: string): string {
  const m = css.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)/)
  if (!m) throw new Error(`cor oklch inválida: ${css}`)
  const L = Number(m[1]) / 100, C = Number(m[2]), h = (Number(m[3]) * Math.PI) / 180
  const a = C * Math.cos(h), b = C * Math.sin(h)
  // OKLab -> LMS -> sRGB linear (Björn Ottosson)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const lin = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ]
  const enc = (x: number) => {
    const v = Math.min(1, Math.max(0, x))
    return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055
  }
  return '#' + lin.map((x) => Math.round(enc(x) * 255).toString(16).padStart(2, '0')).join('')
}

export const BRAND_HEX = Object.fromEntries(
  Object.entries(BRAND).map(([k, v]) => [k, oklchToHex(v)]),
) as Record<keyof typeof BRAND, string>
