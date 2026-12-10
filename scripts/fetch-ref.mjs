#!/usr/bin/env node
/** Baixa as imagens de referência do site oficial para public/ref/. */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'ref')

const ASSETS = {
  'mapa-infraestrutura.png':
    'https://altobeirario.com.br/__l5e/assets-v1/792ad38e-4330-4045-9f1f-76e40a9f2808/mapa-infraestrutura.png',
  'aerea.jpg': 'https://altobeirario.com.br/__l5e/assets-v1/2668b95d-fe2c-4efc-96cc-2ee58c1a1776/aerea.jpg',
  'logo-beira-rio-horizontal.png': 'https://altobeirario.com.br/logo-beira-rio-horizontal.png',
  'logo-belluci.png': 'https://altobeirario.com.br/logo-belluci.png',
}

await fs.mkdir(OUT, { recursive: true })
let failed = 0
for (const [file, url] of Object.entries(ASSETS)) {
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const type = res.headers.get('content-type') ?? ''
    if (!type.startsWith('image/')) throw new Error(`content-type inesperado: ${type}`)
    const buf = Buffer.from(await res.arrayBuffer())
    await fs.writeFile(path.join(OUT, file), buf)
    console.log(`✔ ${file} (${(buf.length / 1024).toFixed(0)} KB)`)
  } catch (err) {
    failed++
    console.error(`✖ ${file}: ${err.message}`)
  }
}
process.exit(failed ? 1 : 0)
