# Lumina Lyrics · Relatório de roadmap

**6 de dezembro de 2026.** O próximo marco recomendado é um ensaio completo no computador da igreja. O Lumina já acompanha o slide do Holyrics e projeta a letra com animação. A evidência em aberto é se o operador consegue manter a projeção legível, sincronizada e recuperável durante um culto inteiro, com o projetor e a entrada de áudio reais. [Objetivos e arquitetura](arquitetura.md) · [Histórico das nove fases](../ROADMAP.md)

## Situação por objetivo

| Objetivo | Evidência disponível | O que falta comprovar |
|---|---|---|
| Acompanhar o repertório do Holyrics (fase 1) | Trocas, refrão repetido e reconexão testados com Holyrics 2.30.0. O registro aponta cerca de 55 ms de latência mediana. | Explicar os picos, filmar a troca até o projetor e ensaiar slides vazios nas extremidades. [Integração](integracao-holyrics.md) · [Medições](desempenho.md) |
| Projetar letras legíveis com movimento e áudio (fases 2–5) | Composição tipográfica, animação, fundos e reação à entrada de áudio implementados. A qualidade gráfica se adapta à carga. | Medir 60 FPS no equipamento-alvo e conferir estrofe longa, contraste, silêncio e batida a partir do fundo da sala. [Roadmap](../ROADMAP.md) |
| Dar controle visual ao operador (fases 6–7) | Há editor com prévia, temas, controles ao vivo e painel de diagnóstico. O Storybook reúne exemplos isolados. | Observar se o operador distingue ocultar a letra, escurecer a saída e devolver o telão ao Holyrics, inclusive sob pressão. [Revisão do painel](revisao-design.md) · [Catálogo](storybook.md) |
| Funcionar offline no Windows (fase 8) | O operador registrou instalação, atualização sobre a versão anterior e funcionamento offline. | Repetir o ciclo no PC da igreja com monitor secundário, perda de cabo, áudio e janela coberta. [Registro do desktop](phases/phase-08.md) |
| Estabilidade e novos temas (fase 9) | O tema Tinta neon exercita o motor de tinta. Há correções para problemas na combinação de textura, captura de som e GPU. | Validar a imagem no telão físico com som do PC, entregar as nove artes restantes e a seleção de imagem local. [Decisão sobre tinta reativa](decisions/fundo-tinta-reativo.md) |

## Sequência proposta

As prioridades e os responsáveis abaixo são propostas para planejamento. A sequência depende de evidência de uso e da disponibilidade do equipamento.

| Ordem | Entrega e responsável sugerido | Critério de aceite |
|---|---|---|
| 1 · Preparar o ensaio | Desenvolvimento prepara uma sequência com refrão repetido, estrofe longa, slides vazios, versículo e perda de conexão. Operação registra versão, GPU, projetor, resolução e fonte de áudio. | A sequência pode ser repetida com a mesma configuração. Há um roteiro para voltar ao Holyrics, logs exportáveis e métricas zeradas antes da medição. |
| 2 · Qualificar a projeção | Operação executa o roteiro offline no Windows durante um ensaio completo. Desenvolvimento compara vídeo e métricas. | Registrar duração, amostra, mediana, P95 e pior troca. Comparar com as metas documentadas de 100 ms e 60 FPS. Registrar efeitos ativos, qualidade e ocorrência de tela presa ou letra atrasada. Repetir os trechos que excederem as metas. |
| 3 · Fechar lacunas de operação | Com base nas observações, priorizar as falhas que afetam a saída pública. Proposta de UX: exibir junto à prévia a causa de uma tela preta e a ação de recuperação correspondente. | O operador consegue distinguir F10 no Holyrics, tela preta local e telão devolvido. Em cada cenário, recupera a saída correta sem perder o slide. Representar os estados aprovados no Storybook e testar com o simulador. |
| 4 · Liberar novos temas por lote | Design entrega as artes. Desenvolvimento valida importação local, persistência e reserva visual. Operação aprova cada lote no hardware qualificado. | Imagem válida reaparece após reinício, entrada inválida gera retorno legível e o último tema utilizável continua disponível. Testar silêncio, batida, captura do som do PC e troca de tema. Substituir o catálogo de fábrica após aprovação dos dez temas. |
| 5 · Preparar distribuição | Desenvolvimento repete execução prolongada, verifica os testes de tempo intermitentes, revisa acesso pela rede e gera o instalador. | Instalação limpa e atualização offline reproduzidas no Windows. Temas e preferências preservados. Pela rede local, apenas a projeção autorizada fica acessível. Guardar versão, logs e resultado do ensaio junto ao relatório da versão. |

## Decisão após o primeiro ensaio

Se a projeção perder letras ou atrasar trocas, concentrar o ciclo seguinte em sincronização, qualidade e recuperação. Se atingir as metas e o principal problema observado for encontrar comandos, priorizar o item 3. O catálogo de tinta pode avançar em criação de arte enquanto a equipe valida o equipamento. A publicação dos novos temas depende do resultado da fase gráfica. [Testes existentes](testes.md) · [Limites de acesso](seguranca.md)
