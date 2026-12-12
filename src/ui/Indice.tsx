import { useEffect, useState } from 'react'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { scrollToSection } from '../lib/scroll'

/** as seções da narrativa, na ordem da página (e dos planos de câmera) */
export const CAPITULOS = [
  { id: 'inicio', label: 'Início' },
  { id: 'tamanhos', label: 'Os lotes' },
  { id: 'bairro', label: 'O bairro' },
  { id: 'rio', label: 'O rio' },
  { id: 'sonhos', label: 'Três sonhos' },
  { id: 'escolha', label: 'Escolha o lote' },
  { id: 'reserva', label: 'Reserva' },
]

/** índice lateral: um ponto por capítulo, o atual em destaque (some no celular) */
export default function Indice() {
  const [atual, setAtual] = useState('inicio')
  useEffect(() => {
    const triggers = CAPITULOS.map(({ id }) =>
      ScrollTrigger.create({
        trigger: `#${id}`,
        start: 'top 50%',
        end: 'bottom 50%',
        onToggle: (self) => self.isActive && setAtual(id),
      }),
    )
    return () => triggers.forEach((t) => t.kill())
  }, [])
  return (
    <nav aria-label="Seções">
      <ol className="indice">
        {CAPITULOS.map(({ id, label }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={atual === id}
              onClick={(e) => {
                e.preventDefault()
                scrollToSection(id)
              }}
            >
              <span>{label}</span>
              <i />
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}
