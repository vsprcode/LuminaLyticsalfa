# Fase 4 — Motor gráfico

Estado: **EM TESTES** (desde 01/12; antes EM DESENVOLVIMENTO) (etapa 1 validada na tela em 01/12; etapa 2 — fundo "Poeira dourada" — e seletor de fundos aprovados na tela em 01/12; etapa 3 — lacunas de 7.1 a 7.5 — aprovada na tela em 01/12, com moldura e linha retiradas do Palco). Autorizada pelo usuário em 01/12/2026.

## Decisões do operador (01/12)

| Pergunta | Decisão |
|---|---|
| Tecnologia | WebGL2 próprio, sem dependência; Three.js fica para depois |
| Ligado por padrão | Desligado; botão no painel com memória (controle da Fase 7 antecipado, seção 16) |
| F10 | Preto puro, sem fundo |
| F8, F9, slide vazio | Só o fundo animado, sem letra |
| Sem apresentação / Holyrics desconectado | Fundo animado (decidido pelo assistente; o operador não respondeu; troca simples se preferir preto) |
| Fundos do Holyrics | **Não usar** (decisão de 01/12): o motor fica sempre com paleta própria |
| Partículas (etapa 2) | "Poeira de luz": nascem num chão na base, mais densas embaixo, sobem e somem no ar pouco acima da metade do telão; minúsculas, mas emitindo luz (ideia do operador, 01/12) |
| Liga/desliga das partículas | Sem botão próprio: cada fundo do **seletor de fundos** diz se tem partículas |
| Partículas sobre o violeta (01/12, 1º teste) | **Rejeitado:** o operador quer a poeira como **fundo independente**, seguindo uma imagem de referência (fundo escuro, linha de luz dourada horizontal, nuvem de partículas concentrada no centro). Tamanho das partículas **mantido** |

## Etapas

1. **Fundo dinâmico (7.1) + qualidade adaptativa (7.6) + legibilidade + botão** — implementado e **aprovado na tela** em 01/12 (fundo, legibilidade, F8/F9, F10). Falta só medir no PC da igreja.
2. **Partículas (7.2)** — fundo "Poeira dourada" (linha de luz + nuvem de partículas) e seletor de fundos — **aprovados na tela em 01/12**. Correção no mesmo dia: miniaturas invadiam a vizinha (regra de largura mínima dos botões do card Controles valia também para elas).
3. **Lacunas de 7.1 a 7.5** (iluminação, camadas, texturas, câmera, desfoque, opacidade/direção das partículas, transição por máscara) — **aprovada na tela em 01/12** (moldura e linha retiradas do Palco). Autorizada pelo operador ("pode iniciar") com as decisões abaixo.

## Etapa 1 — implementado

| Item | Arquivo | Teste |
|---|---|---|
| Shader do fundo: gradiente animado, ondulação, profundidade (duas camadas de ruído), três luzes difusas, vinheta, escurecida atrás da letra, pontilhado | `src/engines/graphics/shaders.ts` | conferência estática em `tests/graphics.test.ts`; compilação real só no navegador |
| Motor (contrato `GraphicsEngine`): desenho em fração da resolução, pausa quando invisível ou com a página oculta, perda e volta do contexto WebGL | `background-engine.ts` | visual pendente |
| Qualidade adaptativa: alta 75%, média 50%, baixa 33% da resolução (teto de 1920×1080 desenhados); desce com < 50 FPS por 3 s, sobe com ≥ 57 FPS por 10 s; abaixo da baixa, reserva | `quality.ts` | `tests/graphics.test.ts` |
| Reserva sem WebGL: gradiente estático em CSS com as mesmas cores | `background-engine.ts`, `src/renderer/style.css` | visual pendente |
| Paleta com legibilidade: luzes até luminância 0,30 e base até 0,05 (letra branca sempre legível) | `palette.ts` | `tests/graphics.test.ts` |
| Quando aparece: tudo menos F10 | `visibility.ts` | idem |
| Botão "Fundo animado: ligado/desligado" com memória (`config/local.json`) e estado no painel (WebGL ativo, qualidade, FPS ou motivo da reserva) | `app.ts` (`/control/graphics/enabled`), painel, `config.ts` | `tests/graphics.test.ts` |
| Pré-visualização do painel sem WebGL (só a reserva), para não desenhar o fundo duas vezes | `src/renderer/main.ts` | visual pendente |

**Limitação de verificação:** o shader não pôde ser compilado aqui (sem navegador; um verificador de sintaxe externo foi bloqueado pelo controle de permissões da sessão). Se falhar no navegador, o fundo cai na reserva e o painel mostra a mensagem de erro do shader.

## Etapa 2 — implementado

### Revisão de 01/12 (depois do 1º teste)

- O violeta voltou a ser como na etapa 1 (sem partículas).
- Novo fundo **"Poeira dourada"**, independente: base quase preta, sem o "aurora"; **linha de luz dourada** horizontal a 26% da altura, mais quente no centro e esmaecendo nas pontas; **nuvem de partículas em elipse** concentrada no centro e na linha — a maioria sobe e some pouco acima da metade, ~25% descem um pouco abaixo da linha. Mesmo tamanho minúsculo das partículas; ~2,5× mais partículas que o modo chão (800 na qualidade alta).
- O modelo das partículas é um só, com dois jeitos de usar: **chão** (largura toda, nascem na base) e **horizonte** (`spread` < 1, nascem na linha). O modo chão fica disponível para fundos futuros.
- **Seletor de fundos** (antecipação das Fases 6 e 7, aprovada em 01/12): ver abaixo.

### Primeira versão

| Item | Arquivo | Teste |
|---|---|---|
| Partículas desenhadas pela placa de vídeo a partir do número de cada uma e do tempo (`gl_VertexID`), sem nada no processador a cada quadro; segundo programa no mesmo canvas, mistura aditiva (luz somada ao fundo) | `src/engines/graphics/particles.ts`, `background-engine.ts` | `tests/particles.test.ts` |
| Forma: altura final de cada partícula sorteada com peso para baixo (r³) → muito mais densas no chão; brilho some ao subir; nenhuma passa de `maxHeight` (0,6 = pouco acima da metade) | `particles.ts` (`particleAt` espelha o shader) | distribuição por faixas, teto, brilho |
| Luz: núcleo quase branco de 1–3 px (a 1080p) + halo suave na cor; cintilação leve | shader do fragmento | estático |
| Brilho do "chão" (névoa suave na cor das partículas, na base) | `shaders.ts` | estático |
| Mais fracas na faixa da letra | shader do vértice | — |
| Quantidade pela qualidade adaptativa: 320 / 200 / 110 (teto 640) | `particleCount` | testado |
| Falha no shader das partículas não derruba o fundo: segue sem partículas e o painel mostra o erro | `background-engine.ts` | — |

**Caminhos descartados:** Canvas 2D (pesaria no processador, dividido com o Holyrics); partículas dentro do shader do fundo (pesado por pixel e difícil de controlar tamanho e quantidade); biblioteca de partículas (dependência nova sem necessidade).

**Pré-visualização:** uma imagem estática foi calculada com a mesma conta, fora do navegador, para conferir a forma. A compilação real do shader só acontece no navegador.

## Etapa 3 — lacunas de 7.1 a 7.5 (implementado em 01/12)

Texto do prompt mestre relido (seções 7.1 a 7.6). Decisões do operador: gradientes reativos reagem aos **acontecimentos do motor** (o áudio é a Fase 5); bloom **só em qualidade alta e média**; **opacidade e direção** das partículas incluídas.

| Seção | Item | Como ficou | Arquivo |
|---|---|---|---|
| 7.5 | Camadas independentes, na ordem exata: 1 Fundo, 2 Iluminação, 3 Partículas, 4 Decorativos, 5 Tipografia, 6 Destaque, 7 Transições | `LAYER_ORDER`; o canvas desenha 1–4 um passe por camada, nessa ordem; letra (5) no DOM; destaque (6) em CSS na letra; transições (7) entre fundos no canvas e da letra no motor de animações. Cada fundo liga/desliga 2, 3, 4 e 6 | `layers.ts`, `background-engine.ts` |
| 7.5 | "A tipografia deverá permanecer legível em qualquer condição" | escurecida atrás da letra (já existia) + toda luz nova atenuada na faixa central + limites de intensidade (luz ≤ 0,35) + sombras escuras mantidas sob o brilho de destaque | `lighting.ts`, `style.css` |
| 7.3 | Luz ambiente · iluminação radial · luzes direcionais · brilho localizado · pulsação luminosa · gradientes reativos | passe de iluminação próprio, somado como luz; raios = efeito volumétrico simulado (7.4); brilho localizado = linha/chão das partículas (movido do fundo, mesmo visual) | `lighting.ts` |
| 7.3 | Bloom, quando viável | camadas 1–4 numa textura → só o que é claro, em 1/4 da resolução → desfoque em 2 passes → somado por cima. Só em alta/média | `bloom.ts` |
| 7.1 | Texturas · movimento de câmera · desfoque controlado | granulado de filme ou névoa; deriva e zoom lentos (com paralaxe das partículas); oitavas finas do ruído pesam menos e luzes difusas alargam | `shaders.ts`, `cameraAt` |
| 7.2 | Opacidade · direção | multiplicador de brilho; ângulo do movimento (90° = para cima, como aprovado) | `particles.ts` |
| 7.1/7.2 | Profundidade | partículas menores ("longe") mais suaves; as maiores se deslocam mais com a câmera | `particles.ts` |
| 7.4 | Transições por máscaras | o fundo novo é revelado do centro para fora, com borda orgânica (padrão); `"transition": "esmaecer"` mantém o esmaecimento | `shaders.ts` |
| 7.5 | Elementos decorativos | linha fina horizontal (base para a "linha bass" da Fase 5) e cantoneiras de moldura | `decor.ts` |
| 7.5 | Efeitos de destaque | brilho suave na cor do fundo nas palavras de destaque (exige o botão "Destaque" ligado) | `style.css`, `renderer/main.ts` |

- **Fundos já aprovados não mudaram** (Violeta, Poeira dourada, Azul, Âmbar, Verde-água, Grafite): não ganharam luz, textura, câmera nem decoração. Única mudança comum: a troca de fundo agora entra por máscara.
- **Novo fundo "Palco"** (demonstração): luz de palco com raios, radial violeta, granulado, câmera, desfoque, poeira clara em diagonal com profundidade, bloom e destaque. (Moldura e linha retiradas após o teste.)
- **Conferência real:** os 7 programas compilaram no Chrome (WebGL por software) sem erro; capturas de Palco, Poeira dourada (igual à aprovada) e da transição por máscara no meio. 279 testes.
- **Caminhos descartados:** Three.js (7.4 pede "quando houver benefício real"; o WebGL2 próprio já cobre); bloom em todas as qualidades (4 passes a mais, pesado na baixa); gradientes reativos por áudio (Fase 5); mudar o visual dos fundos aprovados.
- **Teste visual (01/12, operador):** reação ao trocar de verso ("dá uma leve acendida") e detalhes do fundo aprovados; **destaque aprovado**; desempenho com o Palco entre **90 e 100 FPS, às vezes caindo para 60, nunca abaixo** (monitor de 100 Hz). **Moldura e linha do Palco rejeitadas** ("tiram um pouco a beleza do fundo") e retiradas do fundo; a camada de decorativos continua no motor (base da linha "bass" da Fase 5), desligada em todos os fundos.
- **Pendente:** FPS no PC da igreja com o bloom.

## Seletor de fundos (antecipação das Fases 6 e 7)

| Item | Arquivo | Teste |
|---|---|---|
| Catálogo em `themes/fundos.json` (6 fundos: Violeta, Poeira dourada, Azul profundo, Âmbar, Verde-água, Grafite), validado; arquivo ausente ou inválido → fundos de fábrica | `src/engines/graphics/backgrounds.ts`, `src/server/main.ts`, `themes/README.md` | `tests/backgrounds.test.ts` |
| Painel, card Controles: grade de miniaturas (cada uma desenhada uma vez, parada; anima ao passar o mouse); fundo atual com borda verde | `src/dashboard/*` | visual pendente |
| Clique → `/control/graphics/background`: aplica, **liga o fundo animado**, salva em `local.json`, avisa a projeção | `app.ts` | testado (inclui id desconhecido e outro site) |
| Transição suave na projeção: o fundo novo aparece por cima do antigo em 0,9 s; partículas antigas somem e novas surgem (desenho duplo só durante a transição) | `background-engine.ts` | visual pendente |

**Caminhos descartados:** miniaturas todas animadas o tempo todo (6 desenhos a mais disputando a placa de vídeo com o Holyrics e o telão); corte seco na troca de fundo; partículas com botão próprio (cada fundo já decide).

## Configuração (`display.graphics`)

| Campo | Padrão | Valores |
|---|---|---|
| `enabled` | `false` | botão do painel (lembrado em `local.json`) |
| `quality` | `auto` | `auto`, `high`, `medium`, `low` |
| `palette` | `#080b19`, `#5865d8`, `#873bc4` | cores `#rrggbb` (escurecidas automaticamente se claras demais) |
| `speed` | 1 | 0 a 2 |
| `scrim` | 0,5 | 0 a 1 (escurecida atrás da letra) |
| `background` | `violeta` | id de `themes/fundos.json` (escolhido no painel, lembrado em `local.json`) |

Cores, "aurora" e partículas de cada fundo ficam em `themes/fundos.json` (campos em `themes/README.md`); `palette` e `particles` do `default.json` foram removidos e são preenchidos pelo fundo escolhido.

## Fundos do Holyrics (pesquisa de 01/12, documentação oficial do API Server)

- `GetCurrentBackground` (v2.19.0): informa o fundo da apresentação em exibição — `id`, `type` (`theme`, `my_video`, `my_image`, `video`, `image`), `name`, `tags`, `bpm`. **Não** informa caminho do arquivo.
- `GetColorMap` (v2.20.0): 8 cores predominantes de um fundo (`type: "background"`, `source: id`) ou da tela pública (`type: "presentation"`).
- `GetThumbnail` (v2.21.0): miniatura em base64 (`type: "background"`); tamanho não documentado.
- Nenhuma exige plano pago (só ações de playlist com `event_id` exigem).
- A API **não entrega** o vídeo ou a imagem do fundo.

Opções para decidir (ver ROADMAP): cores do fundo do Holyrics aplicadas ao fundo animado; miniatura como imagem desfocada; arquivos do disco (só os do próprio operador, após verificar pasta e licença).

## Validação visual

| Teste | Resultado |
|---|---|
| 01/12 — fundo animado na projeção, com letra (Holyrics/simulação) | **Aprovado** pelo operador ("gostei tanto desse fundo que quero usar na igreja"): letra legível, luzes e violeta suaves |
| 01/12 — F8 e F9 | Ambos mostram só o fundo, sem letra (esperado: a API não entrega o papel de parede do Holyrics) |
| 01/12 — F10 com o fundo ligado | **Aprovado**: tela preta, sem resto do fundo |

## Uso no culto (atualizado em 01/12)

- Janela de projeção do motor em tela cheia no telão, **ponte automática ligada**: com música no ar o Holyrics é ocultado e o telão mostra o motor; versículos, imagens, vídeos e avisos voltam pelo Holyrics sozinhos (ver [ponte-holyrics.md](../decisions/ponte-holyrics.md)).
- Plano B: desmarcar "Ocultar tela" no Holyrics.
- Observado em 01/12: fechar a janela "Configurações de exibição" do Holyrics durante uma música encerrou a apresentação (dois cliques na letra a relança). Causa ainda não confirmada (teste com a ponte desligada adiado); conferir o estado do telão pelo painel do motor em vez de abrir essa janela.
- Aproveitar para medir FPS e o estado do fundo no PC da igreja.

## Pendente

- Ver o modo reserva acontecer na prática (só ocorre se o WebGL falhar ou o FPS cair; conferir no PC da igreja).
- Etapa 2 no PC da igreja (FPS com ~800 partículas na qualidade alta).
- Etapa 3 (iluminação, pulsação, camadas).
- Medição no PC da igreja (o fundo divide a placa de vídeo com o Holyrics).
