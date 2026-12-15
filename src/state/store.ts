import { useSyncExternalStore } from 'react'
import { LOTES, LOTE_INDEX, type Lote, type Status, type Tipo } from '../data/loteamento'

/**
 * Estado da escolha de lotes, compartilhado entre a cena 3D e a interface.
 * Sem biblioteca: um objeto imutável + assinantes. A cena lê com `getState()` /
 * `subscribe()` (sem re-render do React); a interface usa `useStore(selector)`.
 *
 * Sem backend (briefing): uma reserva só muda o status no estado local, que fica
 * guardado no localStorage deste navegador.
 */
export type Filters = {
  status: Record<Status, boolean>
  area: 'todos' | 160 | 250
  tipo: 'todos' | Tipo
}

export type State = {
  /**
   * lote em foco: a câmera voa até ele e o card aparece. Vale em qualquer seção;
   * rolar a página solta o foco (a casa e a seleção continuam, para a reserva).
   */
  focused: boolean
  /** câmera na altura dos olhos, no lote escolhido, olhando para o rio */
  vista: boolean
  hovered: string | null
  selected: string | null
  filters: Filters
  /** destaque passageiro de um tamanho (hover nos cards de tamanho): os outros lotes apagam */
  highlightArea: 160 | 250 | null
  /** status alterados no navegador (reservas feitas pelo formulário) */
  overrides: Record<string, Status>
  /** lotes escolhidos para reservar juntos, na ordem em que foram adicionados */
  carrinho: string[]
}

const STORAGE_KEY = 'alto-beira-rio:reservas'
const CART_KEY = 'alto-beira-rio:carrinho'

function loadCart(overrides: Record<string, Status>): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY) ?? '[]') as string[]
    // só lotes que ainda existem e continuam disponíveis
    return parsed.filter((id) => {
      const i = LOTE_INDEX.get(id)
      return i != null && (overrides[id] ?? LOTES[i].status) === 'disponivel'
    })
  } catch {
    return []
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* modo privado: fica só na memória */
  }
}

function loadOverrides(): Record<string, Status> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as Record<string, Status>) : {}
    // ignora ids que não existem mais (o GeoJSON pode ser regerado)
    return Object.fromEntries(Object.entries(parsed).filter(([id]) => LOTE_INDEX.has(id)))
  } catch {
    return {}
  }
}

let state: State = {
  focused: false,
  vista: false,
  hovered: null,
  selected: null,
  filters: { status: { disponivel: true, reservado: true, vendido: true }, area: 'todos', tipo: 'todos' },
  highlightArea: null,
  overrides: {},
  carrinho: [],
}
if (typeof window !== 'undefined') {
  state.overrides = loadOverrides()
  state.carrinho = loadCart(state.overrides)
}

const listeners = new Set<() => void>()

export const getState = () => state
export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach((fn) => fn())
}

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(state))
}

// ---------------------------------------------------------------- consultas

export const statusOf = (lote: Lote, s: State = state): Status => s.overrides[lote.id] ?? lote.status

export function matches(lote: Lote, s: State = state) {
  const f = s.filters
  return (
    f.status[statusOf(lote, s)] &&
    (f.area === 'todos' || lote.area_m2 === f.area) &&
    (f.tipo === 'todos' || lote.tipo === f.tipo)
  )
}

export const loteById = (id: string | null) => (id == null ? null : LOTES[LOTE_INDEX.get(id) ?? -1] ?? null)

// ---------------------------------------------------------------- ações

/** solta o foco do lote (a câmera volta ao roteiro do scroll); a seleção continua */
export const unfocus = () => {
  if (state.focused) set({ focused: false, vista: false })
}
export const setHovered = (id: string | null) => {
  if (state.hovered !== id) set({ hovered: id })
}
export const select = (id: string | null) => {
  if (state.selected !== id || state.focused !== (id != null)) set({ selected: id, focused: id != null, vista: false })
}
export const setVista = (on: boolean) => {
  if (state.vista !== on && (!on || (state.selected && state.focused))) set({ vista: on, hovered: null })
}
export const setFilters = (patch: Partial<Filters>) => {
  const filters = { ...state.filters, ...patch }
  // um lote selecionado que saiu do filtro deixa de estar selecionado
  const sel = loteById(state.selected)
  set({ filters, selected: sel && matches(sel, { ...state, filters }) ? state.selected : null })
}
export const setHighlightArea = (a: State['highlightArea']) => {
  if (state.highlightArea !== a) set({ highlightArea: a })
}
export const toggleStatus = (st: Status) =>
  setFilters({ status: { ...state.filters.status, [st]: !state.filters.status[st] } })

// ---------------------------------------------------------------- reserva de vários lotes

export const inCart = (id: string, s: State = state) => s.carrinho.includes(id)

function setCart(carrinho: string[]) {
  save(CART_KEY, carrinho)
  set({ carrinho })
}

/** põe o lote na reserva (só disponível); devolve se entrou */
export function addToCart(id: string): boolean {
  const lote = loteById(id)
  if (!lote || statusOf(lote) !== 'disponivel') return false
  if (!inCart(id)) setCart([...state.carrinho, id])
  return true
}
export const removeFromCart = (id: string) => {
  if (inCart(id)) setCart(state.carrinho.filter((x) => x !== id))
}
export const toggleCart = (id: string) => (inCart(id) ? removeFromCart(id) : addToCart(id))
export const clearCart = () => setCart([])

/**
 * Reserva de uma vez todos os lotes da lista que ainda estão disponíveis e
 * esvazia a lista. Devolve os ids reservados.
 */
export function reserveCart(): string[] {
  const ok = state.carrinho.filter((id) => {
    const lote = loteById(id)
    return lote != null && statusOf(lote) === 'disponivel'
  })
  const overrides = { ...state.overrides }
  for (const id of ok) overrides[id] = 'reservado'
  save(STORAGE_KEY, overrides)
  save(CART_KEY, [])
  set({ overrides, carrinho: [] })
  return ok
}

// só em dev: permite selecionar lotes pelo console / Playwright
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __select: typeof select }).__select = select
