# Arquitetura do Lumina Lyrics

## Objetivos e limites do produto

O operador conduz o repertório e a passagem de slides pelo Holyrics. O Lumina lê o verso selecionado e cuida da composição, do movimento e da projeção. As prioridades são manter a letra legível, acompanhar trocas rápidas e permitir que o operador escureça o telão ou devolva a saída ao Holyrics durante o culto. O simulador reproduz esse fluxo para ensaio e desenvolvimento.

## Componentes e fluxo

```mermaid
flowchart LR
  H["Holyrics · API Server"] -->|slide atual| A["Adaptador HTTP"]
  S["Simulador local"] -->|slide de exemplo| A
  A --> C["Controlador da apresentação"]
  C --> W["Servidor Node.js"]
  P["Painel do operador"] -->|comandos HTTP| W
  W -->|estado via WebSocket| P
  W -->|slide e tema via WebSocket| R["Janela de projeção"]
  R -->|confirmações e métricas| W
  M["Entrada de áudio"] --> R
  W -->|ponte opcional| H
  W --- D["Configuração, temas e logs locais"]
```

A versão de terminal serve as páginas no navegador. No desktop, o processo principal do Electron inicia o mesmo servidor e cria janelas para o painel e o telão. O preload oferece ao painel operações nativas específicas, como a escolha do monitor. O renderer também atende à prévia do operador. A prévia usa o papel de projeção com a opção `preview=1` e fica fora da contagem de telões ativos. [Inicialização compartilhada](../src/server/bootstrap.ts) · [Desktop](../src/desktop/main.ts) · [Contrato do preload](../src/shared/desktop-api.ts)

| Área | Responsabilidade e código |
|---|---|
| Integração | Consulta sequencial, normalização da resposta, permissões e ponte do telão. [Holyrics](../src/integrations/holyrics/) · [Simulador](../src/integrations/simulator/) |
| Domínio | Classificação do slide, preservação das palavras, estado, métricas e emissão de comandos. [Núcleo](../src/core/) |
| Comunicação | Servidor HTTP, WebSocket, serviços de configuração, gestão de temas e logs. [Servidor](../src/server/) · [Tipos das mensagens](../src/shared/protocol.ts) |
| Operação | Painel e editor em TypeScript e HTML. A interface usa Tailwind CSS, variantes de componentes com Class Variance Authority, tipografia DM Sans e ícones Lucide locais. [Painel](../src/dashboard/) |
| Projeção | Ajuste da letra à tela, execução das animações com GSAP, reação ao áudio. [Renderer](../src/renderer/) |
| Motores visuais | Funções de composição tipográfica, planos de movimento, gráficos WebGL2 com reserva CSS, análise Web Audio e aplicação de temas. [Motores](../src/engines/) |
| Ferramentas | Vite compila as páginas. Vitest executa os testes, Electron Builder gera o instalador NSIS. [Scripts e dependências](../package.json) |

## Fluxo de uma troca de slide

1. O adaptador consulta `GetCurrentPresentation` e agenda a próxima consulta após a conclusão do ciclo. O intervalo padrão é de 50 ms. As teclas F8, F9 e F10 são consultadas a cada dois ciclos e ao receber um gatilho.
2. Para apresentações de texto, o adaptador solicita `include_slides=true` ao detectar mudança, na primeira leitura ou na revalidação periódica. Ele localiza o slide pelo número e usa a resposta mais recente.
3. A máquina de estados interpreta o slide e os modificadores. Uma decisão indica `text`, `clear` ou `black`. A normalização preserva as palavras enquanto trata quebras e marcações conhecidas.
4. O controlador distribui a nova decisão em um comando numerado. A projeção descarta comandos atrasados, ajusta a composição ao espaço disponível e apresenta o verso com o movimento e o fundo escolhidos.
5. A projeção envia uma confirmação com os tempos de recebimento, renderização e primeiro quadro. O painel apresenta as medições da sessão.

## Máquina de estados

| Estado | Quando |
|---|---|
| `DISCONNECTED` | Operador não conectou / desconectou |
| `CONNECTING` | Conectado, aguardando a 1ª resposta válida |
| `CONNECTED` | Resposta válida, nenhuma apresentação ativa ainda nesta sessão (`data: null`) |
| `PRESENTING` | Apresentação de texto com slide `default` (inclui slide vazio legítimo) |
| `TEXT_HIDDEN` | F9 (tela vazia), F8 (papel de parede), `slide_type` `blank`/`wallpaper`/`final_slide`, ou item sem texto (imagem, áudio…) |
| `BLACK_SCREEN` | F10 ou `slide_type: black` (F10 tem prioridade sobre tudo) |
| `PRESENTATION_ENDED` | `data: null` depois de ter havido apresentação |
| `UNKNOWN` | `slide_type` não documentado, ou texto do slide indisponível (ex.: versículo) |
| `ERROR` | `failureThreshold` (3) falhas consecutivas: rede, timeout, HTTP, JSON inválido, formato inesperado, token recusado |

Durante uma falha transitória, o motor mantém a última decisão. Ao passar `staleClearMs` sem resposta válida (6 s por padrão), retira a letra. A janela de projeção possui seu próprio temporizador para limpar a tela se perder contato com o servidor local. [Máquina de estados](../src/core/state-machine.ts) · [Vigia da projeção](../src/renderer/main.ts)

## Interfaces e dados

O painel envia comandos JSON por `POST /control/*`. As rotas locais `GET /local/status` e `GET /local/metrics` fornecem diagnóstico. `/ws` distribui a última decisão para clientes novos e recebe as confirmações de renderização. Cada comando possui `bootId` e `seq`, permitindo distinguir uma reinicialização de uma mensagem atrasada. Os tipos `ServerMessage` e `ClientMessage` definem as mensagens que cada lado pode emitir. [Rotas e controles](../src/server/app.ts) · [Protocolo](../src/shared/protocol.ts)

Os padrões vêm de `config/default.json`, complementados pela configuração local. No terminal os dados ficam no projeto. No desktop Windows, ficam em `%APPDATA%\Lumina Lyrics`. O serviço de temas combina os arquivos de fábrica em `themes/temas/` com os do operador em `config/temas/`. Imagens e fontes são servidas localmente. O histórico usa arquivos diários em `logs/` com retenção de 14 dias. Ações imediatas como tela preta e emergência ficam na memória durante a sessão. [Configuração](../src/server/config.ts) · [Temas](../src/server/theme-store.ts) · [Histórico](../src/server/log-file.ts)

## Fronteiras de acesso

O serviço escuta no loopback por padrão. A projeção opcional pela rede local usa uma chave de sessão e um QR code gerado localmente. Controle e diagnóstico ficam restritos ao computador do operador. A integração consulta as músicas por leitura. A ponte opcional tem um cliente separado para alternar o campo `hide` da tela pública do Holyrics. [Segurança](seguranca.md) · [Decisão da ponte](decisions/ponte-holyrics.md)

## Como validar mudanças

Rode `npm run typecheck`, `npm test` e `npm run build`. Para conferir uma alteração visual, abra o painel e o telão com `npm start -- --sim`, avance e volte slides, troque o tema, acione a tela preta e restaure a projeção. Reconexão com o Holyrics, captura da mesa de som e desempenho no projetor exigem validação com o equipamento de destino. [Testes](testes.md) · [Validações em campo](../ROADMAP.md)
