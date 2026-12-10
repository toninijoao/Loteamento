import * as THREE from 'three'

/**
 * Constantes do ambiente. Sistema local: 1 unidade = 1 m, origem no centro do
 * recorte de satélite, +X = leste (rio), -Z = norte, Y = altitude relativa ao centro.
 */

/** Sol de fim de tarde de verão em Piraju: poente a oés-sudoeste, ~15° de altura. */
export const SUN_DIR = new THREE.Vector3(-0.89, 0.27, 0.36).normalize()
export const SUN_COLOR = '#ffd3a1'

/** Névoa atmosférica (exponencial²). A cor acompanha o horizonte do Sky. */
export const FOG_COLOR = '#dfe3e2'
export const FOG_DENSITY = 0.0004

/**
 * Esmaecimento radial da borda:
 * - cor: de `start` a `end` o satélite funde para o "chão distante";
 * - água: some entre `start` e `flatten` (antes de o relevo subir);
 * - relevo: de `flatten` a `end` aplaina até a altura do anel externo.
 */
export const FADE = { start: 950, flatten: 1150, end: 1400 }

/** Centro aproximado do loteamento (refinar com o GeoJSON na fase 3). */
export const SITE = new THREE.Vector3(250, 0, -30)
