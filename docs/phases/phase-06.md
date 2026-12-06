# Fase 6 — Motor de temas

Estado: **EM TESTES** — autorizada pelo operador em 01/12/2026 ("pode seguir com a fase 6"). Etapas A e B aprovadas; etapa C implementada (aguardando teste do operador).

## Decisões do operador (01/12)

| Pergunta | Decisão |
|---|---|
| Temas × grade de fundos | **Os dois**: o tema muda tudo; dá para trocar só o fundo por cima; trocar de tema volta ao fundo dele |
| Estilos de bass (ideia do operador, parte da Fase 6) | **Todos**: linha (atual), ondas (fios de seda), equalizador (barras espelhadas), gravitacional (anéis para dentro) |
| Ordem | Etapa A (estrutura e 6 temas) → Etapa B (estilos de bass) → Etapa C (gestão: 9.4) |

## Etapa A — implementada (01/12)

| Seção | Pedido | Como ficou | Arquivo |
|---|---|---|---|
| 9.1 | Paleta, tipografia, fundo, iluminação, partículas, animações, transições, layouts, intensidade gráfica, comportamento audiorreativo | `colors` (fundo, principal, secundária, texto, destaque); `typography` (família, peso, escala, espaçamento, quebras, layouts); `graphics` (fundo de partida + ajustes de luz/partículas/superfície/decorativos/destaque/camadas/transição + `intensity`); `motion` (entrada, granularidade, saída, transição, força, velocidade); `audio` (foco, intensidade, estilo/cor/altura do bass) | `src/engines/themes/schema.ts` |
| 9.1 | Temas independentes da lógica de animação | O tema só vira parâmetros (`resolveTheme`); os motores não sabem o que é um tema | `src/engines/themes/apply.ts` |
| 9.2 | 6 temas demonstrativos | Órbita, Atmosfera, Cinematográfico, Minimalista, Imersivo, Elegante — cada um com fonte, cores, fundo, animação e estilo de bass próprios | `themes/temas/*.json` |
| 9.3 | JSON com validação de schema e versionamento | `schemaVersion` (formato, hoje 1; outra versão é recusada com mensagem) e `version` (revisão do tema). Validação devolve "caminho: problema" para cada erro; tema inválido não entra (vai para o log e para o painel) | `schema.ts`, `src/server/themes.ts` |
| 9.5 | Troca sem reiniciar, com transição | Clique no tema: fundo troca por máscara, a letra atual reentra já com a nova fonte e a nova animação | `app.ts` (`/control/theme/apply`), `renderer/main.ts` |

**Fontes:** só fontes do próprio Windows, escolhidas por nome curto (sistema, condensada, geométrica, humanista, serifa, elegante) — um tema importado não consegue injetar CSS (`src/engines/themes/fonts.ts`).

**Painel:** card Controles → "Tema": miniaturas com o fundo do tema e a palavra "Santo" na fonte e cor do tema; linha de estado diz o tema atual, se o fundo foi trocado por cima e se algum arquivo de tema foi ignorado por erro.

**Ao reiniciar:** volta o tema e o fundo trocado por cima. Foco, intensidade e estilo do bass ficam como o operador deixou.

**Compatibilidade:** sem tema escolhido, nada muda (o visual de antes).

**Conferência:** 14 testes novos (322 no total): biblioteca válida e com os 10 itens; mensagens de erro por campo; versão obrigatória; CSS livre recusado; aplicação (tipografia, animação, fundo, cores, áudio); intensidade gráfica nos limites; troca, fundo por cima, reinício, pedidos inválidos. Os 6 temas desenhados num Chrome real (WebGL) sem erro.

**Caminhos descartados:** biblioteca de validação de JSON Schema (dependência nova; a validação própria dá mensagens em português por campo); fontes da internet (offline e política de segurança da página); CSS livre no tema (risco de injeção).

**Teste do operador (01/12):** os 6 temas foram **aprovados** ("podem sofrer mudanças futuramente").

## Etapa B — estilos de bass (implementada em 01/12)

Ideias do operador com imagens de referência (alto-falantes com barras laranja/douradas; fios de seda coloridos; círculo com ondas gravitacionais "para dentro").

| Estilo | Como é | Reage a |
|---|---|---|
| **Linha** | a linha que pulsa (Fase 5) | energia do foco |
| **Ondas** | 9 fios finos atravessando o telão, ondulando como seda; amplitude pelo espectro (graves no centro, agudos nas pontas); cor do bass → cor secundária do tema | 32 faixas + energia do foco |
| **Equalizador** | barras verticais espelhadas crescendo de uma linha de luz quente, mais altas no centro (graves), com brilho | 32 faixas + energia do foco |
| **Gravitacional** | círculo luminoso que respira; a cada batida do foco nasce um anel grande que **cai para dentro** até o círculo e some (~1,1 s, até 6 anéis) | batidas e energia do foco |

- Espectro: 32 faixas em escala logarítmica de 40 Hz a 12 kHz, suavizadas (sobem rápido, descem em ~0,2 s). Arquivos: `src/engines/graphics/bass-visualizer.ts`, `analysis.ts` (`logBands`).
- Camada 4 (decorativos), somado como luz, **atenuado na faixa da letra**.
- Painel: "Bass: ligado/desligado" + seletor **Estilo do bass**; cada tema traz o seu (Órbita = gravitacional, Atmosfera e Elegante = ondas, Imersivo = equalizador, Cinematográfico e Minimalista = linha).
- Conferência: 7 testes novos (330 no total) — faixas logarítmicas, anéis só na batida, anel cai para dentro, estilos e rota. Os três estilos desenhados num Chrome real com espectro simulado, sem erro.
- Observação: no Órbita o círculo gravitacional fica no meio, atrás da letra (atenuado). Se atrapalhar a leitura, a altura é ajustável no tema (`audio.bass.y`).
- **Teste do operador (01/12):** o gravitacional na altura padrão do bass (0,2) ficava cortado embaixo ("ficou um pouco pra baixo"). Agora ele sobe até caber os anéis (mínimo 0,36 da altura); os outros estilos continuam na altura escolhida. **Etapa B aprovada** ("perfeito").
- **Descoberta do operador (01/12) e melhoria:** no equalizador dá para "ler" os instrumentos — bateria (bumbo) no meio, baixo dos lados do meio, guitarra nas pontas — porque cada barra é uma faixa de frequência (graves no centro, agudos nas pontas). Melhoria pedida: a **região do instrumento do foco fica mais brilhante e mais clara**, o resto mais suave (equalizador e ondas). Nas ondas, cada ponto da linha passou a mostrar a sua faixa com mais contraste (fios menos misturados), para a mesma leitura. Conferido num Chrome real (foco bateria × guitarra no equalizador; baixo × guitarra nas ondas).

## Etapa C — gestão dos temas (9.4), implementada em 01/12

Decisão: pré-visualização **dentro do painel** (recomendada; o telão não muda) — operador: "pode seguir".

| Pedido (9.4) | Como ficou |
|---|---|
| Criar tema | "Novo": parte do tema aberto, com id e nome novos; salvar nunca sobrescreve outro tema (id repetido ganha sufixo) |
| Editar tema | editor de texto (JSON) com **validação ao vivo**: erros por campo, "Salvar" só com tudo certo; a revisão (`version`) sobe sozinha; se o tema editado está no telão, muda na hora |
| Duplicar | cria "Nome (cópia)" com id `<id>-copia` (`-2`, `-3`…) |
| Excluir | só temas do operador (com confirmação); fábrica e modificados protegidos |
| Importar | arquivo `.json` (até 32 KB), validado; id repetido ganha `-importado` |
| Exportar | baixa o tema como `<id>.json` |
| Restaurar configuração original | editar um tema de fábrica grava a versão "modificada" em `config/temas/` (o original em `themes/temas/` nunca muda); "Restaurar original" apaga a modificada |
| Pré-visualizar | quadro animado no painel com o fundo, as cores e a fonte do tema e uma letra de exemplo, atualizado a cada edição válida |

- Onde: card Controles → **"Gerenciar temas…"** abre a janela de gestão. Lista com a origem de cada tema (fábrica, modificado, seu) e qual está no telão.
- Arquivos: `src/server/theme-store.ts` (gravação atômica; o id vira o nome do arquivo e só aceita minúsculas, números e hífen), rotas `theme/get|save|import|duplicate|delete|restore` em `app.ts`, janela em `src/dashboard/*`. Os temas do operador ficam em `config/temas/` (não são segredo; podem ir para o git).
- Conferência: 9 testes novos (342 no total) — duplicar, editar fábrica sem tocar no original, restaurar, excluir protegido, importar sem sobrescrever, inválido não grava, sobrevive a reiniciar, rotas (inclusive tema no telão atualizado sem reiniciar e erros voltando ao painel). **Servidor real + Chrome:** janela aberta, erro de validação mostrado ("colors.text: precisa ser uma cor") com "Salvar" bloqueado, duplicar funcionando. Corrigido no caminho: controles deslizantes do áudio passavam da borda do card.

## Critérios de aprovação (prompt)

| Critério | Situação |
|---|---|
| Biblioteca funcional | 6 temas + os do operador |
| Temas independentes | motores não conhecem temas (`resolveTheme`) |
| Importação e exportação | sim (etapa C) |
| Validação de configurações | sim, por campo, ao vivo no editor |
| Troca sem reinicialização | sim, com transição |
| Compatibilidade entre os motores | tipografia, animação, gráfico e áudio recebem os parâmetros do tema |

**Teste do operador (01/12):** alterar, duplicar e criar temas funcionaram — etapa C aprovada. Pedido: poder alterar o bass do tema sem mexer no texto.

**Melhoria (01/12):** na janela de gestão, o grupo **"Bass do tema"** com estilo, cor, altura e foco — os controles escrevem no texto do tema (e o texto atualiza os controles). A pré-visualização agora mostra o **bass reagindo a uma música simulada** (bumbo a 120 BPM), então dá para ver o estilo antes de salvar. Conferido com servidor real + Chrome (equalizador laranja a 25%, texto do tema atualizado, sem erros). É um primeiro pedaço do editor visual (Fase 7).

**Novo estilo de bass (01/12): "cardíaco"**, pedido do operador ("aquelas ondas que a máquina detecta nos batimentos do coração"). É um monitor de batimentos:
- um cursor varre a tela da esquerda para a direita a cada 3 s;
- cada batida do foco desenha um complexo **P-QRS-T**: onda P pequena, pico R, descidas Q e S, onda T;
- o rastro apaga atrás do cursor, e uma faixa escura logo à frente dele faz o papel do "apagador", como nos monitores de verdade;
- a altura do pico acompanha a força da batida, e há um intervalo mínimo de 0,25 s entre batidas (período refratário) para os picos não se encavalarem.

*Caminhos considerados:*
- Traço rolando continuamente para a esquerda, como um gráfico. Descartado: tem menos cara de monitor e a letra "anda" junto.
- Pico desenhado só no centro. Descartado: perde o rastro, que é o que dá a leitura do ritmo.

*Técnica:* nas subidas íngremes do pico, a distância até o traço é medida pela faixa vertical que ele ocupa em cada coluna de pixels. A primeira versão, que corrigia pela inclinação, deixava um "fantasma" vertical abaixo dos picos.

Conferido no Chrome (pré-visualização da janela de temas, verde a 30%). A forma da onda tem uma cópia em TypeScript (`ecgWave`), coberta por testes.
