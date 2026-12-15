import { useState, type FormEvent } from 'react'
import { addToCart, loteById, removeFromCart, reserveCart, select, statusOf, useStore } from '../state/store'
import { scrollToSection } from '../lib/scroll'

/** celular com DDD: 10 ou 11 dígitos */
const phoneOk = (v: string) => /^\d{10,11}$/.test(v.replace(/\D/g, ''))

function formatPhone(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11)
  if (d.length <= 2) return d.length ? `(${d}` : ''
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`
}

/**
 * Formulário de reserva. Sem backend (briefing): ao enviar, todos os lotes da
 * lista passam a "reservado" no estado local, de uma vez. Nome e telefone não
 * são guardados.
 */
export default function Reserva() {
  const selected = useStore((s) => s.selected)
  const carrinho = useStore((s) => s.carrinho)
  useStore((s) => s.overrides)
  const lotes = carrinho.map(loteById).filter((l) => l != null)
  const areaTotal = lotes.reduce((t, l) => t + l.area_m2, 0)
  // lote aberto no mapa que ainda não está na lista: atalho para incluí-lo
  const sugestao = loteById(selected)
  const sugerir = sugestao && statusOf(sugestao) === 'disponivel' && !carrinho.includes(sugestao.id) ? sugestao : null
  const [phone, setPhone] = useState('(14) ')
  const [done, setDone] = useState<{ nome: string; lotes: string[] } | null>(null)
  const [erro, setErro] = useState('')

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const nome = String(new FormData(e.currentTarget).get('nome') ?? '').trim()
    if (!phoneOk(phone)) return setErro('Informe o celular com DDD, ex.: (14) 99999-9999.')
    setErro('')
    setDone({ nome: nome.split(' ')[0], lotes: reserveCart() })
  }

  const loteLabel = (id: string) => {
    const l = loteById(id)!
    return `Quadra ${l.quadra} · Lote ${String(l.numero).padStart(2, '0')}`
  }

  return (
    <section className="panel panel--left" id="reserva">
      <div className="glass copy" data-reveal>
        <p className="eyebrow">Reserve agora</p>
        <h2>
          Garanta prioridade
          <br /> {lotes.length > 1 ? 'nos seus' : 'no seu'} <span className="hl">{lotes.length > 1 ? 'lotes' : 'lote'}</span>
        </h2>
        <p>Preencha seus dados e receba condições exclusivas antes do lançamento oficial. Reserva 100% gratuita e sem compromisso.</p>
        <ul className="beneficios">
          <li>Atendimento personalizado</li>
          <li>Condições em primeira mão</li>
          <li>Vagas limitadas</li>
        </ul>

        {done ? (
          <div className="form-ok" role="status">
            <p>
              <strong>Pronto{done.nome ? `, ${done.nome}` : ''}!</strong>{' '}
              {done.lotes.length === 1
                ? `O lote ${loteLabel(done.lotes[0])} agora aparece como reservado no mapa.`
                : done.lotes.length > 1
                  ? `Seus ${done.lotes.length} lotes agora aparecem como reservados no mapa: ${done.lotes.map(loteLabel).join('; ')}.`
                  : 'Seu interesse foi registrado.'}
            </p>
            <button
              type="button"
              className="btn btn--soft"
              onClick={() => {
                setDone(null)
                setPhone('(14) ')
                select(null)
                scrollToSection('escolha')
              }}
            >
              Escolher mais lotes
            </button>
          </div>
        ) : (
          <form className="form" onSubmit={onSubmit} noValidate>
            {lotes.length > 0 ? (
              <div className="form__lotes">
                <p className="form__lotes-titulo">
                  <strong>
                    {lotes.length} {lotes.length === 1 ? 'lote escolhido' : 'lotes escolhidos'}
                  </strong>
                  <span>{areaTotal} m² no total</span>
                </p>
                <ul data-lenis-prevent>
                  {lotes.map((l) => (
                    <li key={l.id} className="form__lote">
                      <span>
                        <i className="dot dot--disponivel" /> {loteLabel(l.id)} · {l.area_m2} m²
                      </span>
                      <button type="button" className="link" onClick={() => removeFromCart(l.id)} aria-label={`Remover ${loteLabel(l.id)}`}>
                        remover
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" className="link" onClick={() => scrollToSection('escolha')}>
                  + Adicionar mais lotes no mapa
                </button>
              </div>
            ) : (
              <p className="form__lote form__lote--vazio">
                Nenhum lote escolhido.{' '}
                <button type="button" className="link" onClick={() => scrollToSection('escolha')}>
                  Escolher no mapa
                </button>
              </p>
            )}
            {sugerir && (
              <p className="form__sugestao">
                Você está vendo o {loteLabel(sugerir.id)}.{' '}
                <button type="button" className="link" onClick={() => addToCart(sugerir.id)}>
                  Incluir na reserva
                </button>
              </p>
            )}
            <label className="campo">
              <span>Nome completo</span>
              <input name="nome" placeholder="Seu nome" autoComplete="name" required />
            </label>
            <label className="campo">
              <span>Celular / WhatsApp</span>
              <input
                name="whatsapp"
                placeholder="(14) 99999-9999"
                inputMode="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => setPhone(formatPhone(e.target.value))}
                aria-invalid={!!erro}
              />
              <small>DDD 14 já preenchido. Digite os 9 dígitos do seu celular.</small>
            </label>
            {erro && <p className="form__erro">{erro}</p>}
            <button className="btn btn--sun btn--lg" type="submit">
              {lotes.length === 1 ? 'Reservar este lote' : lotes.length > 1 ? `Reservar ${lotes.length} lotes` : 'Quero reservar sem custo'}
            </button>
            <p className="muted form__privacidade">Um consultor entrará em contato. Seus dados estão seguros e não serão compartilhados.</p>
          </form>
        )}
      </div>
    </section>
  )
}
