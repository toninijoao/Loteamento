#!/usr/bin/env node
/**
 * Gera versões leves do satélite para a web (rode depois de `npm run fetch:terrain`):
 *
 *   public/terrain/satellite-4k.jpg   4096 px — desktop (limite de textura comum das GPUs)
 *   public/terrain/satellite-2k.jpg   2048 px — celular / GPU modesta
 *
 * O original (5464 px) passa do MAX_TEXTURE_SIZE de muitos celulares e custa
 * ~120 MB de memória de vídeo descomprimido; fica só como fonte.
 * As variantes são registradas em meta.json (`satellite.variants`).
 *
 * Uso: npm run optimize:assets
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIR = path.join(ROOT, 'public', 'terrain')
const metaPath = path.join(DIR, 'meta.json')
const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'))
const src = path.join(DIR, meta.satellite.file)

const VARIANTS = { '4k': { size: 4096, quality: 82 }, '2k': { size: 2048, quality: 80 } }
meta.satellite.variants = {}

for (const [key, { size, quality }] of Object.entries(VARIANTS)) {
  const file = `satellite-${key}.jpg`
  await sharp(src)
    .resize(size, size, { kernel: 'lanczos3' })
    .jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:2:0' })
    .toFile(path.join(DIR, file))
  const { size: bytes } = await fs.stat(path.join(DIR, file))
  meta.satellite.variants[key] = file
  console.log(`${file}: ${size}×${size}, ${(bytes / 1024 / 1024).toFixed(2)} MB`)
}

await fs.writeFile(metaPath, JSON.stringify(meta, null, 2) + '\n')
console.log('meta.json atualizado (satellite.variants)')
