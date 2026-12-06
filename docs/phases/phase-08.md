# Fase 8 — Aplicativo desktop: Lumina Lyrics

Autorizada pelo operador em 01/12/2026. Seção 11 do prompt mestre.

## Decisões do operador (01/12)

- **Nome:** **Lumina Lyrics** ("luz" + "letras"). Uma busca não encontrou software de projeção com esse nome. "Lumina" sozinho é comum em outras áreas, e não houve verificação de marca no INPI (recomendada se um dia for vendido).
- **Ícone:** cruz e Bíblia com o play e o anel em órbita. Original em `assets/lumina-lyrics-icone-original.png` (1254×1254, sem transparência; os cantos serão recortados na etapa C).
- **Dependências** (só desenvolvimento/empacotamento, MIT): `electron` 45.5.0 e `electron-builder` 26.18.0.
- **Token:** criptografado pelo Windows no app (etapa B). O modo navegador passa a pedir o token de novo.
- **Dados:** pasta de dados do app no Windows, `%APPDATA%\Lumina Lyrics` (etapa B).

## Avaliação técnica (11.1: "caso continue sendo a melhor escolha")

| Opção | Resultado |
|---|---|
| **Electron** | **Escolhido.** Mesmo Chromium do motor (WebGL e GSAP iguais). Servidor Node roda por dentro. Escolhe o monitor. `backgroundThrottling: false` resolve a janela encoberta. Captura do som do sistema ("loopback") sem a janela de escolher tela. |
| Tauri | WebView2 + Rust; servidor teria de rodar à parte; captura do som do sistema mais difícil |
| Chrome em modo app | Não escolhe monitor de forma confiável; som continua pedindo clique; sem instalador |

## Etapas

| Etapa | Conteúdo | Estado |
|---|---|---|
| A | App funcionando: servidor por dentro, painel e telão no monitor do projetor, sem redução de quadros, som do PC sem clique, seletor de monitor, segurança | EM TESTES |
| B | Inicialização e dados: reconectar ao Holyrics sozinho, último tema, iniciar minimizado, token criptografado, dados em %APPDATA% | EM TESTES |
| C | Instalador e desinstalador (electron-builder/NSIS), ícone em todos os tamanhos, metadados, guia de instalação | EM TESTES |

## Etapa A (01/12)

**Como rodar:** `npm.cmd install` (uma vez; baixa o Electron, ~100 MB) e depois `npm.cmd run app`. O comando compila as páginas (`vite build`), o processo principal (`tools/build-desktop.ts` → `dist-desktop/`) e abre o app.

**Estrutura nova:**
- `src/server/bootstrap.ts`: subida do servidor compartilhada pelo terminal (`npm.cmd start`) e pelo app. Separa `appDir` (programa: `themes/`, `dist/`, `config/default.json`) de `dataDir` (dados: `config/local.json`, temas próprios, `logs/`). Na etapa A os dois são a pasta do projeto.
- `src/desktop/main.ts`: processo principal (janelas, monitores, som, segurança).
- `src/desktop/preload.ts`: a única ponte das páginas com o app (`window.luminaApp`).
- `src/desktop/displays.ts`: regras puras (escolha do monitor, confiança, validação), testadas.
- `src/shared/desktop-api.ts`: tipos da ponte.
- `tools/build-desktop.ts`: compila `main.mjs` (ESM) e `preload.cjs` (CommonJS, exigido pelo preload em sandbox).
- `package.json`: `main`, `productName` e os comandos `app` e `build:desktop`.

**Janelas (11.1 e 11.2):**
- **Painel** maximizado. Fechar o painel encerra o app e devolve o telão ao Holyrics (`app.close()` da ponte).
- **Telão:**
  - vai para o monitor escolhido; sem escolha, para o monitor que não é o principal (com mais de um, o maior);
  - em tela cheia e sem bordas;
  - com **um monitor só** (em casa), abre em janela comum, sem tela cheia, para não cobrir o painel e o Holyrics.
- **Seletor "Monitor do telão"** no cartão Projeção (só aparece no app). A escolha fica salva em `config/desktop.json`. O botão vira "Mostrar telão".
- **Monitor desconectado:** o telão se esconde em vez de cair por cima do painel e volta sozinho, em tela cheia, quando o monitor reconecta. Mudança de resolução reposiciona.
- **Uma instância só:** abrir de novo traz o painel para a frente.
- `backgroundThrottling: false` no telão: **nunca reduz os quadros**, mesmo coberto pelo Holyrics.

**Som do PC sem clique (Fase 5 + 11.2):**
- O app autoriza o pedido de captura de tela **só do telão do motor**, entregando a tela com o **som do sistema** (`audio: 'loopback'`), sem a janela de escolha (`useSystemPicker: false`).
- O navegador ainda exige um "clique" para pedir a captura. O telão avisa o app, e o app clica no botão do telão pelo operador (`executeJavaScript(..., userGesture=true)`).
- Limite de um pedido a cada 5 s: se a captura falhar, não fica tentando sem parar.

**Segurança (11.5):**
- `contextIsolation`, `nodeIntegration: false`, `sandbox` e preload controlado.
- A ponte expõe 7 itens, com nomes de canal fixos.
- O processo principal confere quem chamou: funções do painel só para o painel, a do som só para o telão. O monitor é validado.
- Navegação para fora do motor bloqueada; janelas novas negadas ("abrir telão" vira mostrar a janela existente); `webview` proibido.
- Permissões (som, captura, tela cheia) só para as páginas do motor.
- Continua valendo a política de segurança de conteúdo do servidor.

**Dependências de desenvolvimento:** `npm audit` mostra 7 alertas (6 moderados, 1 alto) em `tar` e `minimatch`, usados pelo `electron-builder` só na hora de empacotar. **Nada disso vai dentro do app** (`npm audit --omit=dev`: 0).

**Testes:** `tests/desktop.test.ts` (11): escolha do monitor (igreja, vários externos, escolha salva, monitor desconectado, um monitor só), nomes do seletor, confiança das origens, páginas, validação do id, preferências, configuração segura das janelas e canais do preload. Total: 403.

**Conferido com o Electron de verdade** (Linux, tela virtual, um monitor):
- o app sobe o servidor e abre o painel e o telão (em janela, por ser um monitor só);
- `window.luminaApp` existe no painel; `require`, `process` e `module` não existem nas páginas;
- o seletor lista o monitor; um id inválido é recusado; o telão não lista monitores;
- navegação para fora bloqueada; janela externa negada; "abrir telão" de novo não duplica;
- **som do PC:** o app fez o clique sozinho e o pedido passou sem janela de escolha até abrir o dispositivo de som do sistema (`PcmOpen: loopback`). No Linux de teste esse dispositivo não existe; no Windows é ele que funciona. Houve uma tentativa só (o limite segurou).

**Não deu para conferir aqui:** dois monitores (a tela virtual não simula), o som do sistema de verdade (Windows) e o WebGL (o ambiente não tem placa de vídeo).
- *Ajuste:* abaixo de 1700 px de largura, os cartões do topo usam uma coluna cada (antes 1500 px; a 1600 px a coluna do áudio cortava).

**Pendente (operador, no Windows):**
1. `npm.cmd install` e `npm.cmd run app`.
2. Na igreja, com o projetor: o telão vai sozinho para ele em tela cheia? Tirar e recolocar o cabo do projetor: o telão some e volta?
3. Som do PC: ligar o "Áudio reativo" com a fonte "Som do PC". Funciona **sem** a janela de compartilhar tela?
4. Ponte: o telão coberto pelo Holyrics não reduz mais os quadros (FPS no resumo).

**Teste do operador (01/12):** `npm.cmd run app` abriu no Windows. Etapa A aprovada para seguir.

## Etapa B — Inicialização e dados (01/12)

**Dados em `%APPDATA%\Lumina Lyrics`** (11.4):
- Fixado com `app.setPath('userData', ...)`: é a mesma pasta no modo de desenvolvimento e no app instalado.
- Programa (`themes/`, `dist/`, `config/default.json`) e dados (`config/local.json`, `config/desktop.json`, `config/temas/`, `logs/`) separados pelo `bootstrap` (`appDir` × `dataDir`).
- **Migração** (`src/desktop/data.ts`, arquivo novo): na primeira abertura, traz da pasta do projeto `config/local.json`, `config/desktop.json`, `config/temas/` e `logs/`. Só copia o que ainda não existe no destino; nunca sobrescreve nem apaga a pasta do projeto.

**Token criptografado pelo Windows** (11.4 e 11.5):
- `ConfigStore` ganhou a proteção (`SecretCodec`). Com ela ligada, o `local.json` guarda só `holyrics.tokenEnc`, nunca `token`.
- Na primeira abertura, o token em texto é convertido e apagado.
- No app, a proteção é o `safeStorage` do Electron (DPAPI do Windows, preso ao usuário do Windows).
- Criptografado em outro usuário ou computador: o app não lê, avisa no histórico e pede o token de novo no painel, sem travar.
- Depois de guardar criptografado, o app **tira o token em texto do `config/local.json` da pasta do projeto**. Mexe só nesse campo e só se a versão criptografada existir. Consequência combinada com o operador: o modo navegador (`npm.cmd start`) vai pedir o token de novo.
- Sem a criptografia disponível (não acontece no Windows), fica como antes e avisa.
- *Decisão técnica:* uso das funções síncronas (`encryptString`/`decryptString`). No Electron 45 elas estão marcadas como antigas em favor das versões assíncronas, mas funcionam. O salvamento da configuração é síncrono em todo o motor, e trocar agora exigiria reescrever esse fluxo. O próprio Electron garante que o que foi criptografado assim pode ser lido pela versão assíncrona, então a troca futura não perde o token. **Fazer essa troca antes de atualizar o Electron para uma versão que as remova.**

**Inicialização** (11.3):
- **Conecta sozinho ao Holyrics** ao abrir, se houver token salvo. Vale também para `npm.cmd start`, exceto com `--sim`. Se o Holyrics ainda não estiver aberto, o motor fica tentando até ele responder.
- **Último tema** e as demais escolhas voltam como antes (configuração salva).
- **"Abrir com o painel minimizado"**: caixa no cartão Projeção (só no app), salva em `desktop.json`. O telão abre normalmente.
- O painel mostra onde ficam os dados e se o token está criptografado.

**Ponte (IPC):** +2 funções conferidas: `getPrefs` (só o painel) e `setStartMinimized` (só o painel, só valor verdadeiro/falso).

**Testes:** `tests/desktop-data.test.ts` (9): conversão do token, gravação só criptografada, outro usuário do Windows, modo navegador sem mudança, migração sem sobrescrever, limpeza do token do projeto só depois de criptografado, "abrir minimizado", conexão automática com o último tema e os dados na pasta certa, sem token não conecta. Total: 412.

**Conferido com o Electron de verdade** (Linux, tela virtual), com um `local.json` **de teste**, token falso:
- a migração trouxe `config/local.json`, `config/temas` e `logs` para a pasta de dados;
- o app conectou sozinho (aqui, sem Holyrics, ficou tentando) e voltou com o tema Elegante;
- "abrir minimizado" foi salvo, e um valor inválido foi recusado;
- os textos do painel apareceram.
- *Não deu para conferir aqui:* a criptografia, porque o Linux de teste não tem cofre de senhas. O app avisou, manteve o token e **não** limpou o projeto, como deve. O caminho da criptografia está coberto pelos testes automáticos; no Windows ela fica sempre disponível depois que o app abre.

**Pendente (operador, no Windows):**
1. Abrir com `npm.cmd run app`. No histórico deve aparecer "Dados trazidos da pasta do projeto…" e "Token do Holyrics agora guardado criptografado pelo Windows".
2. O app conecta sozinho ao Holyrics, sem clicar em "Conectar".
3. Fechar e abrir de novo: continua conectando sozinho, e o tema é o último usado.

**Teste do operador no Windows (01/12, 21:44)** — a Etapa B funcionou:
- token convertido ("agora guardado criptografado pelo Windows");
- dados trazidos para `C:\Users\frtss\AppData\Roaming\Lumina Lyrics`;
- token em texto removido do `config/local.json` do projeto;
- conexão automática com o Holyrics 2.30.0.

**Achados:**
- "Janela de projeção conectada" duas vezes, sem desconexão entre elas: duas janelas de telão ligadas. A suspeita é uma aba antiga do Chrome com o telão, que se reconecta sozinha ao servidor. Fechar a aba.
- **"Captura de áudio: o Windows não liberou o dispositivo"** (`NotReadableError`) no som do PC dentro do app.
  - *Hipótese:* as exigências de "sem processamento de voz" no pedido de som do sistema.
  - *Ajuste:* com `NotReadableError`, o motor tenta uma vez de novo, pedindo o áudio sem exigências.
  - O histórico passa a mostrar o detalhe técnico do erro entre colchetes (nome e mensagem do navegador).
  - +3 testes (`tests/capture-errors.test.ts`). Total: 415.
  - **Pendente:** o operador testar de novo e mandar a linha do histórico se ainda falhar.

**Segundo teste do operador (21:49):** o detalhe técnico mostrou **`NotReadableError: Could not start video source`**. A falha era o **vídeo**, não o som.
- **Causa:** o navegador exige um vídeo junto com o som do sistema. O app entregava a tela inteira do Windows, e a captura da tela falhou no PC do operador (ela depende da placa de vídeo e falha em algumas configurações). O motor descarta esse vídeo, mas sem ele o som não vem.
- **Correção:** o app entrega como vídeo a **própria janela do telão** (`callback({ video: frame, audio: 'loopback' })`). Não depende da captura de tela do Windows e é mais leve; o som continua sendo o do sistema, sem janela de escolha. O `desktopCapturer` deixou de ser usado.
- **Conferido no Electron de verdade:** o pedido devolveu vídeo "Projeção" (a janela) + áudio "System audio", e o histórico registrou "Captura de áudio ativa". No Linux de teste o som chega mudo; no Windows é o som do PC.
- **Pendente:** o operador confirmar com música no Windows.

**Terceiro teste do operador (21:51):** **"Captura de áudio ativa"**: o som do PC funcionou dentro do app, sem clique. Etapa B confirmada no Windows.
- **Avisos amarelos** ("servidor escutando em 0.0.0.0" e "Projeção pelo celular ligada"): não são erro. A projeção pelo celular foi ligada pelo operador na Fase 2 e veio na migração. Proposto um botão no painel para ligar e desligar (aguardando resposta).

**Versão final (pedido do operador):** os cartões **Desempenho**, **Histórico** e **Texto** (recebido × exibido) foram para o grupo recolhido "Avançado", junto com Simulação e Gatilho. Nada foi apagado, e o histórico continua sendo salvo em `logs/`.
- *Corrigido:* o campo "Monitor do telão" aparecia vazio fora do app, porque o `display` do CSS passava por cima do `hidden`. Agora só aparece no app; +1 teste.

**Visual Lumina Lyrics (pedido do operador, 01/12):** a mudança é só de aparência. O JavaScript não foi alterado.
- **Paleta:** azul-marinho com dourado, definida em variáveis no topo de `src/dashboard/style.css`.
- **Botões liga/desliga:** viraram chaves (classe `switch`). O texto "ligado/desligado" continua no botão.
- **Barras:** douradas via `accent-color`, sem JavaScript.
- **Topo:** ícone (`src/dashboard/lumina-icon.png`, 96 px, gerado do ícone original) e nome Lumina Lyrics. O resumo fica na mesma linha, para os Controles caberem sem rolar.
- **Brilho de ouro:** só com CSS e só quando o operador interage (passar o mouse, ligar, arrastar). Com "mostrar animações" desligado no Windows, o brilho acende parado.
- **Listas de escolha (select):** usam `appearance: base-select` (Chrome 135+; o app usa Chromium 156), com a lista aberta no mesmo visual. Em navegador sem suporte, volta a lista padrão do Windows.
- **Descartados:** WebGL para o brilho (disputaria a placa de vídeo com o telão) e biblioteca de componentes (dependência nova sem necessidade).

**Áudio à prova de imprevistos (pedido do operador, 01/12):**
- **Reconexão automática:** quando uma entrada escolhida cai (cabo solto, placa desligada) ou não abre, a projeção tenta de novo na hora em que o Windows avisa que um dispositivo entrou ou saiu, e também a cada 5 s. O painel mostra "reconectando…" e, quando volta, "Áudio reconectado sozinho". O histórico registra as duas coisas.
  - Permissão negada não entra na repetição, porque não se resolve tentando de novo.
  - "Som do PC" já voltava sozinho no app, que clica no botão de captura.
- **Achar pelo nome:** se o código salvo da entrada não existir mais (placa USB em outra porta), a projeção procura pelo nome, ignorando o "2-" e o "(0d8c:0014)" que o Windows acrescenta. O servidor guarda o código novo.
  - Com dois aparelhos do mesmo nome, não escolhe nenhum.
- **Descartado:** trocar sozinho para outra entrada quando a escolhida some. O motor nunca passa a escutar o microfone errado sem o operador saber: ele avisa e espera.
- **Testes:** `tests/audio-reconnect.test.ts` (9 testes), com um navegador de mentira para os casos de cabo solto e de volta, placa em outra porta e entrada ausente.


## Etapa C — instalador (01/12)

- **Comando:** `npm run dist` (no Windows: `npm.cmd run dist`) gera `release/Lumina-Lyrics-Instalador-<versão>.exe`. A configuração do instalador fica no campo `build` do `package.json`; não há arquivo novo de configuração.
- **Instalador (NSIS) com escolhas:**
  - **Instalação por usuário:** sem senha de administrador, mas permite trocar a pasta.
  - **Atalhos:** Área de Trabalho e Menu Iniciar.
  - **Ao terminar:** abre o app.
  - **Idioma:** português do Brasil.
  - **Desinstalação:** mantém `%APPDATA%\Lumina Lyrics`, para não perder o token e os temas por engano.
  - **Descartados:**
    - Instalação "um clique", porque não deixa escolher a pasta.
    - Instalação para todos os usuários: pediria administrador, e o token criptografado é preso a um usuário do Windows.
- **O que vai no pacote:** só `dist/`, `dist-desktop/main.mjs` e `preload.cjs`, `themes/`, `config/default.json`, `package.json` e as dependências de produção.
  - `config/local.json` (token), `desktop.json`, temas do operador, `logs/`, `src/` e `tests/` ficam de fora, e a lista de arquivos os nega explicitamente.
  - Conferido com a lista do `app.asar`.
- **Ícone:** `build/icon.ico` com 16, 20, 24, 32, 40, 48, 64, 96, 128 e 256 px, cantos transparentes, gerado do original. A conferência visual está em `build/icon-tamanhos.png`.
- **Metadados:**
  - Nome do produto: Lumina Lyrics.
  - Autor e copyright: Isaac de Freitas.
  - Id do app: `br.com.luminalyrics.app`.
  - Versão: 0.1.0.
  - Títulos das janelas: "Lumina Lyrics · Painel do operador" e "Lumina Lyrics · Telão".
- **App instalado (`app.isPackaged`):** não tenta migrar dados nem limpar token de uma "pasta do projeto", porque o programa fica num pacote só de leitura.
- **Configuração inicial:** a primeira abertura num PC novo vem com o tema **Elegante** e o fundo animado ligado. Quem já usa continua com as suas escolhas, porque `local.json` vale por cima.
- **Sem certificado de assinatura:** não foi contratado, conforme a regra do prompt. O Windows mostra o aviso do SmartScreen, e o guia explica como seguir.
- **Verificação de atualizações:** não feita. O prompt pede autorização antes.
- **Guia:** `docs/INSTALACAO.md`.

**Testes feitos (01/12):**
- **Pacote Linux** (mesma configuração, para rodar aqui): o app empacotado abriu.
  - Servidor no ar, painel e telão com os títulos novos, 6 temas carregados.
  - Pasta de dados criada do zero, sem token.
- **Pacote Windows (`win-unpacked`):**
  - "Lumina Lyrics.exe" com nome, autor, copyright e versão corretos e os 10 tamanhos de ícone embutidos (lidos do executável).
- **Não testado aqui:** o último passo, que monta o `.exe` do instalador. O Wine trava neste ambiente. No Windows, esse passo roda nativamente: **falta o operador gerar e instalar no Windows**.

**Correção, telão preso no modo reserva (teste do app instalado, 01/12):**
- **Sintoma:** todos os temas apareciam no telão como o mesmo gradiente parado, enquanto a prévia do painel animava normal. Histórico: "Fundo animado em modo reserva: FPS baixo mesmo na qualidade mínima (1 FPS)", 3 s depois de o motor voltar da espera.
- **Causa:** com a janela do telão coberta (Holyrics ou outra janela), o Windows faz o Chromium parar de desenhar. A medição de FPS via "1 FPS", a qualidade adaptativa descia até a reserva, e a reserva era permanente até reabrir o app.
- **Correção, em 3 frentes:**
  1. **App:** `CalculateNativeWinOcclusion` desligado, junto com `disable-renderer-backgrounding` e `disable-background-timer-throttling`. O telão coberto continua desenhando.
  2. **Medidor de FPS (`FpsMeter`, em quality.ts):** intervalo de mais de 400 ms entre quadros é pausa, não placa lenta, então recomeça a medição. Os primeiros 1,5 s depois de (re)começar também não contam. Placa lenta de verdade, que desenha sem parar só que devagar, continua sendo medida e ainda vai para a reserva.
  3. **Reserva por FPS não é mais permanente:** tenta o WebGL de novo depois de 30 s, 60 s, 2 min, 4 min, até no máximo a cada 5 min, e também ao trocar tema, fundo ou qualidade. A volta fica registrada no histórico ("Fundo animado voltou: WebGL ativo de novo").
- **Testes:** `tests/fps-meter.test.ts` (5). Total de 431.
- **Testes intermitentes observados:** "encerramento da apresentação" (integration) e "música oculta o Holyrics…" (screen-bridge) falham às vezes com a suíte inteira e passam sozinhos. Fica anotado para a auditoria da Fase 9.

**Teste do operador (02/12):** a versão com a correção foi instalada por cima da primeira, sem desinstalar. Com o Holyrics, o telão funcionou normal e os temas voltaram a animar. **Confirmados:** a correção do modo reserva e a atualização por cima mantendo os dados.
- **Sem internet (02/12):** o operador instalou e abriu pelo shell sem internet e testou a integração com o Holyrics: "telão impecável". **Funcionamento offline confirmado.**
- **Falta, para concluir a fase:** os testes na igreja (monitor secundário, cabo do projetor, FPS com o telão coberto, cabo de áudio).
