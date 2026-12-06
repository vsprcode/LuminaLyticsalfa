# Fase 3 — Motor tipográfico inteligente

Estado: **EM TESTES**. Autorizada pelo usuário em 30/11/2026; implementação da seção 6 encerrada e validada na tela no mesmo dia. Só passa a CONCLUÍDA depois das pendências da Fase 1 (regra do prompt: nenhuma fase posterior conclui antes dela).

## Decisões do operador (30/11)

| Pergunta | Decisão |
|---|---|
| Quebras de linha | O motor redistribui as palavras (`lineBreaks: "auto"`) |
| Forma do destaque | Maior e mais forte; **sem** maiúsculas |
| Destaque por padrão | **Desligado** até ser testado (`emphasis: false`); o painel mostra a prévia |
| Arquivos novos | Autorizados |

## Implementado

| Item (seção 6) | Arquivo | Teste |
|---|---|---|
| 6.1 Análise textual: palavras, letras, linhas, pontuação, repetições, linhas em branco | `src/engines/typography/analysis.ts` | `tests/typography.test.ts` |
| 6.2 Destaque automático local, sem IA, configurável | `emphasis.ts`, `stopwords-pt.ts` | idem |
| 6.3 Quebra equilibrada em linhas (programação dinâmica) | `layouts.ts` | idem |
| 6.4 Prevenção: composição que não cabe volta ao texto original; palavra nunca quebra no meio | `src/renderer/lyric-stage.ts` | integridade em `typography.test.ts`; visual pendente |
| 6.5 Layouts: original, palavra isolada, minimalista, palavra dominante, frase em destaque, centralizado | `compose.ts` | idem |
| 6.5 Layouts opcionais (desligados por padrão, `extraLayouts`): **assimétrico** (2–3 linhas de tamanhos bem diferentes, alternando esquerda e direita) e **em blocos** (slide de 4 a 9 palavras em 2–4 linhas de até 3 palavras, cada linha ampliada até a largura da mais larga, no máximo 1,6×) | `compose.ts`, `lyric-stage.ts` (medição das larguras) | `tests/typography.test.ts` |
| Prévia no painel: layout e destaques sugeridos, mesmo com o destaque desligado | `src/dashboard/main.ts` | visual pendente |
| Botão "Destaque: ligado/desligado" no painel: aplica na hora (reexibe a letra atual) e a escolha fica salva no `config/local.json` | `app.ts` (`/control/typography/emphasis`), painel, `config.ts` | `tests/emphasis-toggle.test.ts` |

## Antecipação aprovada da Fase 7

O botão de destaque é um controle operacional da seção 10.5 (Fase 7). Foi antecipado em 30/11 com aprovação do operador (seção 16: estrutura pequena e justificada), para testar a Fase 3 sem editar arquivos nem reiniciar o servidor. Decisão do operador: **lembrar a escolha** entre reinícios.

## Como o destaque escolhe

- Nunca: palavras de ligação (artigos, preposições, pronomes, conjunções, advérbios e verbos auxiliares comuns), números, palavras sem letras, a 2ª ocorrência de uma palavra repetida, palavras da lista "nunca destacar".
- Base: número de **letras** (a pontuação não conta), até 12.
- +3 se fecha uma oração (antes de vírgula, ponto...), +2 se é a última do slide, +1 se é a última da linha original, +2 se começa com maiúscula no meio da linha (Deus, Senhor, Rei).
- −3 para terminações típicas de verbo (-rei, -ndo, -aram, -emos...), para preferir substantivos.
- Pontuação mínima 6; no máximo `maxEmphasis` (2) e no máximo metade das palavras de conteúdo; nunca duas vizinhas.
- Lista "sempre destacar" (`alwaysEmphasize`) passa na frente.

Exemplo do prompt: "Mesmo em meio à tempestade eu permanecerei firme." → **tempestade** e **firme.** (teste automático).

**Limitação:** sem análise gramatical, é uma aproximação. As listas `alwaysEmphasize` e `neverEmphasize` corrigem casos recorrentes. Analisadores gramaticais de português foram descartados (grandes ou pouco maduros; nenhuma dependência nova).

## Como a redistribuição quebra as linhas

- Linhas desejadas: tamanho total ÷ `targetChars` (24), arredondado, até 6.
- Procura a divisão mais equilibrada, com penalidade para terminar linha em palavra de ligação ("de", "à") e para palavra sozinha na última linha, e bônus para quebrar depois de vírgula/ponto e onde o Holyrics quebrava.
- Linhas em branco do original continuam separando blocos.
- Integridade: mesmas palavras, mesma ordem, mesma pontuação e acentos; só os espaços entre palavras viram um espaço. Com `lineBreaks: "keep"`, o texto fica idêntico, até os espaços. A projeção confere (`sameWords`) e usa o texto original se a conferência falhar.

## Configuração (`display.typography`)

| Campo | Padrão | Valores |
|---|---|---|
| `lineBreaks` | `auto` | `auto`, `keep` |
| `emphasis` | `false` | `true`, `false` |
| `maxEmphasis` | 2 | 0 a 3 |
| `minScore` | 6 | 0 a 100 |
| `targetChars` | 24 | 8 a 80 |
| `alwaysEmphasize` | `[]` | até 200 palavras (até 40 letras cada) |
| `neverEmphasize` | `[]` | idem |
| `extraLayouts` | `[]` | `asymmetric`, `blocks` |

Hierarquia com o destaque ligado: palavra de ligação em 0,8 da fonte; destaque em 1,3 e peso 800.

## Validação visual

| Teste | Resultado |
|---|---|
| 30/11 — músicas do simulador, destaque ligado pelo botão do painel | **Aprovado** pelo operador ("ficou excelente"): linhas equilibradas quebrando nas vírgulas; ligação menor, destaques maiores e mais fortes ("desperta", "cantar", "coração", "direção", "Senhor", "louvor", "nascente", "florescer") |
| 30/11 — repertório real no Holyrics 2.30.0, destaque ligado | **Aprovado** pelo operador ("ficou ótimo") |
| 30/11 — 6.6 resoluções no Chrome (modo de dispositivo, "Fit to window"): 1280×720, 2560×1440 e 3840×2160 | **Aprovado**: mesma proporção, mesmas quebras e destaques, nada cortado. 1920×1080 não registrado (intermediário). |
| 30/11 — larguras estreitas (115 a 805 px, em pé) | Aprovado: a letra se reorganiza em mais linhas, nada cortado (6.4) |
| 30/11 — estrofe longa ("Letra extensa") em 1280×720 | **Aprovado** pelo operador |
| 30/11 — layouts assimétrico e em blocos ligados | **Aprovado** pelo operador; ele os deixou ligados no `config/default.json` (`extraLayouts: ["asymmetric", "blocks"]`). O padrão do código continua desligado. |

## Pendente

- Medição de FPS no PC da igreja e em telão 4K real (critério geral de desempenho).
- Nenhum item de implementação da seção 6 em aberto.
