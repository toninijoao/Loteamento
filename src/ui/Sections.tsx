import { useEffect } from 'react'
import Escolha, { LoteCard, VistaBar } from './Escolha'
import Reserva from './Reserva'
import Indice from './Indice'
import { getState, subscribe, unfocus, useStore } from '../state/store'

/**
 * O lote em foco vale para a seção onde foi clicado: rolar mais de ~1/3 de tela
 * solta o foco e a câmera volta ao roteiro (a seleção e a casa continuam).
 */
function useReleaseFocusOnScroll() {
  useEffect(() => {
    let y0 = 0
    let was = false
    const onState = () => {
      const f = getState().focused
      if (f && !was) y0 = window.scrollY
      was = f
    }
    const onScroll = () => {
      if (getState().focused && Math.abs(window.scrollY - y0) > window.innerHeight * 0.35) unfocus()
    }
    const unsub = subscribe(onState)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      unsub()
      window.removeEventListener('scroll', onScroll)
    }
  }, [])
}

/**
 * Narrativa da página: hero → descida (as quadras acendem) → rio → três tipos de
 * sonho → escolha do lote → reserva. Cada <section> corresponde a um plano de
 * câmera em three/CameraRig.tsx (mesma ordem, pelo id).
 */
export default function Sections({ attribution }: { attribution: string }) {
  useReleaseFocusOnScroll()
  const foco = useStore((s) => s.focused && s.selected != null)
  const vista = useStore((s) => s.vista)
  return (
    <main className={`story${foco ? ' story--foco' : ''}${vista ? ' story--vista' : ''}`}>
      <header className="topbar">
        <img src="/ref/logo-beira-rio-horizontal.png" alt="Loteamento Alto Beira Rio" className="topbar__logo" />
        <a href="#reserva" className="btn btn--ghost">Reserve agora</a>
      </header>

      <Indice />

      <section className="panel panel--hero" id="inicio">
        <div className="copy" data-reveal>
          <p className="eyebrow">Vila Tibiriçá · Piraju/SP</p>
          <h1>
            O lugar certo para
            <br />
            morar ou <span className="hl">Investir</span>
          </h1>
          <p className="lead">Um novo horizonte em Piraju/SP, às margens do Rio Paranapanema.</p>
          <p className="hint-3d">
            <i aria-hidden /> Clique em qualquer lote do mapa e veja a casa surgir em 3D
          </p>
        </div>
        <span className="scroll-hint">Role para descer</span>
      </section>

      <section className="panel panel--left panel--bottom" id="bairro">
        <div className="glass copy" data-reveal>
          <p className="eyebrow">232 lotes · terreno plano</p>
          <h2>Um bairro pensado do <span className="hl">zero</span></h2>
          <p>Dois tamanhos, infinitas possibilidades: lotes de 160 m² e 250 m², residenciais e mistos, com áreas verdes e institucionais.</p>
          <ul className="legend legend--tipos">
            <li><i className="dot dot--residencial" /> Residencial</li>
            <li><i className="dot dot--misto-tipo" /> Misto (res./com.)</li>
            <li><i className="dot dot--verde" /> Área verde</li>
            <li><i className="dot dot--institucional" /> Institucional</li>
          </ul>
        </div>
      </section>

      <section className="panel panel--left" id="rio">
        <div className="glass copy" data-reveal>
          <p className="eyebrow">Localização &amp; Lazer</p>
          <h2>O rio a poucos <span className="hl">passos</span></h2>
          <p>O Rio Paranapanema a leste e a marina a poucos metros: lazer de fim de tarde na porta de casa.</p>
        </div>
      </section>

      <section className="panel panel--bottom" id="sonhos">
        <div className="copy sonhos" data-reveal>
          <div className="sonhos__titulo">
            <p className="eyebrow">Morar · Investir · Viver bem</p>
            <h2>
              Feito para três
              <br /> tipos de <span className="hl">sonho</span>
            </h2>
          </div>
          <article className="glass sonho">
            <span className="sonho__n">01</span>
            <h3>Morar</h3>
            <p>Saia do aluguel com um lote para construir do seu jeito.</p>
          </article>
          <article className="glass sonho">
            <span className="sonho__n">02</span>
            <h3>Investir</h3>
            <p>Valorização real, num bairro novo aprovado e registrado.</p>
          </article>
          <article className="glass sonho">
            <span className="sonho__n">03</span>
            <h3>Viver bem</h3>
            <p>Perto de tudo, com áreas verdes e o rio ao lado.</p>
          </article>
        </div>
      </section>

      <Escolha />

      <Reserva />

      {/* card do lote e barra da vista: sobre a cena, em qualquer seção */}
      <LoteCard />
      <VistaBar />

      <footer className="footer">
        <div className="footer__brand">
          <img src="/ref/logo-belluci.png" alt="Belluci Imobiliária e Arquitetura" />
          <p>Realização: Belluci Imobiliária e Arquitetura · CRECI 27.643-J<br />Matrícula 34.637 do CRI de Piraju</p>
        </div>
        <p className="footer__legal">
          Imagens meramente ilustrativas. Comercialização por corretores devidamente habilitados.
          <br />
          <span className="muted">Mapa: {attribution}</span>
          <br />
          <span className="muted">
            Modelos 3D (CC BY 4.0, Sketchfab): “Modern Home”, de Ciolan-T. Sebastian; “Minimalist House Scene Architecture
            Design”, de andikapratamaw.
          </span>
        </p>
      </footer>
    </main>
  )
}
