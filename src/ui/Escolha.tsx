import { useEffect, useMemo, useState } from 'react'
import { LOTES, MODELO_LABEL, STATUS_LABEL, TIPO_LABEL, type Status } from '../data/loteamento'
import { getState, loteById, matches, select, setFilters, setVista, statusOf, toggleCart, toggleStatus, unfocus, useStore } from '../state/store'
import { scrollToSection } from '../lib/scroll'

const STATUS_ORDER: Status[] = ['disponivel', 'reservado', 'vendido']

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: [T, string][]
  onChange: (v: T) => void
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} className="seg__opt" onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  )
}

const QUADRAS = [...new Set(LOTES.map((l) => l.quadra))].sort()

/**
 * Escolha pela lista (celular): no mapa em retrato cada lote tem poucos pixels,
 * então quadra + lote em dois seletores nativos. Respeita os filtros.
 */
function Lista() {
  const filters = useStore((s) => s.filters)
  const overrides = useStore((s) => s.overrides)
  const selected = useStore((s) => s.selected)
  const sel = loteById(selected)
  const [quadra, setQuadra] = useState(sel?.quadra ?? '')
  useEffect(() => {
    if (sel) setQuadra(sel.quadra)
  }, [sel])
  const s = { ...getState(), filters, overrides }
  const lotes = LOTES.filter((l) => l.quadra === quadra && matches(l, s))
  return (
    <div className="lista">
      <label>
        <span>Quadra</span>
        <select value={quadra} onChange={(e) => setQuadra(e.target.value)}>
          <option value="">—</option>
          {QUADRAS.map((q) => (
            <option key={q} value={q}>
              {q}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Lote</span>
        <select value={sel?.quadra === quadra ? sel.id : ''} disabled={!quadra} onChange={(e) => select(e.target.value || null)}>
          <option value="">{quadra ? `${lotes.length} no filtro` : 'escolha a quadra'}</option>
          {lotes.map((l) => (
            <option key={l.id} value={l.id}>
              {String(l.numero).padStart(2, '0')} · {l.area_m2} m² · {STATUS_LABEL[statusOf(l, s)]}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

/** Card de filtros + legenda (os chips de status são a própria legenda). */
function Filtros() {
  const filters = useStore((s) => s.filters)
  const overrides = useStore((s) => s.overrides)
  const total = useMemo(
    () => LOTES.filter((l) => matches(l, { ...getState(), filters, overrides })).length,
    [filters, overrides],
  )

  return (
    <div className="glass copy" data-reveal>
      <p className="eyebrow">Mapa interativo</p>
      <h2>
        Escolha o seu <span className="hl">lote</span>
      </h2>
      <p className="escolha__lead">
        Toque em um lote <strong>verde</strong> para ver a casa surgir. Reserve quantos quiser, sem custo.
      </p>
      <div className="filtros">
        <div className="filtro">
          <span className="filtro__label">Status</span>
          <div className="chips" role="group" aria-label="Status">
            {STATUS_ORDER.map((st) => (
              <button key={st} type="button" className="chip" aria-pressed={filters.status[st]} onClick={() => toggleStatus(st)}>
                <i className={`dot dot--${st}`} /> {STATUS_LABEL[st]}
              </button>
            ))}
          </div>
        </div>
        <div className="filtro">
          <span className="filtro__label">Tamanho</span>
          <Segmented
            label="Tamanho"
            value={filters.area}
            options={[['todos', 'Todos'], [160, '160 m²'], [250, '250 m²']]}
            onChange={(area) => setFilters({ area })}
          />
        </div>
        <div className="filtro">
          <span className="filtro__label">Tipo</span>
          <Segmented
            label="Tipo"
            value={filters.tipo}
            options={[['todos', 'Todos'], ['residencial', 'Residencial'], ['misto', 'Misto']]}
            onChange={(tipo) => setFilters({ tipo })}
          />
        </div>
      </div>
      <Lista />
      <div className="filtros__rodape">
        <span>
          <strong>{total}</strong> {total === 1 ? 'lote' : 'lotes'} no filtro
        </span>
        <span className="muted">
          <i className="dot dot--misto" /> contorno laranja = misto
        </span>
      </div>
    </div>
  )
}

/** Card do lote em foco: fixo sobre a cena, aparece em qualquer seção. */
export function LoteCard() {
  const selected = useStore((s) => s.selected)
  const focused = useStore((s) => s.focused)
  useStore((s) => s.overrides) // re-render quando uma reserva muda o status
  const carrinho = useStore((s) => s.carrinho)
  const lote = loteById(selected)
  if (!lote || !focused) return null
  const naLista = carrinho.includes(lote.id)
  const status = statusOf(lote)
  const livre = status === 'disponivel'
  return (
    <aside className="glass lot-card" aria-live="polite">
      <button type="button" className="lot-card__close" aria-label="Fechar" onClick={unfocus}>
        ×
      </button>
      <p className="eyebrow">Quadra {lote.quadra}</p>
      <h3>Lote {String(lote.numero).padStart(2, '0')}</h3>
      <span className={`status status--${status}`}>{STATUS_LABEL[status]}</span>
      <dl className="lot-card__dados">
        <dt>Área</dt>
        <dd>{lote.area_m2} m²</dd>
        <dt>Tipo</dt>
        <dd>{TIPO_LABEL[lote.tipo]}</dd>
        <dt>Frente</dt>
        <dd>{lote.frente_rua}</dd>
        <dt>Sugestão</dt>
        <dd>{MODELO_LABEL[lote.modelo_casa]}</dd>
      </dl>
      <div className="lot-card__acoes">
        {livre ? (
          <button
            type="button"
            className={`btn lot-card__cta${naLista ? ' btn--na-lista' : ''}`}
            aria-pressed={naLista}
            onClick={() => toggleCart(lote.id)}
          >
            {naLista ? '✓ Na sua reserva · remover' : '+ Adicionar à reserva'}
          </button>
        ) : (
          <p className="muted">Este lote já está {status === 'vendido' ? 'vendido' : 'reservado'}. Escolha outro no mapa.</p>
        )}
        <button type="button" className="btn btn--soft lot-card__cta" onClick={() => setVista(true)}>
          Ver vista daqui
        </button>
        {carrinho.length > 0 && (
          <button type="button" className="link lot-card__ir" onClick={() => scrollToSection('reserva')}>
            Reservar {carrinho.length} {carrinho.length === 1 ? 'lote escolhido' : 'lotes escolhidos'} →
          </button>
        )}
      </div>
    </aside>
  )
}

/** barra da vista do lote: os cards saem e fica só o horizonte */
export function VistaBar() {
  const lote = loteById(useStore((s) => s.selected))
  const vista = useStore((s) => s.vista)
  if (!lote || !vista) return null
  return (
    <div className="glass vista-bar" role="status">
      <span>
        <strong>
          Vista do Lote {String(lote.numero).padStart(2, '0')} · Quadra {lote.quadra}
        </strong>
        <small>A 15 m de altura, na direção do Rio Paranapanema</small>
      </span>
      <button type="button" className="btn" onClick={() => setVista(false)}>
        Voltar ao lote
      </button>
    </div>
  )
}

export default function Escolha() {
  return (
    <section className="panel panel--left panel--bottom escolha" id="escolha">
      <Filtros />
    </section>
  )
}
