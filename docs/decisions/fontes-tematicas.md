# Fontes temáticas (Fase 9)

Pedido do operador: fontes com a "cara" de cada tema (referências: giz, rascunho, infantil,
grunge/pincel, grafite). As fontes das imagens de referência são de bancos (pagas) — não usadas.

## Escolha (todas livres para uso comercial, OFL/Apache, e com acentos PT/ES completos)
Verificado com fontTools que cada uma cobre maiúsc./minúsc. acentuadas, `ñ Ñ ¡ ¿`, números e pontuação.

| chave (fontFamily) | fonte          | licença | vibe              |
|--------------------|----------------|---------|-------------------|
| `tinta`            | Permanent Marker | Apache | marcador/tinta    |
| `grafite`          | Bangers        | OFL     | grafite/impacto   |
| `giz`              | Rock Salt      | Apache  | giz               |
| `rascunho`         | Patrick Hand   | OFL     | rascunho/caderno  |
| `divertida`        | Chewy          | Apache  | infantil          |

## Como está ligado
- Arquivos: `themes/fonts/*.ttf` (+ `LICENSES.txt` com créditos — OFL/Apache exigem). Incluídos no
  instalador (`files: themes/**/*`).
- Servidos por uma rota nova `/fonts/<arquivo>` (`serveFont` em app.ts; `fontsDirs` em bootstrap:
  fábrica `themes/fonts` + operador `config/fonts`). CSP já permite (`font-src 'self'`).
- `@font-face` no `renderer/style.css` e `dashboard/style.css` (famílias `Lumina Marker/Graffiti/
  Chalk/Sketch/Fun`), com `font-weight: 100 900` para não dar "negrito falso".
- `FONT_STACKS`/`FONT_NAMES` em `engines/themes/fonts.ts` ganharam as 5 chaves; o schema aceita
  automaticamente (oneOf FONT_KEYS).
- Tema **Tinta neon** passou a usar `fontFamily: "tinta"` (marcador). As outras 4 ficam disponíveis
  para aplicar em qualquer tema (campo `typography.fontFamily`) e nos próximos 9 temas.

## Legibilidade
São fontes de exibição. Aplicadas no verso inteiro aqui; se alguma cansar a leitura no culto, trocar
o tema para uma mais limpa ou (futuro) usar a fonte temática só na palavra de destaque/título.

## Textura da letra (grão + borda gasta)
Pedido: tirar o "branco puro" das fontes e dar o aspecto texturizado das imagens de referência,
com opções pra ajustar por tema.

**Modelo de dados.** Novo campo opcional `typography.texture` (em `src/shared/protocol.ts`,
interface `TextTexture`):
- `grain` (0..1) — intensidade do grão que preenche a letra (0 = cor lisa).
- `rough` (0..1) — quanto a borda fica gasta (ar de giz/grunge).
- `blend` — como o grão se mistura com a cor: `overlay` | `multiply` | `soft-light`.
Default `{ grain: 0, rough: 0, blend: 'overlay' }` → **temas antigos não mudam** (textura ausente = limpa).
Editado no JSON do tema, junto de fonte e cores (o editor é por JSON), não com sliders novos.

**Como é desenhado (nada por quadro).** Decisão igual à do fundo: puro CSS/SVG, sem custo por frame.
- GRÃO: um ruído em tons de cinza (gerado uma vez por canvas 2D, em cache) preenche as letras via
  `background-clip: text`, misturado à cor por `background-blend-mode`. Tira o branco chapado.
- BORDA GASTA: um filtro SVG (`feTurbulence` + `feDisplacementMap`, id `lumina-text-rough`, criado
  uma vez por página) irregulariza as bordas. A escala do deslocamento vem do `rough`.
Ligado por `applyTextTexture()` em `src/engines/typography/text-texture.ts`, chamado no telão
(`renderer/main.ts`) e na prévia do editor (`dashboard/main.ts`). Só um elemento texturizado por
página, então o filtro é único e compartilhado (sem conflito de escala).

**Validação x runtime.** O schema do tema valida estrito (valor fora da faixa ou `blend` desconhecido
= erro apontando o campo — temas autorados saem certos). O `config.ts` ao vivo é tolerante: clampa
`grain`/`rough` e cai em `overlay` se o `blend` não existir.

**Tinta neon** já vem com `texture: { grain: 0.4, rough: 0.2, blend: 'multiply' }`.
Por que esses valores: grão moderado pra pegar o ar de tinta sem sujar a leitura no telão, borda só
levemente gasta, e `multiply` escurece os veios (fica mais "pintado" que `overlay`).

## Ajustes depois do primeiro uso (grão + cor da fonte)
- **Grão "fantasma" / sujo corrigido.** Dois problemas: (1) a sombra de legibilidade do tema é
  deslocada (`0 0.04em`), e com a letra texturizada essa cópia deslocada ficava visível = fantasma;
  (2) `multiply` escurecia a letra branca virando cinza sujo. Correção: em `.stage--textured .block`
  a sombra passou a ser **simétrica** (sem deslocamento, só halo) e o padrão de mistura virou
  **`soft-light`** (mantém a letra clara, só dá grão). Também adicionei `-webkit-text-fill-color:
  transparent` por segurança do `background-clip: text`. Conferido renderizando em Chromium headless.
- **Misturas reordenadas** na aba Letra: `soft-light` (Suave — recomendado), `overlay` (Média),
  `multiply` (Forte — escurece a letra, bom só pra fonte escura). Tinta neon agora usa `soft-light`.
- **Cor da letra na aba Letra.** Adicionei o controle `colors.text` também na aba Letra (do lado da
  fonte), sincronizado com o swatch "Letra" da aba Cores — é o mesmo campo, dois lugares.
