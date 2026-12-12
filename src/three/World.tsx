import { Suspense, useCallback, useEffect, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { loadWorld, type TerrainMeta, type WorldData } from './world/loadWorld'
import { prepareSite, type SiteData } from './world/site'
import { computeLotFrames, type LotFrame } from './world/lotFrame'
import Casa from './Casa'
import Lugares from './Lugares'
import Terrain from './Terrain'
import River from './River'
import Loteamento from './Loteamento'
import HorizonHaze from './HorizonHaze'
import { SITE, SITE_FRAME } from './env'

/** Carrega os dados assados e monta terreno, rio e loteamento. */
export default function World({ onMeta }: { onMeta?: (m: TerrainMeta) => void }) {
  const gl = useThree((s) => s.gl)
  const [data, setData] = useState<{ world: WorldData; site: SiteData; frames: Map<string, LotFrame> } | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    loadWorld(gl.capabilities.getMaxAnisotropy())
      .then((world) => {
        if (!alive) return
        // aplaina o relevo sob o loteamento antes de o Terrain montar a malha
        const site = prepareSite(world)
        SITE.set(site.center[0], site.groundY(site.center[0], site.center[1]), site.center[1])
        SITE_FRAME.outline = site.outline
        SITE_FRAME.points = [...site.outline, ...site.lotes.flatMap((l) => l.poly), ...site.areas.flatMap((a) => a.poly)]
        const frames = computeLotFrames(site)
        SITE_FRAME.lots = frames
        SITE_FRAME.groundY = site.groundY
        SITE_FRAME.version++
        if (import.meta.env.DEV) (window as unknown as { __site: unknown }).__site = { SITE_FRAME, site }
        setData({ world, site, frames })
        onMeta?.(world.meta)
      })
      .catch((err) => {
        console.warn('[World] usando placeholder:', err)
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [gl, onMeta])

  // cena estática: a sombra é calculada uma vez quando a geometria muda,
  // e não a cada frame nem a cada passada de reflexo da água
  const refreshShadows = useCallback(() => {
    gl.shadowMap.needsUpdate = true
  }, [gl])
  useEffect(() => {
    gl.shadowMap.autoUpdate = false
    refreshShadows()
  }, [gl, data, refreshShadows])

  // a tela de abertura (index.html) sai quando o terreno já foi desenhado: dois
  // quadros depois de montar, para a primeira imagem já ser a cena pronta
  useEffect(() => {
    if (!data && !failed) return
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => document.getElementById('splash')?.classList.add('off'))
    })
    return () => cancelAnimationFrame(raf)
  }, [data, failed])

  if (!data) return null
  const { world, site, frames } = data
  return (
    <>
      <Terrain world={world} focus={site.outline} />
      <Loteamento site={site} />
      <Casa site={site} frames={frames} />
      <Lugares />
      <Suspense fallback={null}>
        <River world={world} />
      </Suspense>
      <HorizonHaze baseY={world.edgeHeight} />
    </>
  )
}
