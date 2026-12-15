import { useEffect, useState } from 'react'
import Escolha, { LoteCard, VistaBar } from './Escolha'
import Reserva from './Reserva'
import Indice from './Indice'
import { getState, setFilters, setHighlightArea, subscribe, unfocus, useStore } from '../state/store'
import { scrollToSection } from '../lib/scroll'

/** link interno pelo scroll suave (o href continua funcionando sem JS) */
const go = (id: string) => (e: { preventDefault: () => void }) => {
  e.preventDefault()
  scrollToSection(id)
}

const TAMANHOS = [
  {
    area: 160 as const,
    titulo: 'Lotes de 160 m²',
    texto: 'Ideal para tirar o sonho da casa própria do papel com custo acessível e localização estratégica.',
  },
  {
    area: 250 as const,
    titulo: 'Lotes de 250 m²',
    texto: 'Área ampla para projetos mais generosos, quintal, área de lazer — próximos aos melhores pontos do loteamento.',
  },
]

/**
 * Os dois tamanhos + os três diferenciais, como no site oficial. Passar o mouse
 * num card acende no mapa os lotes daquele tamanho; o botão leva à escolha já filtrada.
 */
function Tamanhos() {
  return (
    <section className="panel panel--bottom" id="tamanhos">
      <div className="copy tamanhos" data-reveal>
        <div className="tamanhos__titulo">
          <p className="eyebrow">Escolha o seu lote</p>
          <h2>
            Dois tamanhos, <span className="hl">infinitas</span> possibilidades
          </h2>
          <p>
            São <strong>232 lotes</strong> disponíveis, divididos em duas opções pensadas para diferentes projetos de vida.
          </p>
        </div>
        {TAMANHOS.map((t) => (
          <article
            key={t.area}
            className="glass tamanho"
            onMouseEnter={() => setHighlightArea(t.area)}
            onMouseLeave={() => setHighlightArea(null)}
          >
            <span className="tamanho__m2">
              {t.area}
              <small>m²</small>
            </span>
            <h3>{t.titulo}</h3>
            <p>{t.texto}</p>
            <button
              type="button"
              className="link"
              onClick={() => {
                setHighlightArea(null)
                setFilters({ area: t.area })
                scrollToSection('escolha')
              }}
            >
              Ver os lotes de {t.area} m² no mapa →
            </button>
          </article>
        ))}
        <ul className="diferenciais">
          <li>
            <strong>232 lotes disponíveis</strong>
            <span>Um bairro novo, planejado do zero, em uma das regiões que mais crescem em Piraju.</span>
          </li>
          <li>
            <strong>Topografia favorável</strong>
            <span>Terreno plano, com vista privilegiada e fácil acesso ao centro da cidade.</span>
          </li>
          <li>
            <strong>100% aprovado e registrado</strong>
            <span>Matrícula 34.637 do CRI de Piraju. Total segurança jurídica na sua compra.</span>
          </li>
        </ul>
      </div>
    </section>
  )
}

/** passou de `fraction` da altura da tela (ex.: a logo do topo só aparece depois do hero) */
function useScrolledPast(fraction: number) {
  const [past, setPast] = useState(false)
  useEffect(() => {
    const on = () => setPast(window.scrollY > window.innerHeight * fraction)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [fraction])
  return past
}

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
  const nCarrinho = useStore((s) => s.carrinho.length)
  const noHero = useScrolledPast(0.6)
  // o convite "role para conhecer" some depois de uma ou duas roladas
  const rolou = useScrolledPast(0.12)
  return (
    <main className={`story${foco ? ' story--foco' : ''}${vista ? ' story--vista' : ''}`}>
      <header className={`topbar${noHero ? '' : ' topbar--hero'}`}>
        <img src="/ref/logo-beira-rio-horizontal.png" alt="Loteamento Alto Beira Rio" className="topbar__logo" />
        <a href="#reserva" className="btn btn--ghost" onClick={go('reserva')}>
          {nCarrinho > 0 ? `Reservar (${nCarrinho} ${nCarrinho === 1 ? 'lote' : 'lotes'})` : 'Reserve agora'}
        </a>
      </header>

      <Indice />

      {/* hero no formato do site oficial: marca, promessa, selos e um botão claro; o mapa 3D é o fundo vivo */}
      <section className="panel panel--hero" id="inicio">
        <div className="copy hero" data-reveal>
          <img src="/ref/logo-beira-rio-horizontal.png" alt="Loteamento Alto Beira Rio" className="hero__logo" />
          <h1>
            O lugar certo para
            <br />
            <span className="hl">morar</span> ou <span className="hl">Investir</span>
          </h1>
          <p className="lead">
            Um novo horizonte em Piraju/SP.
            <br />
            Localização privilegiada com infraestrutura completa ao lado do conjunto Dr. José Ribeiro.
          </p>
          <ul className="selos">
            <li>232 lotes</li>
            <li>Lotes de 160 m² e 250 m²</li>
            <li>Aprovado e Registrado</li>
          </ul>
          <div className="hero__ctas">
            <a href="#escolha" className="btn btn--sun btn--lg" onClick={go('escolha')}>
              Escolher meu lote
            </a>
            <a href="#reserva" className="btn btn--ghost btn--lg" onClick={go('reserva')}>
              Reservar sem custo
            </a>
          </div>
        </div>
        <span className={`scroll-hint${rolou ? ' scroll-hint--off' : ''}`}>Role para conhecer</span>
      </section>

      <Tamanhos />

      <section className="panel panel--left panel--bottom" id="bairro">
        <div className="glass copy" data-reveal>
          <p className="eyebrow">Infraestrutura completa</p>
          <h2>Um bairro pensado do <span className="hl">zero</span></h2>
          <p>Lotes residenciais e mistos, áreas verdes e áreas institucionais — tudo integrado, com ruas planejadas e infraestrutura pronta.</p>
          <ul className="legend legend--tipos">
            <li><i className="dot dot--residencial" /> Residencial</li>
            <li><i className="dot dot--misto-tipo" /> Misto (res./com.)</li>
            <li><i className="dot dot--verde" /> Área verde</li>
            <li><i className="dot dot--institucional" /> Institucional</li>
          </ul>
        </div>
      </section>

      <section className="panel panel--left" id="rio">
        <div className="glass copy copy--wide" data-reveal>
          <p className="eyebrow">Lazer à beira-rio</p>
          <h2>O Rio Paranapanema a poucos <span className="hl">passos</span></h2>
          <p>O loteamento fica no alto, com o rio logo a leste: fim de tarde na beira d’água e o pôr do sol sobre o Paranapanema como parte da rotina.</p>
          <div className="itens">
            <div>
              <h4>Marina a poucos metros</h4>
              <p>Um convite para navegar com a família.</p>
            </div>
            <div>
              <h4>Verde de frente para o rio</h4>
              <p>Área verde para caminhar com vista.</p>
            </div>
          </div>
          <p className="aviso" role="note">
            <i aria-hidden="true">i</i>
            <span>A marina é um ponto turístico e de lazer da região e não faz parte do loteamento.</span>
          </p>
        </div>
      </section>

      <section className="panel panel--bottom" id="sonhos">
        <div className="copy sonhos" data-reveal>
          <div className="sonhos__titulo">
            <p className="eyebrow">Para quem é</p>
            <h2>
              Feito para três
              <br /> tipos de <span className="hl">sonho</span>
            </h2>
          </div>
          <article className="glass sonho">
            <span className="sonho__n">Para morar</span>
            <h3>Saia do aluguel</h3>
            <p>Realize o sonho da casa própria em uma região que só valoriza, com infraestrutura completa e qualidade de vida.</p>
          </article>
          <article className="glass sonho">
            <span className="sonho__n">Para investir</span>
            <h3>Valorização real</h3>
            <p>Piraju está em expansão. Lotes urbanos em regiões emergentes seguem entre os investimentos mais seguros do país.</p>
          </article>
          <article className="glass sonho">
            <span className="sonho__n">Para viver bem</span>
            <h3>Perto de tudo</h3>
            <p>Divisa com os bairros Dr. José Ribeiro e Sérgio Garcia, com escola, creche e comércios ao redor.</p>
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
