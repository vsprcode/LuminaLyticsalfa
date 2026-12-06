# Aplicativo desktop

O processo principal inicia o servidor local, abre o painel e posiciona a projeção no monitor escolhido. A comunicação nativa do painel passa pelo preload. Preferências, temas locais e histórico ficam na pasta de dados do usuário. No Windows, o token da integração recebe proteção do sistema via Electron.

- [Processo principal](main.ts) e [seleção de monitor](displays.ts)
- [Preload](preload.ts) e [interface disponível ao painel](../shared/desktop-api.ts)
- [Migração das preferências](data.ts)
- [Instalação e operação no Windows](../../docs/INSTALACAO.md)
