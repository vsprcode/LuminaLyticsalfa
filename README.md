# Lumina Lyrics

O Lumina Lyrics projeta letras animadas durante o louvor. O operador escolhe o repertório e avança os slides no Holyrics. O Lumina acompanha o slide atual, compõe a letra e a apresenta no projetor com o tema escolhido. O processamento acontece no computador da projeção e funciona offline depois da instalação.

## Experimente com o simulador

Com Node.js 22.18 ou superior e npm, execute na raiz do projeto:

```sh
npm ci
npm run build
npm start -- --sim
```

Abra o [painel do operador](http://127.0.0.1:4777/dashboard/) e o [telão](http://127.0.0.1:4777/renderer/). Na **Mesa de projeção**, clique em **Próximo** abaixo da prévia e acompanhe a mudança no telão. A área **Simulador** permite trocar de música. A tecla **F** alterna a tela cheia. O simulador inclui músicas de exemplo e cenários de falha. Para voltar ao terminal, use Ctrl+C.

## Durante a apresentação

- Na **Mesa de projeção**, acompanhe a prévia e os indicadores, oculte a letra, pause efeitos ou coloque o telão em preto. Em **Aparência**, escolha o tema e as animações ou abra o editor para experimentar alterações antes de aplicá-las.
- Em **Áudio**, a captura opcional anima elementos visuais a partir da entrada selecionada. A troca de verso acompanha o slide escolhido no Holyrics.
- Em **Conexão**, configure o Holyrics e a saída de projeção. A ponte opcional alterna a tela pública entre Lumina e Holyrics. Assim, o operador pode projetar letras pelo Lumina e continuar exibindo avisos, vídeos e versículos pelo Holyrics. [Funcionamento e recuperação da ponte](docs/decisions/ponte-holyrics.md)
- O aplicativo Windows abre painel e projeção em janelas separadas, lembra o monitor escolhido e armazena preferências no perfil do usuário. [Instalação no Windows](docs/INSTALACAO.md)

A área **Diagnóstico** reúne o texto recebido, os dados da apresentação, as métricas e o histórico de eventos.

## Projeção pelo celular

Para habilitar a saída pela rede local, defina `projection.lan` como `true` em `config/local.json` e reinicie o servidor. Na área **Conexão**, leia com o celular o QR code da projeção. O celular precisa estar no mesmo Wi-Fi do computador. Toque na tela para entrar em tela cheia. A chave do link muda quando o servidor reinicia e dá acesso à projeção durante a sessão.

## Como executar e verificar

| Comando | Finalidade |
|---|---|
| `npm run dev` | Servidor local e páginas em desenvolvimento com Vite |
| `npm run dev -- --sim` | Desenvolvimento com o simulador integrado |
| `npm start` | Servir a compilação existente em `dist/` |
| `npm run app` | Compilar e abrir o aplicativo Electron |
| `npm run dist` | Gerar o instalador Windows x64 com NSIS |
| `npm test` | Rodar a suíte Vitest |
| `npm run typecheck` | Conferir os tipos TypeScript |
| `npm run soak -- --minutes=10` | Exercitar o motor por tempo prolongado em simulação |
| `npm run probe -- --watch` | Registrar mudanças na API real usando o token configurado |

## Documentação

| Leitor ou tarefa | Ponto de entrada |
|---|---|
| Entender os objetivos, módulos, fluxo de dados e decisões | [Arquitetura do software](docs/arquitetura.md) |
| Conectar ao Holyrics e configurar permissões | [Integração](docs/integracao-holyrics.md) |
| Preparar o computador do operador | [Guia de instalação](docs/INSTALACAO.md) |
| Consultar e reutilizar componentes do painel | [Catálogo Storybook](docs/storybook.md) |
| Criar um tema | [Formato e recursos dos temas](themes/README.md) |
| Localizar código, contratos e testes por ferramenta | [Índice JSON do projeto](docs/projeto.json) |
| Entender limites de acesso e proteção do token | [Segurança](docs/seguranca.md) |
| Conhecer a revisão do painel e as escolhas de interface | [Revisão de design](docs/revisao-design.md) |
| Consultar testes e medições documentados | [Testes](docs/testes.md) e [desempenho](docs/desempenho.md) |
| Distinguir recursos implementados e validações em campo | [Roadmap e pendências](ROADMAP.md) |

O roadmap registra testes com o Holyrics 2.30.0 e mantém abertas a validação prolongada e a medição no PC da igreja. Os relatórios em `docs/phases/` e o relatório da primeira fase são registros históricos de cada etapa.
