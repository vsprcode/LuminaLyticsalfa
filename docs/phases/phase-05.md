# Fase 5 — Motor audiorreativo

Estado: **EM TESTES** — implementada em 01/12/2026, aguardando teste do operador com áudio real. Autorizada pelo operador ("pode começar").

## Decisões do operador (01/12)

| Pergunta | Decisão |
|---|---|
| Que áudio escutar na igreja | **Os dois**: som tocado no PC (YouTube/media player) e banda ao vivo (microfone ou cabo de retorno da mesa); fonte escolhida no painel |
| Linha "bass" (ideia de 01/12) | **Entra agora, opcional**: botão próprio, começa desligada, só aparece com o áudio reativo ligado |
| Onde ficam os controles | Card **Controles** do painel (regra do operador para todos os botões) |

## O que o prompt pede e como ficou

| Seção | Pedido | Como ficou | Arquivo |
|---|---|---|---|
| Objetivo | Opcional; não interferir no áudio | Botão "Áudio reativo" começa **desligado**. O som capturado vai só para o analisador, **nunca para a saída de som**; cancelamento de eco, supressão de ruído e ganho automático desligados (teste confere no código) | `src/engines/audio/capture.ts` |
| 8.1 | Entrada, microfone, interface, loopback, dispositivos do Windows; escolher a fonte; não assumir que tudo funciona igual | Lista os dispositivos de entrada do Windows (inclui "Mixagem estéreo" se a placa tiver). **Som do PC** pelo compartilhamento de tela com áudio (exige um clique na janela de projeção a cada abertura — regra do navegador; sem clique só no app desktop, Fase 8). Cada falha volta traduzida para o painel (permissão negada, dispositivo não encontrado, dispositivo ocupado, compartilhamento sem áudio) | `capture.ts`, `src/renderer/audio-reactor.ts` |
| 8.2 | FFT: graves, médios, agudos, intensidade geral, variação de frequência, picos | FFT de 1024 pontos (~21 ms); faixas configuráveis (graves até 200 Hz, agudos a partir de 4 kHz); fluxo espectral = variação; pico = maior faixa | `analysis.ts` |
| 8.3 | Batidas, pulsação, variações de intensidade, momentos de maior energia, mudanças de dinâmica; suavização | Batida = salto dos graves acima de um limiar que se adapta ao volume (média + k·desvio do último ~1 s) e de um mínimo, com intervalo ≥ 250 ms; pulsação = envelope 1 → 0; BPM pela mediana dos intervalos; energias com subida rápida e descida suave; dinâmica (crescendo/caindo/estável) com histerese; silêncio não reage | `beats.ts` |
| 8.4 | Áudio controla: iluminação, partículas, escala, pulsação do fundo, gradientes, velocidade de animações, destaque | Luz (reforça as luzes do fundo; sem luz própria, acende luz ambiente na cor do fundo); partículas aceleram e brilham (relógio próprio, sem saltos); escala de partículas e decorativos; brilho do fundo na batida (até +30%); gradientes reativos; fundo anda mais rápido e a letra entra até ~25% mais rápido; brilho do destaque | `reactions.ts`, `background-engine.ts`, `renderer/main.ts` |
| 8.5 | Sensibilidade, intensidade, suavização, faixas, limite de reação, ligar/desligar, fonte | No card Controles: botão, fonte, 4 controles deslizantes (sensibilidade, intensidade, suavização, limite), medidor ao vivo (graves, médios, agudos, batida, BPM, dinâmica). Faixas e quanto cada efeito reage: `config` (`audio.bassMaxHz`, `audio.trebleMinHz`, `audio.targets`). Tudo lembrado em `config/local.json` | `settings.ts`, `app.ts`, painel |
| 8.6 | Diferenciar audiorreatividade de sincronização vocal | Isto é **audiorreatividade**: o visual reage às batidas e à intensidade. **Não há sincronização palavra por palavra** (exigiria reconhecimento de voz e alinhamento da letra) | — |

**Legibilidade:** toda reação tem teto (`limit`, padrão 0,6); a luz continua atenuada na faixa da letra; a linha bass brilha no máximo 0,7.

## Foco (decisão do operador, 01/12)

Primeiro teste: "a animação não consegue acompanhar os instrumentos com precisão, parece que está tentando sincronizar com grave, médios e agudos ao mesmo tempo". Causa: cada efeito seguia uma mistura diferente (luz = batida + volume geral, partículas = graves, gradiente = médios, destaque = agudos).

Agora **todo o visual segue uma só fonte**, o **foco**, escolhido no card Controles (lembrado):

| Foco | Faixa | Como reage |
|---|---|---|
| **Bateria (padrão)** | bumbo, 40–120 Hz | quase tudo pela batida (pulsação curta e seca) — o mais preciso para o ritmo |
| Baixo (contrabaixo) | 40–250 Hz | pela energia do baixo, normalizada pelo trecho recente (~4 s): acompanha as notas |
| Guitarra | médios, 250 Hz–2,5 kHz | pela energia dos médios; **a voz fica na mesma faixa e também move o visual** |

- Batidas e BPM também passam a sair só da faixa do foco; trocar o foco recomeça a detecção.
- **Voz confundida com bumbo (teste do operador, 01/12):** ao tocar uma fala, o fundo reagiu à voz no foco Bateria — voz grave tem energia abaixo de 120 Hz. Correção: no foco Bateria, só conta como batida o salto que é **maior nos graves (até 120 Hz) do que no corpo da voz (150–500 Hz)**; e só a batida move o visual (a energia dos graves, que também sobe com a voz, não). Testes: só voz = zero batidas (o teste falha sem a correção); voz + bumbo a 120 BPM = batidas só no bumbo.
- Limitação: a separação é por faixa de frequência, não isola o instrumento de verdade (isso exigiria separação por IA). Bumbo e baixo dividem os graves.
- Medidor ganhou a barra **Foco** (energia do foco). Testes: foco guitarra ignora um bumbo sozinho; foco baixo sobe e desce com as notas; todas as reações saem do mesmo sinal.

## Linha bass

Linha fina horizontal que, com graves fortes, se alonga, engrossa e brilha; sem graves fica um fio discreto. **Posição:** a ideia era o meio da tela, mas lá ela passa entre as linhas da letra e parece um sublinhado (conferido em captura); o padrão ficou em 20% da altura, abaixo da letra (`audio.bassLine.y`; 0,5 = meio). Cor, largura e espessura em `audio.bassLine`.

## Onde roda e latência

- A escuta acontece na **janela de projeção do PC** (o navegador só libera captura em conexão segura: 127.0.0.1 é; o endereço de rede no celular não é). O celular continua como telão, mas sem reagir ao som.
- Latência: FFT ~21 ms + 1 quadro (~10–17 ms) → reação em ~30–40 ms (meta própria < 50 ms). Medição real pendente.
- Níveis para o medidor: ~10 por segundo, só para o painel (nunca para as projeções).

## Conferência

- 21 testes novos (300 no total): análise com espectros sintéticos; bumbo a 120 e 90 BPM (acerta batidas e andamento); som contínuo sem bumbo = **zero batidas falsas**; silêncio não reage; mais suavização = menos tremor; crescendo e momento de maior energia detectados; reações dentro do limite; rotas do painel; dados ruins da projeção limpos; código da captura sem ligação à saída de som.
- **Chrome real com microfone falso:** captura iniciou sem clique, dispositivos listados, níveis e batidas lidos, nenhum erro. Capturas da linha bass (meio e abaixo da letra).

## Caminhos descartados

- Captura no painel (aba em segundo plano tem os relógios reduzidos pelo navegador → reação atrasada).
- Biblioteca de detecção de batidas (dependência nova; a detecção própria é pequena e testada).
- Loopback do sistema sem clique (o navegador não permite; vai para a Fase 8, Electron).
- Sincronização vocal (fora do escopo, 8.6).

## Testes do operador

- **01/12 — som do PC (YouTube no Vivaldi, telão no Chrome), fundo Palco:** funcionou ("ameeeeiii"). Medidor reagindo (graves, médios, agudos), batidas e ~100 BPM detectados, linha bass reagindo. Aprendizados: a primeira tentativa usou o microfone do headset (não escuta o PC); no compartilhamento é preciso escolher **Tela inteira** e ligar **"Compartilhar também o áudio do sistema"**. O PC não lista "Mixagem estéreo" entre as entradas.
- **01/12 — "Mixagem estéreo" (Realtek) ativada no Windows:** não funcionou no PC de casa ("só som do PC mesmo que dá certo"). Causa provável: em casa o som sai pelo headset USB, e a Mixagem estéreo só escuta a saída da placa Realtek. **Decisão: usar "Som do PC"** (um clique por abertura do telão). Na igreja, com a saída da Realtek indo por cabo para a mesa, vale testar a Mixagem estéreo de novo.
- Correções do dia: a lista de entradas não chegava ao painel com a fonte "Som do PC" (só era enviada depois de uma captura; e o Chrome esconde os nomes até a página abrir o microfone uma vez). Agora a projeção envia a lista ao abrir, abrindo e fechando o microfone na hora quando a permissão já existe. Conferido num Chrome real.
- **Pedido do operador:** deixar a captura sempre ativa, sem clique. Caminhos: ativar a "Mixagem estéreo" no Windows (se o driver da placa tiver); senão, o app desktop (Fase 8) captura o som do sistema sem clique.

- **01/12 — foco e correção da voz aprovados:** "o importante é a animação acompanhar os instrumentos sem defeito, sucesso".

## Ideia futura (operador, 01/12)

**IA para separar os instrumentos** (separação de fontes): isolar bateria, baixo, guitarra e voz de verdade, em vez de separar por faixa de frequência. Fica para depois; precisa de avaliação de custo de processamento (o PC divide a placa de vídeo com o Holyrics), latência e licença do modelo.

## Pendente (operador)

- Testar com áudio real: microfone/entrada, "Mixagem estéreo" (se existir no PC) e som do PC pelo compartilhamento.
- Ajustar sensibilidade/intensidade/suavização com músicas do repertório; aprovar a linha bass e a posição.
- Medir FPS com áudio reativo + fundo; latência som → tela.

## Pulso da letra (ideia do operador, 01/12)

A estrofe inteira cresce de leve na batida do foco (bateria, baixo ou guitarra). O operador pediu a intensidade "bem mínima, para não cansar".

**Como funciona:**
- **Padrão:** ligado, força 0,35. No máximo cerca de **1,4%** na batida mais forte; o teto absoluto, com força 1, é 4% (`TEXT_PULSE_MAX`).
- Só age com o **Áudio reativo** ligado e segue o mesmo sinal único do foco (`computeReactions` → `text`). Nunca passa da força escolhida, nem com intensidade máxima.
- É só `transform: scale` no bloco da letra: **o texto e as quebras de linha não mudam**.
- **Não pulsa** durante a entrada da letra, na emergência, com os efeitos pausados nem com "reduzir movimento" ligado no Windows.
- **No painel**, coluna do áudio: botão "Pulso da letra: ligado/desligado" e controle "Força" (mostra "até X%"). A escolha fica salva.

**Caminhos descartados:**
- *Cada palavra pulsando separada:* difícil de ler.
- *Pulso de brilho* (oferecido como alternativa mais sutil): o operador escolheu o tamanho.
- *Opção por tema:* ficou para depois; por enquanto é uma escolha geral.

**Testes:** 5 novos (`tests/text-pulse.test.ts`). Total: 383.

**Conferido no Chrome:** a estrofe cresce exatamente 1,4% com o valor máximo padrão, e o texto continua igual.
- *Não deu para ver de ponta a ponta com som:* o Chrome do ambiente de teste não tem saída de áudio, e o microfone falso chega mudo.
- **Pendente (operador):** conferir no telão com música, pelo "Som do PC".
