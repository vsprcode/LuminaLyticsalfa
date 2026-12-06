# Catálogo de interface

Execute `npm ci` e `npm run storybook` na raiz do projeto. Abra o [catálogo local](http://127.0.0.1:6006). Para gerar uma cópia estática, execute `npm run build-storybook` e sirva a pasta `storybook-static/` por HTTP.

Em **Painel → Componentes**, use **Botão** para comparar as variantes principal e contornada, alterar o rótulo e simular o estado desabilitado. Use Tab para verificar o foco. As demais histórias cobrem controles ao vivo, estado da conexão, aviso ao operador, opções da prévia, campo de conexão, sensibilidade do áudio e navegação de slides. As interações usam dados locais ao exemplo e podem ser testadas durante uma apresentação.

## Adicionar um componente

1. Coloque o comportamento visual reutilizado pelo painel e pelo catálogo em [src/dashboard/ui](../src/dashboard/ui/). O [botão](../src/dashboard/ui/button.ts) fornece o estilo comum às ações principais, controles ao vivo e transporte.
2. Para elementos declarativos, use a marcação da página como fonte da história. Os exemplos existentes extraem o elemento pelo seletor, aplicam o estilo compartilhado e usam valores fictícios. Mantenha dados e eventos de demonstração dentro de cada história.
3. Crie um arquivo com extensão `.stories.ts` nessa pasta. Exponha propriedades editáveis em `args` e `argTypes`. Represente estados que afetam a operação, como seleção, perda de conexão e indisponibilidade.
4. Confira interação por teclado e legibilidade no catálogo. Execute `npm run typecheck` e `npm run build-storybook`. Confira também a ação no painel com o simulador para validar a comunicação com o telão.

A [configuração](../.storybook/main.ts) usa o adaptador HTML do Storybook com Vite. O catálogo carrega as mesmas folhas de estilo e fontes locais do painel. O código das histórias e os dados de exemplo ficam fora do ponto de entrada do aplicativo.
