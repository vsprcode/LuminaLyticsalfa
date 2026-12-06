# Fase 7 — Painel de controle e editor visual

Autorizada pelo operador em 01/12/2026. Seção 10 do prompt mestre.

## Plano em etapas (aprovado em 01/12)

| Etapa | Conteúdo | Estado |
|---|---|---|
| A | Modo de emergência (10.6) e controles rápidos (10.5) | EM TESTES |
| B | Dashboard completo (10.1): prévia da apresentação, latência, histórico de eventos, dispositivo de saída | EM TESTES |
| C | Editor visual de temas (10.3), com prévia na hora (10.4) | EM TESTES |
| D | Gerenciamento de animações (10.2) | EM TESTES |

**Ordem:** a etapa A vem primeiro porque protege o culto ao vivo. Começar pelo editor de temas, a parte mais visual, foi descartado.

**Antes das etapas C e D:** rever a licença do GSAP ("No Charge", do Webflow) para o editor visual de animações. O risco já está registrado no ROADMAP.

## Etapa A — Ao vivo (01/12)

**Grupo "Ao vivo"** no topo do card Controles, acima de Tema e Fundo:

| Botão | Telão |
|---|---|
| 🚨 Emergência | Fundo preto e letra branca em fonte simples, sem composição tipográfica, sem animação e sem efeitos. O motor gráfico para. |
| Pausar efeitos | Fundo, partículas e bass congelados no quadro atual; a letra entra e sai sem animação. Ao voltar, os relógios seguem de onde pararam. |
| Áudio reativo | Atalho do botão que já existe; os dois mostram o mesmo estado. |
| Ocultar letra | Some só a letra (fade de 250 ms); o fundo continua. |
| Tela preta | Tudo preto (fade de 450 ms); vale mais que os outros. |
| Voltar ao Holyrics / Voltar ao motor | Desliga a ponte: o Holyrics fica com o telão, inclusive nas músicas, e o motor fica em espera, apagado por baixo. O mesmo botão vira **"Voltar ao motor"** e desfaz (religa a ponte); o botão da ponte também desfaz. |
| Abrir telão | Abre a janela de projeção. |

Uma **faixa no topo do painel** (vermelha para emergência, tela preta e letra oculta; azul para os demais) avisa o que está ligado, para nada ficar esquecido.

**Independência dos efeitos (10.6):**
- Emergência, tela preta, letra oculta e espera são classes CSS no palco: um preto por cima e a letra branca simples.
- Nada disso depende do WebGL nem do GSAP; o motor gráfico só é parado.
- As chamadas ao fundo ficam num `try`: uma falha nele não impede o resto.

**Sem salvar em arquivo:** o estado fica na memória do servidor. A janela do telão recarregada recebe o estado de novo, mas reiniciar o servidor volta tudo ao normal. Começar um culto com a tela preta "esquecida" seria pior que clicar de novo.

### Espera do fundo (problema relatado pelo operador)

**Problema:** com Esc no Holyrics, a ponte devolvia o telão, mas o fundo do motor continuava no telão. O Holyrics, sem nada no ar e sem papel de parede, não cobria o motor.

**Ideia do operador:** ao devolver o controle ao Holyrics, o botão do fundo desativa sozinho; ao lançar a música, o motor puxa o controle e ativa de novo.

**Implementado:**
- Com a ponte ligada, sempre que o telão está com o Holyrics, o motor entra **em espera**. Isso cobre Esc, versículo, aviso e o intervalo entre músicas, e só acontece depois que o Holyrics foi de fato mostrado, então os 500 ms entre músicas não apagam nada à toa.
- Em espera, o motor escurece até o preto e **para de desenhar**, sem gastar a placa de vídeo.
- O botão aparece **"Fundo animado: em espera"**, com aparência de desligado (borda tracejada). Quando a música entra, sai da espera na hora, junto com a letra.
- A escolha do operador continua guardada por baixo: clicar no botão em espera desliga de vez, e aí o fundo não volta sozinho.
- Com a ponte desligada, o motor nunca entra em espera sozinho, porque a operação é manual.

**Caminhos descartados:**
- **Desligar o botão de verdade:** apagaria a preferência guardada do operador, e religar recria o motor gráfico (tranco no começo da música).
- **Deixar a janela do motor transparente:** um navegador em tela cheia não fica transparente.

**Outros caminhos descartados (etapa A):**
- **Atalho de teclado para a emergência:** o Esc já limpa o slide no Holyrics, e as outras teclas têm função no navegador. Um atalho apertado sem querer no culto é um risco.
- **Emergência automática por queda de FPS:** o visual mudaria sozinho no meio de uma música.
- **Usar o F10 do Holyrics como tela preta:** depende do Holyrics; a do motor funciona mesmo com ele travado.

**Testes:** 9 novos em `tests/operation.test.ts`:
- os quatro botões;
- pedido inválido recusado;
- o estado não fica salvo;
- espera com Esc e volta com a música;
- sem espera com a ponte desligada;
- "Voltar ao Holyrics";
- estrutura do telão e do painel.

Total: 355.

**Conferido no Chrome**, com o servidor no simulador:
- normal, emergência, letra oculta e tela preta;
- espera depois de "Encerrar apresentação" (o Esc do simulador), com o botão "em espera";
- volta automática com a próxima música;
- faixa e grupo no painel;
- sem erros.

**Pendente (operador):** testar com o Holyrics real o Esc, versículo e a volta da música, e os botões no telão.

**Teste do operador (01/12):** clicou em "Voltar ao Holyrics", abriu uma música e ela continuou no Holyrics, o que era o esperado. Só que **não havia como desfazer pelo mesmo botão**: era preciso religar a ponte, mais abaixo no card. **Corrigido:** o botão agora alterna entre "Voltar ao Holyrics" e "Voltar ao motor", e a faixa e o texto de ajuda dizem como desfazer.

## Etapa B — Dashboard completo (01/12)

Autorizada pelo operador ("manda ver"), incluindo o histórico em arquivo por 14 dias.

**1. Resumo no topo.** O título passa a ser "Painel do operador". Seis indicadores ficam sempre visíveis, cada um com bolinha verde, amarela, vermelha, azul ou cinza:
- **Holyrics:** conectado e tempo de resposta.
- **Telão:** motor, Holyrics/em espera, tela preta, fora da tela cheia, janela oculta ou fechada.
- **Tema** ativo.
- **Áudio:** capturando, com BPM, ou "clique no telão".
- **FPS** do fundo.
- **Latência:** tempo interno, último valor e P95, julgados pela mesma régua do cartão Desempenho.

**2. Prévia com o motor real (10.4).** A prévia do painel usa o mesmo `BackgroundEngine` do telão, em qualidade baixa e com no máximo 30 quadros por segundo (opção nova `maxFps`). Ela para sozinha com a aba oculta, porque o motor já parava. O botão **"Prévia leve"** volta ao gradiente parado (`?lite=1`), e a escolha fica salva no navegador.
- *Descartado:* espelhar a imagem do telão, que pesa mais e atrasa.

**3. Dispositivo de saída.** A janela de projeção informa:
- tamanho da janela e da tela (em pixels reais);
- tela cheia (também pelo F11);
- taxa de atualização;
- se está visível.

O painel mostra esses dados no cartão Projeção e avisa quando a janela não está em tela cheia, está oculta, a tela fica abaixo de 50 Hz ou há mais de uma janela de projeção aberta. Ficar oculta e sair da tela cheia também entram no histórico.

*Hz:* com o motor pesado, o navegador entrega menos quadros do que a tela suporta (no teste em software, deu "30 Hz"). Por isso fica o **maior** valor medido, arredondado para as taxas comuns, e a medida se repete a cada 20 s.

**4. Histórico.**
- **Filtros:** Tudo, Telão, Holyrics, Áudio, Avisos e erros.
- **"Exportar histórico"**, em texto.
- **Arquivo** em `logs/AAAA-MM-DD.log`, um por dia (data local), guardando os **últimos 14 dias**. Só são apagados arquivos com esse formato de nome, nunca outros arquivos da pasta.
- Grava info, aviso e erro; os detalhes de cada comando (debug) ficam só na memória.
- O token é mascarado antes de chegar ao arquivo; há teste para isso.
- Se não der para gravar (disco cheio, sem permissão), aparece um aviso no terminal e o motor segue sem arquivo.
- A pasta `logs/` já estava no `.gitignore`.
- *Alternativa descartada pelo operador:* manter o histórico só na memória.

**5. Ordem dos cartões.**
- Primeiro, o uso ao vivo: Controles, Projeção (com a prévia) e Apresentação.
- Depois, o técnico: Texto, Conexão, Desempenho e Histórico.
- Simulação e Gatilho ficam no grupo recolhido **"Avançado"**, que abre sozinho quando a simulação está ativa.
- Nenhum controle foi removido.

**Arquivos novos:** `src/server/log-file.ts` e `tests/dashboard-b.test.ts` (11 testes). Total: 366.

**Conferido no Chrome** com o servidor no simulador: resumo (Simulador conectado, Telão: motor, Tema: Órbita, FPS, Latência), dispositivo de saída, prévia com o fundo animado real, prévia leve, filtro do histórico, arquivo `logs/` gravando e o grupo Avançado. Sem erros.

**Pendente (operador):** usar o painel novo com o Holyrics real. Conferir:
- o Hz informado pelo monitor do telão;
- se a prévia real pesa no PC (se pesar, ligar a prévia leve);
- o arquivo em `logs/` depois de um uso.

**Pedido do operador (01/12):** os cartões estavam compridos demais.
- **Tema** e **Fundo do telão** viraram seletores recolhidos: um botão mostra a escolha atual ("Tema: Elegante ▾" / "Fundo do telão: o do tema (Poeira dourada)"), abre a grade de miniaturas e fecha sozinho ao escolher.
- Os cartões deixaram de esticar até a altura do mais alto (`align-items: start` na grade).
- Na terceira coluna do topo ficam **Conexão com o Holyrics** e, logo abaixo, **Apresentação**, empilhadas (pedido do operador, 01/12).
- **Linha de cima** (pedido do operador, com a tela maximizada a quarta coluna ficava vazia): Controles fica à esquerda com largura fixa (até 460 px); Projeção e Conexão + Apresentação esticam até o canto direito. Abaixo de 1300 px de largura, volta ao arranjo automático.
- **Controles inteiro na tela sem rolar** (pedido do operador; conferido a 1904×943, a área útil do Chrome maximizado em 1080p):
  - Controles ficou mais largo, com duas colunas internas: Ao vivo, Tema, Fundo e os botões gerais à esquerda; Áudio à direita.
  - Projeção ficou menor.
  - Os três cartões do topo terminam alinhados embaixo; Apresentação estica para acompanhar.
  - O texto de ajuda do topo do Controles virou dica ao passar o mouse no título.
  - Abaixo de 1500 px de largura, tudo volta a uma coluna por cartão.

**Ponte "não funcionando" (teste do operador, 01/12, 18:24).** O histórico em `logs/` mostrou o que aconteceu:
- às 18:23:29 a janela do telão desconectou e não abriu de novo;
- a cada música, a ponte decidiu "Telão: Holyrics (nenhuma janela de projeção do motor aberta)".

É a proteção da ponte: sem janela do motor, esconder o Holyrics deixaria o projetor vazio.

**Melhorias:**
- Ligada e sem janela aberta, o botão diz **"Ponte ligada — esperando a janela do telão"** (amarelo) e explica o que fazer. O resumo mostra "janela fechada — ponte esperando".
- Em espera, a janela do motor fica **coberta pelo Holyrics**, e o Chrome no Windows a considera "oculta". Isso não é mais tratado como alarme: no resumo aparece "Holyrics (motor em espera)", e no histórico é só informação.
- *Descartado:* exigir uma janela **visível** para a ponte agir. Na igreja, a janela do motor fica coberta pela saída do Holyrics fora das músicas, e o Chrome a marcaria como oculta. A ponte nunca mais esconderia o Holyrics.

**Para a Fase 8 (registrado no ROADMAP):** o app abre o telão sozinho no monitor do projetor e captura o som sem o clique.

Testes: +2 (total 368).

## Licença do GSAP (revista em 01/12, antes da etapa C)

A licença "No Charge" do GSAP (Webflow) proíbe usá-lo em ferramentas que permitem criar animações visuais sem código e que concorram com os recursos de criação visual de animações do Webflow. A própria página diz que ferramentas visuais que não concorrem diretamente com o Webflow são bem-vindas.

**Leitura (não é parecer jurídico):**
- **Etapa C:** sem risco. Cores, fontes, fundo, luz e partículas não passam pelo GSAP.
- **Etapa D:** risco baixo, desde que o editor seja de **escolher entre animações prontas** e ajustar velocidade e intensidade. **Não** faremos editor de linha do tempo ou quadro a quadro.
- O motor é um projetor de letras para igreja, não um construtor de sites.
- **Se um dia o motor for vendido ou distribuído:** reavaliar. O GSAP está isolado em `src/renderer/lyric-stage.ts` e pode ser trocado pela animação nativa do navegador (Web Animations API).

## Etapa C — Editor visual de temas (01/12)

Autorizada pelo operador ("manda ver").

**Janela "Gerenciar temas":**
- **Lista** à esquerda.
- **Editor em abas** no meio: Cores, Letra, Fundo, Luz, Partículas, Animação, Áudio. São 66 controles: seletores de cor, controles deslizantes com o valor ao lado, listas e caixas de marcar.
- **Prévia grande** à direita, com o botão **"Reanimar"**.
- O **texto do tema** foi para o grupo recolhido "Avançado (texto do tema)".
- Os antigos controles do bass ficaram na aba Áudio.

**Como funciona:**
- **O rascunho é o texto do tema.** Cada controle escreve nele, e o texto passa pela mesma validação de antes; o texto e os controles sempre concordam.
- **O telão só muda com "Aplicar no telão".** Dá para editar no meio do culto sem risco.
- **↺** em cada controle:
  - nos ajustes do fundo (luz, partículas, superfície, destaque), apaga o ajuste e volta ao valor do **fundo de partida**;
  - nos demais campos, volta ao padrão do tema.
  - Ajustes próprios do tema aparecem com um ponto azul (•) no nome.
- **Valores mostrados:** os efetivos (fundo de partida + ajustes). O controle que está sendo arrastado não é sobrescrito.

**Lista única de campos** em `src/engines/themes/fields.ts` (aba, caminho no JSON, faixa, passo, formato). Os testes conferem, para **cada** controle:
- que mínimo, meio e máximo são aceitos e chegam ao motor sem corte;
- que um valor fora da faixa é recusado pela validação (campos do tema) ou cortado pelo motor (ajustes do fundo);
- que toda opção das listas é aceita.

O controle nunca deixa escolher um valor que o tema recusa.

**Prévia (10.4):**
- O fundo usa o mesmo `BackgroundEngine` do telão.
- A letra usa o mesmo `LyricStage` do telão: fonte, cor, peso, tamanho, espaçamento, quebra, layouts e animação de entrada e saída do tema, com os tempos de `config/default.json` (enviados no status como `baseAnimation`).
- A letra só reanima quando a letra ou a animação mudam (arrastar uma cor não fica repetindo a entrada). O "Reanimar" alterna entre duas estrofes, para mostrar a saída também.
- O bass continua com a música simulada.

**Animação:** só **escolher** entre as animações prontas, com nomes em português ("Subindo", "Aproximando", "Saindo do desfoque"…), mais velocidade e intensidade. Não há editor de linha do tempo (ver a licença do GSAP).

**Descartado:** usar um iframe do telão como prévia. Ele mostraria o tema aplicado, não o rascunho.

**Arquivos novos:** `src/engines/themes/fields.ts`, `src/dashboard/theme-editor.ts`, `tests/theme-fields.test.ts` (10 testes). Total: 378.

**Conferido no Chrome** (1904×943, com o simulador). Editei a cor da letra, a fonte serifada e o tamanho, a luz radial (força e cor laranja), as partículas (ligadas, quantidade 2,5) e a entrada "Aproximando". Tudo foi gravado no texto, sem erro de validação, e a prévia mudou na hora; o ↺ voltou a luz radial ao valor do fundo.
- *Corrigido durante o teste:* todas as abas apareciam juntas, porque a regra de layout do painel passava por cima do "escondido".

**Pendente (operador):** usar o editor e conferir no telão real depois de "Aplicar".

## Etapa D — Gerenciamento de animações (01/12)

Autorizada pelo operador ("pode, depois de pronto vou analisar").

**Cartão "Animações"**, embaixo da Projeção, na mesma coluna. O topo continua cabendo na tela sem rolar (conferido a 1904×943).
- **Animação da letra:** "Usar a do tema" (padrão), "Automática" ou uma das 10 prontas, que vale **por cima do tema**.
- **Velocidade** e **intensidade:** multiplicadores sobre o tema (0,5–2× e 0–2×), cada um com ↺.
- **Troca automática:** **a cada verso** (como antes) ou **a cada música**. Nesse modo, o servidor sorteia uma animação quando a música muda e mantém a mesma até ela acabar, sem repetir a da música anterior.
- **Animações no sorteio:** lista com caixas de marcar (pelo menos uma marcada) e **▶**, que mostra a animação **só na prévia do painel**; o telão não muda.
- **Letra animada: ligada/desligada.** Desligada, a letra só aparece e some, sem movimento e sem saída animada.
- **Evitar efeitos pesados:** troca "Saindo do desfoque" e "Letras se juntando" por "Aparecendo", "Desfocando" por "Esmaecendo", e tira as pesadas do sorteio. É para PC mais fraco.
- Um resumo diz o que vai para o telão. As escolhas valem a partir da próxima letra.

**Por dentro:**
- As escolhas ficam em `display.animationControl` no `config/local.json`. Trocar de tema não apaga.
- O servidor aplica as escolhas em cada letra enviada (`applyAnimationControl`, função pura em `motion/presets.ts`). A rotação a cada verso continua no telão, agora com a lista escolhida (`autoPool`).
- **Licença do GSAP:** só escolher entre animações prontas e ajustar parâmetros, sem linha do tempo.

**Descartado:**
- Colocar esses controles no cartão Controles: ele não caberia mais na tela.
- Mudar a animação pelo editor de temas no dia a dia: é lento para usar ao vivo.

**Testes:** 9 novos (`tests/animation-control.test.ts`). Total: 392.

**Conferido no Chrome**, com o simulador: troca a cada música, velocidade 1,3×, tirar uma animação do sorteio, ▶ na prévia e as pesadas desativadas com "Evitar efeitos pesados". Sem erros.
- *Ajustado durante o teste:* o cartão empurrava o topo para fora da tela. Ficou compactado (três controles numa linha, valor ao lado do nome, texto de ajuda da prévia virou dica ao passar o mouse).

**Pendente (operador):** analisar e testar no telão real.

## Fechamento (01/12)

Todos os critérios de aprovação da seção 10 têm entrega:

| Critério | Entrega |
|---|---|
| Dashboard funcional | Etapa B |
| Editor de temas | Etapa C |
| Preview em tempo real | Etapas B e C |
| Controles operacionais | Etapa A |
| Configurações persistentes | Sim (os controles "Ao vivo" ficam só na memória, de propósito) |
| Modo de emergência | Etapa A |
| Interface intuitiva | Ajustes do operador no layout |

Fase **EM TESTES**. Pendente: validação com o Holyrics real e no PC da igreja.
