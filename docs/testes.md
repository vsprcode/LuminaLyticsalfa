# Testes

A matriz abaixo registra a campanha inicial. Para a cobertura atual, consulte a [suíte executável](../tests/) e execute `npm test`. As validações posteriores com Holyrics 2.30.0 e as pendências de hardware constam no [roadmap](../ROADMAP.md).

Legenda de origem:
- **SIM**: contra o simulador (HTTP e WebSocket reais, Holyrics imitado conforme a documentação).
- **NAV**: navegador real (Chrome, via DevTools), contra o simulador.
- **REAL**: Holyrics real. Na Fase 1 **nenhum teste REAL foi executado** (Holyrics não instalado). Roteiro: [integracao-holyrics.md](integracao-holyrics.md).

## Automatizados (`npm test`)

| Arquivo | Cobre |
|---|---|
| `tests/lyrics-text.test.ts` | Acentuação, quebras, CRLF, marcação conhecida, HTML/JS literal, entidades, NFC, controles, letras extensas |
| `tests/state-machine.test.ts` | Todos os estados, prioridade do F10, falha ≠ tela vazia, limpeza por segurança, recuperação, encerramento |
| `tests/stats-and-api.test.ts` | Média/mediana/P95/pior, URL e máscara do token, validação de endereço, envelope da API, formatos inválidos, versões antigas |
| `tests/poller.test.ts` | Ciclos sem sobreposição, consulta completa só na mudança, revalidação, backoff, reconexão, descarte de respostas atrasadas, `wake()`, F8/F9/F10 sem permissão, timeout |
| `tests/integration.test.ts` | Servidor + simulador + projeção via WebSocket: cenários funcionais e de comunicação abaixo |
| `tests/security.test.ts` | Host, origem, CSRF, WebSocket, token, gatilho, path traversal, corpo grande |

## Matriz da Fase 1

| Teste pedido | Origem | Como | Resultado |
|---|---|---|---|
| Avanço de slide | SIM, NAV | `integration` + autoplay no navegador | Aprovado |
| Retorno ao slide anterior | SIM | `integration` | Aprovado |
| Repetição de refrão | SIM | `integration` (slides 3/5/7 iguais em arranjo) | Aprovado |
| Troca rápida de slides | SIM, NAV | 25 trocas a cada 3 ms; 40 trocas a cada 10 ms no navegador | Aprovado: termina no slide certo, `seq` crescente, máx. 2 camadas, 1 ao final |
| Troca de música | SIM | `integration` | Aprovado |
| Letras extensas | SIM, NAV | 7 linhas + palavra de 70 letras | Aprovado (fonte reduz; nenhuma linha perdida) |
| Caracteres especiais e acentuação | SIM, NAV | `integration` + normalização | Aprovado |
| Slides consecutivos idênticos | SIM | `integration` | Aprovado: novo comando, sem reanimar (configurável) |
| Tela vazia | SIM | F9, F8, slide vazio, `slide_type` | Aprovado |
| Encerramento da apresentação | SIM | `data: null` | Aprovado (`PRESENTATION_ENDED`) |
| Desconexão do Holyrics | SIM | simulador fora do ar | Aprovado: `ERROR`, letra mantida até 6 s, depois retirada |
| Reconexão automática | SIM | volta do simulador | Aprovado |
| Respostas inválidas | SIM | JSON inválido, formato inesperado, token recusado | Aprovado (`ERROR`, nunca "tela vazia") |
| Respostas atrasadas | SIM | latência > timeout; travamento; resposta após desconectar | Aprovado |
| Execução prolongada | SIM, NAV | 15 min no servidor (3.203 comandos, 29 quedas) + 15 min no navegador (3.092 comandos) | Aprovado: 0 fora de ordem, 0 erros, memória estável (ver [desempenho.md](desempenho.md)) |
| Funcionamento sem internet | NAV | Todas as requisições do painel e da projeção vão para `127.0.0.1`; nenhuma dependência externa em tempo de execução | Aprovado (por inspeção de rede; a máquina não foi desconectada fisicamente) |
| Cancelamento de animações obsoletas | NAV | rajadas: camadas em saída removidas na hora, `timeline.kill()` | Aprovado |
| Ausência de elementos visuais residuais | NAV | contagem de `.layer` a cada quadro | Aprovado (máx. 2, final 1) |
| Gatilho do Holyrics (aceleração) | SIM | `POST /hooks/holyrics` com intervalo de 3 s | Aprovado no simulador; **não validado** com o Holyrics |
