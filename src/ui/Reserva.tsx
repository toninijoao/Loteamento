import { useState, type FormEvent } from 'react'
import { loteById, reserve, select, statusOf, useStore } from '../state/store'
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
 * Formulário de reserva. Sem backend (briefing): ao enviar, o lote escolhido no
 * mapa passa a "reservado" no estado local. Nome e telefone não são guardados.
 */
export default function Reserva() {
  const selected = useStore((s) => s.selected)
  useStore((s) => s.overrides)
  const lote = loteById(selected)
  const livre = lote ? statusOf(lote) === 'disponivel' : false
  const [phone, setPhone] = useState('(14) ')
  const [done, setDone] = useState<{ nome: string; lote: string | null } | null>(null)
  const [erro, setErro] = useState('')

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const nome = String(new FormData(e.currentTarget).get('nome') ?? '').trim()
    if (!phoneOk(phone)) return setErro('Informe o celular com DDD, ex.: (14) 99999-9999.')
    setErro('')
    const id = lote && livre && reserve(lote.id) ? lote.id : null
    setDone({ nome: nome.split(' ')[0], lote: id })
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
          <br /> no seu <span className="hl">lote</span>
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
              {done.lote
                ? `O lote ${loteLabel(done.lote)} agora aparece como reservado no mapa.`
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
              Escolher outro lote
            </button>
          </div>
        ) : (
          <form className="form" onSubmit={onSubmit} noValidate>
            {lote && livre ? (
              <p className="form__lote">
                <span>
                  <i className="dot dot--disponivel" /> {loteLabel(lote.id)} · {lote.area_m2} m²
                </span>
                <button type="button" className="link" onClick={() => select(null)}>
                  remover
                </button>
              </p>
            ) : (
              <p className="form__lote form__lote--vazio">
                Nenhum lote escolhido.{' '}
                <button type="button" className="link" onClick={() => scrollToSection('escolha')}>
                  Escolher no mapa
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
              {lote && livre ? 'Reservar este lote' : 'Quero reservar sem custo'}
            </button>
            <p className="muted form__privacidade">Um consultor entrará em contato. Seus dados estão seguros e não serão compartilhados.</p>
          </form>
        )}
      </div>
    </section>
  )
}
