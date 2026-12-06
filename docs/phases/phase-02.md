# Fase 2 — Motor de animações

Estado: **EM TESTES**. Autorizada pelo usuário em 30/11/2026; implementação da seção 5 encerrada no mesmo dia. Os testes restantes foram adiados pelo operador (longe da igreja) e não bloqueiam o início da Fase 3, mas a Fase 2 só passa a CONCLUÍDA depois deles.

## Implementado

| Item (seção 5 do prompt) | Arquivo | Teste |
|---|---|---|
| Presets de entrada: slide (4 sentidos), fade, scale-in, zoom-in, blur-reveal | `src/engines/motion/presets.ts` | `tests/motion-presets.test.ts` |
| Presets de saída: fade-out, slide-out (4 sentidos), scale-out, blur-out, dissolve | idem | idem |
| Seleção automática sem repetir o anterior (`preset: "auto"`) | idem | `tests/motion-words.test.ts` |
| Animação por palavra (`granularity: "word"`), com verificação de integridade e volta ao modo por linha se o texto montado diferir do original | `src/engines/motion/tokens.ts`, `src/renderer/lyric-stage.ts` | `tests/motion-words.test.ts` |
| Teto do espalhamento da entrada (`maxSpreadMs`) | `tokens.ts` | idem |
| Saídas ligadas à projeção, incluindo saída direcional (`slide-out-*`); com `exitPreset: "match"` a antiga sai no mesmo sentido em que a nova entra | `presets.ts`, `lyric-stage.ts` | `tests/motion-transitions.test.ts` |
| Transição `overlap` (entra enquanto a antiga sai) ou `sequential` (entra depois) | idem | idem |
| Revelação com máscara (`mask-reveal`, clip-path), na rotação automática | `presets.ts` | idem |
| Plano por item (seção 5.2): cada palavra/linha/caractere com atraso, duração e propriedades próprias; palavras longas entram um pouco mais devagar (`varyByLength`) | `src/engines/motion/plan.ts`, `lyric-stage.ts` | `tests/motion-plan.test.ts` |
| Intensidade dos efeitos (`intensity`, 0 a 2): deslocamento, escala, desfoque e espaçamento; 0 = só opacidade | `presets.ts` | idem |
| Sobreposição controlada (`overlap`, 0 a 1) entre a saída da antiga e a entrada da nova | `lyric-stage.ts` | idem (configuração) |
| Transição tipográfica (`tracking-in`): espaçamento entre letras se abrindo; pesada, fora da rotação automática | `presets.ts` | idem |
| Reiniciar animação (seção 5.3): botão "Reanimar letra" no painel → `/control/motion/replay` → mensagem `reanimate` → a projeção repete a entrada da letra atual | `app.ts`, `protocol.ts`, `renderer/main.ts`, painel | idem (ponta a ponta + recusa de outra origem) |
| Animação por caractere (`granularity: "char"`), por grafema (`Intl.Segmenter`): acentos combinados e emojis compostos nunca são partidos; acima de 300 caracteres cai para o modo por palavra | `tokens.ts`, `lyric-stage.ts` | idem |

## Configuração (`display.animation`)

| Campo | Padrão | Valores |
|---|---|---|
| `preset` | `auto` | nome de preset de entrada ou `auto` |
| `granularity` | `word` | `line`, `word`, `char` |
| `wordStaggerMs` | 35 | 0–1000 |
| `charStaggerMs` | 18 | 0–1000 |
| `exitPreset` | `match` | nome de preset de saída ou `match` |
| `transition` | `overlap` | `overlap`, `sequential` |
| `overlap` | 1 | 0 a 1 (fração; 1 = juntas, 0 = em sequência) |
| `intensity` | 1 | 0 a 2 (fração) |
| `varyByLength` | `true` | `true`, `false` |
| `maxSpreadMs` | 900 | 0–5000 |

Padrão escolhido em 30/11 seguindo a seção 5.4 (não usar sempre a mesma animação). Para o visual da Fase 1: `preset: "slide-up"`, `granularity: "line"`. Valores inválidos voltam ao padrão.

## Decisões

- Divisão só em espaços: a pontuação fica com a palavra e a linha nunca quebra antes dela.
- Palavras entram por `textContent` em `<span class="word">` (inline-block, para aceitar transformações). Nunca `innerHTML`.
- Blur é `heavy` e fica fora da rotação automática (seção 5.5: evitar filtros pesados).
- Saída "empurrão": a letra antiga sai no sentido em que a nova se move. Em tela vazia (F8–F10, slide vazio), sai em fade.
- Modo por caractere separa grafemas, não códigos: "é" com acento combinado e 🇧🇷 continuam inteiros. Limitação conhecida: dividir a palavra em caracteres pode alterar levemente o kerning e as ligaduras da fonte.
- "Reanimar letra" reaproveita `show()` (mesmas garantias: no máximo 2 camadas, cancelamento imediato). Não envia confirmação nem métrica, para não distorcer a latência medida. Com rotação automática, a repetição pode usar outra animação.
- Rotação (seção 5.2) por palavra não foi incluída nos presets: prioridade à legibilidade; fica disponível para temas (Fase 6) pelo plano por item.
- Na transição `sequential`, a latência até o primeiro quadro da letra nova inclui a duração da saída (por desenho).

## Validação real

| Teste | Resultado |
|---|---|
| 30/11 — Holyrics 2.30.0 → celular Android (Chrome), por palavra + rotação automática | **Aprovado** pelo operador: palavras entram uma a uma, a estrofe completa em cerca de 0,9–1,2 s, a animação varia entre slides, nenhuma palavra faltando, cortada ou fora do lugar, troca de slide imediata. |
| 30/11 — mesma montagem, configuração padrão (por palavra, rotação automática, saída `match`, transição `overlap`) | **Aprovado** pelo operador ("ficou excelente"): saídas acompanhando a entrada e rotação incluindo a máscara. Modo por caractere e transição sequencial ainda não testados na tela. |
| 30/11 — celular Android, `granularity: "char"` | **Aprovado** pelo operador: animação letra por letra. |
| 30/11 — QR code do painel (fora do escopo da seção 5; facilidade de teste) | **Aprovado** pelo operador: o celular abriu a projeção pelo QR code. |

## Pendente

- Validação visual (celular) da transição sequencial, da sobreposição parcial, da intensidade, do `tracking-in` e do botão "Reanimar letra".
- Medição de 60 FPS na configuração de referência (PC da igreja desconhecido).
- Botão "Reanimar letra" com o Holyrics real: adiado, porque em casa a saída do Holyrics cobre o único monitor e impede usar o painel. Alternativa: testar com o modo de simulação do painel.
