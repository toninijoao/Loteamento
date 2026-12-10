/**
 * Esqueleto narrativo da página. Cada <section> corresponde a uma chave de
 * câmera em three/CameraRig.tsx (mesma ordem). O conteúdo final de cada etapa
 * entra nas próximas fases.
 */
export default function Sections({ attribution }: { attribution: string }) {
  return (
    <main className="story">
      <header className="topbar">
        <img src="/ref/logo-beira-rio-horizontal.png" alt="Loteamento Alto Beira Rio" className="topbar__logo" />
        <a href="#reserva" className="btn btn--ghost">Reserve agora</a>
      </header>

      <section className="panel panel--hero" id="inicio">
        <div className="copy" data-reveal>
          <p className="eyebrow">Vila Tibiriçá · Piraju/SP</p>
          <h1>
            O lugar certo para
            <br />
            morar ou <span className="hl">Investir</span>
          </h1>
          <p className="lead">Um novo horizonte em Piraju/SP, às margens do Rio Paranapanema.</p>
        </div>
        <span className="scroll-hint">Role para descer</span>
      </section>

      <section className="panel panel--left panel--bottom" id="bairro">
        <div className="glass copy" data-reveal>
          <p className="eyebrow">232 lotes · terreno plano</p>
          <h2>Um bairro pensado do <span className="hl">zero</span></h2>
          <p>Dois tamanhos, infinitas possibilidades: lotes de 160 m² e 250 m², residenciais e mistos, com áreas verdes e institucionais.</p>
        </div>
      </section>

      <section className="panel panel--left" id="rio">
        <div className="glass copy" data-reveal>
          <p className="eyebrow">Localização &amp; Lazer</p>
          <h2>O rio a poucos <span className="hl">passos</span></h2>
          <p>O Rio Paranapanema a leste e a marina a poucos metros: lazer de fim de tarde na porta de casa.</p>
        </div>
      </section>

      <section className="panel panel--left panel--bottom" id="escolha">
        <div className="glass copy" data-reveal>
          <p className="eyebrow">Mapa interativo</p>
          <h2>Escolha o seu <span className="hl">lote</span></h2>
          <ul className="legend">
            <li><i className="dot dot--livre" /> Disponível</li>
            <li><i className="dot dot--reservado" /> Reservado</li>
            <li><i className="dot dot--vendido" /> Vendido</li>
            <li><i className="dot dot--misto" /> Lote misto</li>
          </ul>
          <p className="muted">Em breve: passe o mouse sobre as quadras e clique em um lote.</p>
        </div>
      </section>

      <section className="panel panel--center" id="reserva">
        <div className="glass copy" data-reveal>
          <p className="eyebrow">Vagas limitadas • Sem custo para reservar</p>
          <h2>Garanta prioridade<br /> no seu <span className="hl">lote</span></h2>
          <form className="form" onSubmit={(e) => e.preventDefault()}>
            <input name="nome" placeholder="Nome" autoComplete="name" required />
            <input name="whatsapp" placeholder="Celular / WhatsApp (14)" inputMode="tel" autoComplete="tel" required />
            <button className="btn" type="submit">Reserve agora</button>
          </form>
        </div>
      </section>

      <footer className="footer">
        <div className="footer__brand">
          <img src="/ref/logo-belluci.png" alt="Belluci Imobiliária e Arquitetura" />
          <p>Realização: Belluci Imobiliária e Arquitetura · CRECI 27.643-J<br />Matrícula 34.637 do CRI de Piraju</p>
        </div>
        <p className="footer__legal">
          Imagens meramente ilustrativas. Comercialização por corretores devidamente habilitados.
          <br />
          <span className="muted">Mapa: {attribution}</span>
        </p>
      </footer>
    </main>
  )
}
