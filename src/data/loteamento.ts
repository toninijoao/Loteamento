import geojsonRaw from './loteamento.geojson?raw'

/**
 * Dados do loteamento (gerados por scripts/digitize-lotes.mjs). Lidos uma vez e
 * compartilhados pela cena 3D (geometria) e pela interface (lista, filtros, card).
 */
export type Status = 'disponivel' | 'reservado' | 'vendido'
export type Tipo = 'residencial' | 'misto'

/** Propriedades de um lote (modelo de dados do briefing). */
export type Lote = {
  id: string
  quadra: string
  numero: number
  area_m2: number
  tipo: Tipo
  status: Status
  frente_rua: string
  modelo_casa: 'terrea' | 'sobrado' | 'comercial'
}
export type Area = { id: string; nome: string; tipo: 'verde' | 'institucional' | 'existente' }

export type Ring = [number, number][]
export type Feature =
  | { properties: { kind: 'contorno' }; geometry: { coordinates: [Ring] } }
  | { properties: { kind: 'quadra'; quadra: string }; geometry: { coordinates: [Ring] } }
  | { properties: { kind: 'lote' } & Lote; geometry: { coordinates: [Ring] } }
  | { properties: { kind: 'area' } & Area; geometry: { coordinates: [Ring] } }

export const GEOJSON = JSON.parse(geojsonRaw) as { features: Feature[] }

/** todos os lotes, na ordem do GeoJSON (o índice é o mesmo usado na geometria 3D) */
export const LOTES: Lote[] = GEOJSON.features.flatMap((f) => {
  if (f.properties.kind !== 'lote') return []
  const { kind: _k, ...lote } = f.properties
  return [lote]
})

export const LOTE_INDEX = new Map(LOTES.map((l, i) => [l.id, i]))

export const STATUS_LABEL: Record<Status, string> = {
  disponivel: 'Disponível',
  reservado: 'Reservado',
  vendido: 'Vendido',
}
export const TIPO_LABEL: Record<Tipo, string> = { residencial: 'Residencial', misto: 'Misto (res./com.)' }
export const MODELO_LABEL: Record<Lote['modelo_casa'], string> = {
  terrea: 'Sobrado moderno',
  sobrado: 'Sobrado moderno',
  comercial: 'Comercial / misto',
}
