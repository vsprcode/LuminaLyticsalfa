# Laboratório de gráficos reativos

Abra **Laboratório** no painel da branch experimental. Na fonte **Demonstração**, clique em **Iniciar** para gerar um espectro sintético silencioso. Para testar com som real, selecione microfone ou arquivo de áudio. O microfone requer HTTPS ou localhost e permissão do navegador. A análise roda no navegador.

Em **Reação ao som**, escolha gráfico, imagem ou letra. Ajuste o intervalo em Hz, o efeito e a intensidade. O medidor mostra a energia da faixa selecionada. Como ponto de partida, use 45–130 Hz para o pulso dos graves, 400–2.500 Hz para brilho ligado à voz e 3.000–10.000 Hz para movimentos mais leves. Essas faixas podem conter vários instrumentos ao mesmo tempo.

A composição guarda os ajustes no navegador. **Abrir telão** espelha a cena em outra janela da mesma origem, com formatos 16:9, quadrado e vertical. A análise depende da janela do editor permanecer ativa. O laboratório usa letra de teste editável e opera separado do fluxo de slides do Holyrics.

## Catálogo inicial de tipografia

As quatro famílias do Google Fonts são distribuídas junto com o build. DM Sans favorece leitura contínua. Barlow Condensed acomoda versos mais longos. Space Grotesk funciona como opção geométrica de uso geral. Orbitron serve para títulos e frases curtas. O próximo passo é separar fontes de letra e título por tema e avaliar acentos em português, quebras de linha e leitura a distância com os projetores reais.

## Evolução de motion

1. Separar ataque e retorno por camada. Os graves podem reagir rápido, enquanto o brilho da letra volta devagar. Adicionar limiar com histerese para evitar oscilações perto do silêncio.
2. Criar transições de entrada e saída ligadas à troca de verso. Usar GSAP para as transições no telão e Motion para feedback do editor, mantendo uma animação por propriedade.
3. Acrescentar guias de área segura e regras de composição por proporção, com um limite de movimento para preservar a leitura de versos longos.
4. Versionar composições para importar e exportar presets entre máquinas. Trazer do Vertex o histórico reversível e os keyframes por camada quando houver mais parâmetros para editar.

A referência do Vertex aparece na estrutura de documento, nas camadas e no catálogo de reações. O laboratório tem renderer DOM próprio e preview leve, com atualização de áudio limitada a 30 Hz.
