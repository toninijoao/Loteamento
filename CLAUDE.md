# Alto Beira Rio — Briefing do site 3D

> Contexto para o Claude Code. Coloque este arquivo na raiz do projeto (ou renomeie para `CLAUDE.md`).

## 1. Conceito

Site imersivo de **escolha de lote**, inspirado no vídeo "The Future of Booking Football Tickets" (@webforge6):
câmera cinematográfica que desce de uma vista aérea real até o lote, e ao clicar no terreno **uma casa 3D "brota"** nele.

Analogia com o site do vídeo:

| Estádio (vídeo) | Loteamento (nosso) |
|---|---|
| Vista aérea do estádio | Vista aérea real de Piraju + Rio Paranapanema |
| Setor | Quadra (A–L) |
| Assento | Lote |
| Assento livre/ocupado | Lote disponível / reservado / vendido |
| Visão da cadeira | Casa 3D no lote + vista do lote para o rio |
| Comprar ingresso | "Reservar lote" (form de interesse, sem backend) |

**Sem banco de dados.** Status dos lotes vem de um JSON estático no frontend.

## 2. Dados do empreendimento (fonte: altobeirario.com.br)

- **Nome:** Loteamento Alto Beira Rio
- **Local:** Vila Tibiriçá, Piraju/SP
- **Coordenada aproximada:** `-23.168524, -49.385022`
- **Vizinhança:** em frente ao Jardim Planalto, ao lado do Conj. Dr. José Ribeiro, divisa com o Bairro Sérgio Garcia
- **Rio:** Rio Paranapanema, a leste do loteamento; marina a poucos metros (ponto turístico, **não faz parte** do empreendimento)
- **Lotes:** 232 no total, de **160 m²** e **250 m²**, terreno plano
- **Tipos:** residenciais, mistos (residencial/comercial), áreas institucionais e áreas verdes
- **Registro:** Matrícula 34.637 do CRI de Piraju, aprovado e registrado
- **Realização:** Belluci Imobiliária e Arquitetura, CRECI 27.643-J
- **Preço:** não divulgado. Reserva gratuita e sem compromisso
- **Contato:** só formulário (Nome + Celular/WhatsApp, DDD 14)
- **Avisos obrigatórios no rodapé:** "Imagens meramente ilustrativas" e "Comercialização por corretores devidamente habilitados"

### Textos/slogans oficiais (reaproveitar)
- "O lugar certo para morar ou investir"
- "Um novo horizonte em Piraju/SP"
- "Escolha o seu lote"
- "Dois tamanhos, infinitas possibilidades"
- "Feito para três tipos de sonho": **Morar** (saia do aluguel) · **Investir** (valorização real) · **Viver bem** (perto de tudo)
- "Um bairro pensado do zero"
- "Vagas limitadas • Sem custo para reservar"
- CTAs: "Reserve agora", "Garanta prioridade no seu lote"

### Assets do site original (baixar para `/public/ref/`)
- Mapa de infraestrutura (1920×1357): `https://altobeirario.com.br/__l5e/assets-v1/792ad38e-4330-4045-9f1f-76e40a9f2808/mapa-infraestrutura.png`
- Foto aérea (1824×989): `https://altobeirario.com.br/__l5e/assets-v1/2668b95d-fe2c-4efc-96cc-2ee58c1a1776/aerea.jpg`
- Logo Alto Beira Rio: `https://altobeirario.com.br/logo-beira-rio-horizontal.png`
- Logo Belluci: `https://altobeirario.com.br/logo-belluci.png`

## 3. Planta do loteamento (lida do mapa de infraestrutura)

Orientação: **rio a leste (direita)**, Rodovia Geraldo Martins de Souza a oeste.

**Ruas internas:** Rua 01 a Rua 14. Ruas do entorno: Rua dos Professores, Rua dos Advogados, Rua Claudemir Aurélio Leme Cardoso (divisa leste, voltada ao rio).

**Quadras (aprox., do oeste para o leste):**

| Quadra | Posição | Observação |
|---|---|---|
| A | Sul da Rua 03, junto ao Dr. José Ribeiro | ~13 lotes, pontas mistas |
| B | Entre Rua 01, 03 e 04 | ~28 lotes, lado leste misto |
| C | Norte, entre Rua 02 e o limite | ~19 lotes, metade leste mista |
| D | Norte, a leste da Rua 05 | lotes mistos |
| E | Entre Rua 02 e Rua 07 | ~32 lotes |
| F | Entre Rua 02 e Rua 07, a leste da Rua 08 | ~32 lotes |
| G | Faixa ao sul da Rua 07 e ao longo da Rua 09 | ~25 lotes, alguns de ~250 m² (confirmar) |
| J | Entre Rua 10 e Rua 11 | ~32 lotes de ~250 m² |
| I | Entre Rua 11 e Rua 12 | ~34 lotes de ~250 m² |
| H | Sul da Rua 12 | ~15 lotes |

**Áreas especiais:** Área Verde 01 (junto à Paróquia N. Sra. do Perpétuo Socorro), Área Verde 02 (norte), Área Verde 03 (K, nordeste, de frente para o rio), Área Verde 04 (sudeste), Área Institucional 01 (centro) e A.I. 02 (sudeste).

> ⚠️ A numeração e a contagem exatas precisam ser digitalizadas do PNG em alta resolução, polígono por polígono, até fechar **232 lotes**.

## 4. Experiência / fluxo de câmera

1. **Hero:** órbita lenta em vista aérea real (cidade, loteamento, Rio Paranapanema ao fundo). Título "Um novo horizonte em Piraju/SP".
2. **Scroll 1:** a câmera desce sobre o loteamento; os polígonos das quadras acendem com a cor por tipo.
3. **Scroll 2:** destaque do rio e da marina ("Localização & Lazer").
4. **Modo escolha:** mapa interativo, com hover que mostra a quadra e o lote. Cores:
   - 🟢 disponível · 🟡 reservado · ⚫ vendido · 🟠 contorno para lote misto
5. **Clique no lote:** voo de câmera (GSAP, ~1,8 s, easing suave) até o terreno → a casa 3D sobe do chão com animação de construção → card com quadra/lote, área, tipo, status e o CTA "Reservar este lote".
6. **Vista do lote:** botão "Ver vista daqui", com a câmera em altura de olho voltada para o rio (equivale à "visão da cadeira" do vídeo).
7. **Reserva:** form (nome + WhatsApp) **só no frontend**, que marca o lote como "reservado" no estado local.

## 5. Stack técnica proposta

- **Vite + React + TypeScript**
- **Three.js** via `@react-three/fiber` + `@react-three/drei`
- **Ambiente real** (decidido: Piraju **não tem** 3D fotorrealista no Google, só foto plana, e a imagem é de 05/2024, sem o loteamento):
  - **Cena estática "assada"**: baixar uma única vez um mosaico de satélite (~3×3 km, zoom 17–18) via **Mapbox Static/Raster Tiles** e o relevo via **Mapbox Terrain-RGB**. Montar uma malha Three.js com a textura, sem streaming de tiles em runtime. Atribuição Mapbox/© OpenStreetMap obrigatória no rodapé.
  - **Rio Paranapanema:** máscara do rio + shader de água animado (`Water` do three/examples ou equivalente), com reflexo do céu. É o que tira a cara de "foto plana".
  - **Área do loteamento:** recortada da textura e substituída por malha própria (ruas, calçadas, lotes, áreas verdes, árvores instanciadas), gerada do GeoJSON.
  - **Entorno:** casas existentes como extrusões simples a partir do OSM (opcional), mais vegetação instanciada nas matas ciliares. A névoa atmosférica esconde a borda da cena.
  - **Céu/luz:** `Sky` + HDRI de fim de tarde, com sombras suaves.
- **Lotes:** GeoJSON com os polígonos georreferenciados (digitalizados sobre o satélite usando o PNG como guia), extrudados em 2–5 cm e com cor por status.
- **Casas 3D:** 2 ou 3 modelos `.glb` (térrea de 160 m², sobrado de 250 m², comercial para os mistos), com Draco + KTX2 e instanciados no clique.
- **Animações:** GSAP (+ ScrollTrigger) e Lenis para o scroll suave.
- **Pós-processamento:** `@react-three/postprocessing` (bloom leve, SMAA e névoa atmosférica).
- **Deploy:** Vercel.

### Modelo de dados (`src/data/lotes.json`)
```json
{
  "id": "J-12",
  "quadra": "J",
  "numero": 12,
  "area_m2": 250,
  "tipo": "residencial",        // residencial | misto
  "status": "disponivel",       // disponivel | reservado | vendido
  "frente_rua": "Rua 10",
  "poligono": [[-49.3851, -23.1684], ...],  // lng, lat
  "modelo_casa": "sobrado"
}
```
O status inicial é aleatório e controlado, com cerca de 70% disponível, 20% reservado e 10% vendido.

## 6. Conectores e ferramentas (Claude Code)

| Item | Para quê |
|---|---|
| **Playwright MCP** (`claude mcp add playwright npx @playwright/mcp@latest`) | O Claude abrir o site, tirar print e ajustar visual e animação |
| **Open Art** (conector) | Gerar renders/texturas de fachada e imagens de apoio (hero, cards) |
| **Vercel** (conector) | Deploy e preview |
| Plugin **frontend-design** | Direção visual não genérica |
| Token **Mapbox** (plano gratuito) | Baixar satélite + relevo uma vez para montar a cena |
| Modelos de casa `.glb` | Sketchfab (licença CC), Meshy/Tripo (IA) ou modelagem procedural em Three.js |

## 7. Direção visual

- Paleta derivada do mapa oficial: verde-água (#1F9E8A aprox.) para lotes, laranja (#F0A04B) para mistos, amarelo (#F5D76E) para institucional, céu e água azulados.
- UI em vidro fosco (glassmorphism discreto) sobre o 3D, como no vídeo: badges flutuantes ancoradas em coordenadas 3D.
- Tipografia editorial (serifada no título + sans geométrica na UI).
- Mobile: câmera simplificada, sem pós-processamento pesado, e lista de lotes como alternativa.

## 8. Fases

1. **Setup:** Vite/R3F, Lenis/GSAP, página-esqueleto com seções.
2. **Ambiente real:** tiles 3D ou terreno na coordenada, câmera em órbita e o rio visível.
3. **Digitalização:** GeoJSON das quadras e dos lotes sobre o satélite (232 lotes).
4. **Interação:** hover, seleção, status, card e filtro (tamanho/tipo/status).
5. **Casas 3D:** modelos, animação de "construção" e vista do lote.
6. **Narrativa de scroll:** hero → descida → rio → escolha → reserva.
7. **Polimento:** pós-processamento, performance (LOD, Draco), mobile, deploy na Vercel.

## 9. Pendências / a confirmar

- Se a Belluci tem foto de drone ortogonal recente (seria a textura ideal do loteamento).
- Numeração exata de cada lote, quais são de 160 m² e quais de 250 m², e a quadra "G" (rótulo aparece em dois lugares no mapa).
- Polígono real do loteamento sobre o satélite (o mapa oficial é esquemático, não está em escala).
- Modelos de casa: estilo desejado (moderno térreo? sobrado?).
- Uso dos logos e fotos: confirmar autorização da Belluci.
