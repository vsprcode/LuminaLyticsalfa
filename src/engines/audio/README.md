# Áudio reativo

A projeção captura a fonte de áudio selecionada pelo operador. O motor mede energia por faixa de frequência, estima batidas e calcula a intensidade dos efeitos visuais. A captura é opcional. Os slides continuam sob controle do operador no Holyrics.

- [Captura e seleção de dispositivo](capture.ts)
- [Análise espectral](analysis.ts) e [detecção de batidas](beats.ts)
- [Cálculo das reações](reactions.ts) e [integração com a projeção](../../renderer/audio-reactor.ts)
