import * as THREE from 'three'
import type { LotFrame } from './world/lotFrame'

/**
 * Constantes do ambiente. Sistema local: 1 unidade = 1 m, origem no centro do
 * recorte de satélite, +X = leste (rio), -Z = norte, Y = altitude relativa ao centro.
 */

/** Sol de fim de tarde de verão em Piraju: poente a oés-sudoeste, ~15° de altura. */
export const SUN_DIR = new THREE.Vector3(-0.89, 0.27, 0.36).normalize()
export const SUN_COLOR = '#ffd3a1'

/**
 * Névoa atmosférica azulada, linear: nada até FOG_NEAR (a câmera fica a
 * ~1–1,6 km do chão), e só a distância vai ganhando o azul do ar.
 */
export const FOG_COLOR = '#9db5c9'
export const FOG_NEAR = 2000
export const FOG_FAR = 6500

/**
 * Esmaecimento radial da borda:
 * - cor: de `start` a `end` o satélite funde para a cor da névoa (a borda da malha some);
 * - água: some entre `start` e `flatten` (antes de o relevo subir);
 * - relevo: de `flatten` a `end` aplaina até a altura do anel externo.
 */
export const FADE = { start: 1080, flatten: 1220, end: 1460 }

/** Centro do loteamento (média do contorno em src/data/loteamento.geojson). Y vem do terreno. */
export const SITE = new THREE.Vector3(355, 0, -20)

/**
 * Pontos que a câmera enquadra, preenchidos pelo World quando o loteamento carrega
 * (o CameraRig recalcula os enquadramentos quando `version` muda).
 */
export const SITE_FRAME = {
  version: 0,
  /** contorno do loteamento em metros locais [x, z] */
  outline: [] as [number, number][],
  /** contorno + vértices de todos os lotes, para enquadrar trechos do loteamento */
  points: [] as [number, number][],
  /** testada/fundo de cada lote, para a casa e o voo da câmera */
  lots: new Map<string, LotFrame>(),
  /** altura do chão do loteamento */
  groundY: (_x: number, _z: number) => SITE.y,
}

/** trechos do Rio Paranapanema ao norte/nordeste do loteamento [x, z, y relativo ao chão] (do satélite; ao sul a margem entra na névoa da borda) */
export const RIVER_POINTS: [number, number, number][] = [
  [720, -430, -60],
  [930, -150, -60], // o trecho mais próximo (usado no hero)
  [560, -650, -60],
]
