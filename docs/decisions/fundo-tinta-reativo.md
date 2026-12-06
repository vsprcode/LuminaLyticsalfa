# Fundo "tinta que reage ao som" (Fase 9 — pedido do operador, 02/12)

## A ideia
Os 10 temas novos vão largar o fundo procedural (aurora/partículas) e usar uma **arte de tinta
como fundo**, animada **só pelo instrumento em foco**: parada no silêncio, reagindo à batida como
se o fundo fosse o próprio bass. Referência do operador: tinta na pele de uma caixa de bateria que
pula e respinga a cada batida. Os estilos de bass continuam.

## Como funciona
- **Imagem real como base.** O fundo é uma imagem (arte de tinta); o motor a anima. Assim a textura
  é autêntica (o código não imita bem pincelada/respingo). As imagens de fábrica são geradas pelo
  operador (sem problema de direitos) e vão no instalador; o operador também poderá apontar uma
  imagem do PC (a fazer).
- **Reação ao áudio reativo** (mesmo "foco": bateria, baixo ou guitarra). A cada batida: a "pele"
  vibra (onda que corre), a tinta "levanta" no ponto (brilho) e sai um **estouro de respingos**
  (gotas de vários tamanhos, com pernas e satélites, na cor da própria imagem). Enquanto há som a
  tinta escorre de leve; no **silêncio congela**.
- `src/engines/graphics/paint-reactive.ts`: `PaintReactor` (detecção de batida + relógio da tinta,
  **sem WebGL**, testável) e o shader `PAINT_FRAGMENT_SHADER`. O `BackgroundEngine` usa o shader
  quando o fundo do tema tem `image` (desenha no lugar da aurora; luz/partículas/decor desligam; o
  bass continua por cima).

## Decisões
- **Imagem animada por código, não vídeo nem fluido de verdade.** Vídeo pesa e não reage; simular
  fluido seria pesado demais para o PC da igreja. O jeito escolhido mantém o custo perto do fundo
  atual e reage ao áudio.
- **`image` fica no FUNDO (background), não no tema.** Um tema escolhe um fundo; se o fundo tem
  imagem, entra o modo tinta. Reaproveita o seletor de fundos e o pipeline de look.
- **Reação vem da modulação do áudio** (energy/pulse). Limiares de batida precisam de ajuste fino
  com áudio real (só o operador tem) — feito na igreja.

## Estado
- **Mecanismo pronto e testado** (438 testes; `tests/paint-reactive.test.ts` cobre silêncio parado,
  batida gera respingo, relógio só anda com som, assenta e congela). O shader compila e linka em GPU.
- **1 tema de demonstração**: "Tinta neon" (fundo `tinta-neon`, imagem gerada pelo operador em
  `themes/imagens/tinta-neon.jpg`). Adicionado AO LADO dos 6 atuais, para o operador ver reagindo no
  app real. A **substituição dos 6 por 10** acontece quando as outras 9 imagens existirem.
- **A fazer**: as outras 9 imagens/temas; "usar imagem do meu PC" no editor; ajustes de reação no
  painel; ajuste fino dos limiares com áudio real.

## Telão preto com "Som do PC" (03/12)

**Sintoma:** com o fundo de tinta e a fonte "Som do PC", o telão ficava preto enquanto a música
tocava (só o tema de tinta; os fundos por código e o bass continuavam). A prévia mostrava a imagem.

**Causa:** "Som do PC" (getDisplayMedia) **filma a janela do telão** para pegar o loopback. Enquanto
a janela é filmada, as TEXTURAS WebGL dela ficam pretas (os desenhos por código não usam textura,
por isso só a imagem some). O `preserveDrawingBuffer` não resolve (é da textura, não do buffer).

**Correção:** o app passou a filmar uma **janela invisível** (1 px, fora da tela, `showInactive`),
não o telão. O vídeo é descartado; o som do PC (loopback) vem igual. A janela precisa ser REAL e
visível para ser filmável — `show:false` não serve. Criada antes do telão, para já estar pronta
quando a captura começa. Teste: `tests/desktop.test.ts` confere a janela e o uso dela na captura.

## Telão branco/preto com a música tocando (04/12) — robustez para imagens externas

**Sintoma:** depois de resolver o áudio (a janelinha invisível virou a fonte da captura), o telão
voltou a aparecer, mas com a música tocando ficava **claro em cima / preto embaixo** em vez da
imagem. Só no tema de tinta; a prévia do painel mostrava a imagem certa; os testes de shader (em
swiftshader) desenhavam a imagem normal. Ou seja: problema de ambiente/placa do telão real, não do
shader nem do reator — e não reproduzível no container (WebGL2 bloqueado lá).

**Pedido do operador:** parar de remendar o encaixe frágil e deixar o motor **pronto para receber
imagens e fundos de fora sem quebrar**. O motor foi feito em volta de fundos desenhados por código;
a imagem estava herdando toda a complexidade dele (FBO, bloom, qualidade, captura).

**Mudanças (reduzir a superfície de falha + blindar):**
1. **`preserveDrawingBuffer` removido** do contexto WebGL. Ele tinha sido ligado quando a captura
   filmava o telão; agora a captura filma a janelinha invisível, então o telão **não é mais filmado**
   e não há motivo para preservar o buffer. Preservá-lo força um caminho de composição de quadro
   único que algumas placas estragam quando há captura de tela ativa — a situação exata do telão.
   Sem ele, o telão volta ao caminho normal de buffer duplo (o mesmo de antes do fundo de tinta).
2. **Shader de tinta blindado**: a cor final é presa na faixa 0..1 e qualquer NaN/Inf (de uma
   operação indefinida num driver específico) vira 0. Assim nenhuma placa consegue estourar a tinta
   em branco ou preto, mesmo com reação forte e 8 batidas vivas. Teste em `paint-reactive.test.ts`.
3. **Upload da imagem à prova de erro**: `texImage2D` protegido; imagem externa estranha (tamanho
   absurdo, formato recusado pela placa) não quebra o telão — cai no fundo base do tema e avisa no
   painel. Guarda também as dimensões da textura para o diagnóstico.
4. **Diagnóstico de uma tecla no telão**: apertar **D** no telão liga/desliga um texto técnico
   (modo do motor, qualidade, FPS, tamanho do canvas, imagem pronta/falhou, tamanho da textura,
   relógio/nível do reator). Serve para, se algo ainda renderizar errado, o operador tirar um print
   e apontar a causa exata. Fica escondido por padrão (também sai com `?debug=1`).

**Se ainda renderizar errado:** o próximo passo é um **renderizador dedicado** só para o fundo de
imagem (contexto/tela próprios, sem o pipeline compartilhado), mantendo os temas por código e o bass
intactos. O diagnóstico da tecla D dirá se é necessário.

## Respingos somem depois da introdução (04/12)

**Sintoma:** com o telão já certo, os respingos apareciam no começo da música e depois paravam.

**Causa:** a tinta re-detectava batida em cima do `pulse` do áudio — que já é um envelope suavizado e
escalado (para `bateria`, `pulse = alvo × intensidade × envelope da batida`, limitado a 0,6). Na
introdução, cada batida dá um salto grande nesse envelope e dispara; quando a banda inteira entra, o
envelope se achata e o salto fica abaixo do limiar da tinta — então os respingos somem, mesmo com a
bateria tocando.

**Correção:** a tinta passou a receber dois sinais "crus" que o motor já calcula e não entregava:
- `focusDrive` = energia do instrumento em foco, **normalizada pelos últimos ~4 s** (oscila a cada
  batida a música inteira, não achata fora da introdução);
- `beat` = a batida detectada naquele quadro.

O `PaintReactor` agora dispara um respingo **na batida detectada OU num salto de subida do `drive`**
(gatilho schmitt: só rearma depois de o drive cair; tempo mínimo entre respingos mantido). O relógio
e o tremor seguem o `drive`. Silêncio continua congelado (sem drive, sem reação). Vale para os
próximos temas também, com qualquer foco (bateria/baixo/guitarra).

Campos `focusDrive`/`beat` adicionados a `AudioModulation`; testes de áudio seguem verdes (as
reações nomeadas não mudaram). `paint-reactive.test.ts` cobre: batida detectada, salto de drive,
tempo mínimo, teto de respingos, assentar/congelar. Diagnóstico da tecla D agora mostra `drive` e
`beat`, para conferir no telão se o áudio está alimentando os respingos.

## Telão preto com a captura ativa — textura apagada (04/12)

**Diagnóstico (pela tecla D, com o "Som do PC" capturando):**
`webgl high · 100fps · canvas 719x404 · tinta ok · tex 1376x768 · drive 0.82 · relógio 20.78`.
Ou seja: imagem carregada, **textura inteira na GPU (1376×768)**, motor desenhando, áudio chegando —
e mesmo assim o fundo preto, enquanto o **bass (sem textura) aparece**. Conclusão: nesta placa,
**enquanto o "Som do PC" (getDisplayMedia) captura, as texturas vindas de imagem/DOM ficam pretas**.
Não é shader, carregamento nem pipeline; um renderizador dedicado apagaria igual (mesma GPU).

**Correção (sem mexer na arquitetura, sem perder efeito):** subir a imagem como **pixels crus**
(lido por um canvas 2D, lado CPU, com o eixo Y invertido) em vez de `texImage2D` direto do `<img>`.
O caminho que a captura apaga é o da imagem/DOM indo para a GPU; pixels crus não passam por ele e
costumam sobreviver à captura. Fallback ao `<img>` quando não há DOM (testes) ou a imagem é de outra
origem sem CORS. `background-engine.ts: imagePixels()` + `ensurePaintImage`.

**Se ainda assim ficar preto:** o próximo passo deixa de usar textura WebGL para a imagem — a imagem
vira uma camada do próprio HTML (CSS) atrás de um canvas transparente que só desenha os respingos e o
bass. Imune à captura, mas o movimento da imagem passa a ser por transform de CSS (pulo/vibração do
quadro todo), não a onda por pixel do shader. A decidir só se o upload por pixels crus não resolver.

## Imagem fora do WebGL — camada de HTML (04/12, decisão do operador)

**Motivo:** o diagnóstico (tecla D) provou que, com o "Som do PC" capturando, a textura WebGL da
imagem fica preta mesmo carregada inteira (`tinta ok · tex 1376x768`), enquanto o bass (sem textura)
aparece. O upload por pixels crus também não sobreviveu. Esgotou-se o caminho WebGL para a imagem
nesta placa. O operador aprovou tirar a imagem do WebGL.

**Nova arquitetura do fundo de tinta:**
- A IMAGEM é uma **camada de HTML** (`div.paint-bg`, `background-image`), inserida atrás do canvas.
  HTML/CSS não é textura de GPU, então a captura de tela não apaga.
- O **canvas WebGL passou a `alpha:true` / `premultipliedAlpha:false`**: nos temas de imagem fica
  transparente (a imagem aparece atrás) e desenha só os **respingos** (shader SEM textura, gotas em
  cores da paleta) e o **bass** por cima. Nos temas por código, o fundo opaco cobre tudo → idênticos
  (a transição de fundo virou `blendFuncSeparate` para manter alpha=1; as camadas já eram aditivas).
- A **reação da imagem** virou **CSS** dirigido pelo reator (`PaintReactor.motion`): pulo (escala),
  tremor (translate rápido), brilho (filter) na batida, deriva lenta pelo relógio; silêncio = parada.
  Base `scale(1.05)` dá folga para o tremor sem mostrar a borda.
- Enquanto a imagem carrega, ou se falha, o WebGL desenha o **fundo base do tema** (nunca preto).

**Troca:** perde-se a onda por pixel do shader (a imagem inteira pulsa/treme junto). Mantêm-se
imagem sempre visível (imune à captura), pulo, vibração, brilho, deriva e os respingos.

Removidos: a textura de tinta, `ensurePaintImage`, `imagePixels`, o upload por pixels crus. O
`PAINT_FRAGMENT_SHADER` virou o shader de respingo (sem `sampler2D`/`uImg`, com `uCol1/2/3`).
Testes: `paint-reactive.test.ts` cobre shader sem textura e `motion` (silêncio/pós-batida). 443 verdes.

## Onda por filtro SVG no motor (04/12) — tentativa de voltar ao vídeo, imune à captura

O operador testou a onda por **filtro SVG** (feTurbulence + feDisplacementMap) sobre a imagem em HTML
e aprovou ("parece que a própria imagem distorce", diferente da onda circular antiga). Levado ao motor:

- A imagem do fundo de tinta agora é um **`<img>` de verdade** dentro da `div.paint-bg` (mais confiável
  que `background-image` para exibir — provável causa de a imagem não aparecer antes), com o filtro SVG
  de **onda** aplicado. CSP já permitia (`img-src 'self' data:`), então não era bloqueio.
- **Otimização (evitar engasgo):** o ruído do filtro (`feTurbulence`) é gerado **uma única vez**; o
  motor anima só o `scale` do `feDisplacementMap` por quadro (barato). No teste solto, o que engasgava
  era regenerar o ruído a cada quadro — aqui não regenera.
- Reação: a onda ondula por pixel e **salta na batida** (scale do filtro = base + pulo), a imagem
  **pulsa** (escala) e ganha **brilho**, com deriva lenta. Silêncio = onda bem leve e imagem parada.
- **Respingos**: reduzidos drasticamente (base ~1/3, pernas curtas, cluster fechado) — eram o "banho de
  cor" que cobria a tela. Agora são gotas discretas, por cima, no canvas transparente; o bass continua.
- A imagem fica **idêntica** (não foi recomprimida nem redimensionada).

**A confirmar no telão real:** (1) a imagem aparece com a onda; (2) a onda sobrevive à captura do
"Som do PC" (filtros SVG às vezes são acelerados pela GPU — só o telão real responde); (3) não engasga.
Se faltar "fluxo" na onda (ficar muito parada), dá para ligar um movimento leve do ruído e medir o custo.

## Imagem NA FRENTE do canvas (04/12) — garantir que apareça

Mesmo com `<img>` e CSS corretos, a imagem não aparecia e a tela "mudava de cor". Diagnóstico: a
**transparência do canvas WebGL não funciona nesta placa** — o canvas ficava opaco e cobria a imagem;
a "cor mudando" eram os respingos/bass no canvas. (A pasta `dist` foi reconstruída junto com o teste,
então era o código novo mesmo; o app instalado em `release/` é antigo e não entra pelo `npm run app`.)

**Correção:** a camada da imagem (com a onda SVG) passou a ser inserida **na frente do canvas**
(`appendChild` em vez de `insertBefore`). A letra (z-index 1) continua por cima. Assim a imagem
aparece independente da transparência do canvas. Como a imagem cobre o canvas, os **respingos** e o
**bass** não são mais desenhados nos temas de imagem (ficariam escondidos e só gastariam GPU) — o bass
volta quando resolvermos mostrar imagem E bass juntos (ex.: bass como elemento de HTML sobre a imagem).

## Equalizador do bass em HTML (04/12) — na frente da imagem

Com a imagem na frente do canvas, o bass (WebGL) ficava escondido. A pedido do operador, o
equalizador foi refeito em **HTML** (sem canvas), **na frente da imagem** — imune à captura e sem
depender da transparência do WebGL.

- 63 barras (`div`s) espelhadas: graves no centro (mais altas), agudos nas pontas, vindas de
  `this.bands` (espectro em 32 faixas). Altura por `transform: scaleY` (composição na GPU, barato).
- Cara de **tinta neon**: topo arredondado orgânico, gradiente da paleta (secundária→primária→branco),
  brilho (box-shadow), leve desfoque e `mix-blend-mode: screen` (reage como luz sobre a tinta).
- Só o estilo **equalizador** por ora (o operador quis esse primeiro, é o preferido); os outros
  estilos e um equalizador alternativo para outros temas virão depois.
- Posição pela config do tema (`bass.y`); cor por `bass.color`/paleta. Vale só nos temas de imagem;
  nos temas por código o bass continua no WebGL.

## Respingos em SVG (04/12) — na frente da imagem

Com a imagem na frente do canvas, os respingos (WebGL) ficavam escondidos. Refeitos em **SVG**, na
frente da imagem (imunes à captura), disparando a cada **batida** detectada pelo reator:
- Cada respingo = um corpo + várias gotas espalhadas, nas cores da paleta (primária/secundária/branco).
- Bordas **orgânicas** por um filtro de ruído (`#splat-rough`, feTurbulence+feDisplacementMap gerado
  uma vez) — cara de tinta de verdade, não bolinha.
- Surge, cresce e some sozinho por animação CSS (`splat-pop`, 1,6 s); cada `<g>` se remove no fim.
- Posição vinda da batida do reator; teto de 16 respingos vivos; chaves antigas limpas.
- O shader de respingo do WebGL ficou sem uso (dead code; mantido só porque os testes checam o
  shader — limpar depois).

## Bug: prévia de tema vazando no painel (04/12)

As camadas de HTML (imagem/onda, equalizador, respingos) eram penduradas em `this.host` (o botão da
miniatura), que não é `position:relative` — então a camada da imagem (absoluta) escapava e tomava o
painel. Correção: pendurar as camadas no **container do canvas** (`layerHost()` = `canvas.parentElement`
— no telão é o palco; na miniatura é a `.thumb-media`), para ficarem do tamanho do canvas e serem
recortadas. CSS da dashboard: `.thumb-media { overflow:hidden }`, `.bg-thumb { position:relative }`, e
`z-index` no texto da amostra/rótulo para ficarem por cima da imagem. Telão inalterado (host = palco).

## Correção real da miniatura vazando (04/12)

O ajuste anterior (pendurar no container do canvas + recortar) não bastou porque o **CSS das camadas**
(`.paint-bg`, `.paint-bg__img`, `.bass-dom`, `.splat-layer`, `splat-pop`) estava só em
`renderer/style.css`. Na miniatura (dashboard) a camada da imagem ficava **sem estilo** → o `<img>`
crescia no tamanho natural e esticava o quadradinho. Correção: copiar esse bloco para
`dashboard/style.css`. (O `@font-face` já estava nos dois.)
