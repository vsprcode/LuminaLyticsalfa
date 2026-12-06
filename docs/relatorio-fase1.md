# Relatório — Fase 1: integração, sincronização e prova de conceito

Data: 29/11/2026 · Status geral: **implementada e validada em simulação; integração real PENDENTE DE VALIDAÇÃO.**

O Holyrics não está instalado na máquina de desenvolvimento. Nada aqui foi testado contra o programa real. Todos os números de desempenho são simulados.

## 1. Resumo da implementação

- Servidor local em Node/TypeScript (`127.0.0.1:4777`) que lê o Holyrics pela **API Server oficial**, somente leitura.
- Polling controlado: consulta leve a cada 50 ms, F8/F9/F10 a cada 2 ciclos, consulta completa só quando algo muda. Ciclos sequenciais, timeout, backoff, reconexão automática e descarte de respostas atrasadas.
- Gatilho opcional do Holyrics (`/hooks/holyrics`) que antecipa a consulta. O conteúdo do gatilho é ignorado.
- Máquina de estados pura com os 9 estados pedidos. Falha de comunicação não é tratada como tela vazia, e a letra é retirada por segurança após 6 s sem resposta válida.
- Janela de projeção 16:9, fundo preto e texto branco. Ajuste automático da fonte sem quebrar palavras, entrada com GSAP e cancelamento imediato do que ficou obsoleto. Ela se protege contra perda do servidor e contra o navegador parar de entregar quadros.
- Painel de diagnóstico com todos os itens pedidos, mais pré-visualização, simulador com injeção de falhas, métricas e exportação.
- Simulador do Holyrics (contrato documentado), 80 testes automatizados, teste prolongado e sonda para a validação real.

## 2. Arquivos criados

```text
package.json, tsconfig.json, vite.config.ts, .gitignore, README.md
config/default.json                       (config/local.json é gerado; fora do git)
src/shared/   protocol.ts clock.ts stats.ts ws-client.ts
src/core/     state-machine.ts presentation-controller.ts presentation.ts lyrics-text.ts metrics.ts event-bus.ts
src/integrations/holyrics/   api-client.ts normalize.ts poller.ts handshake.ts
src/integrations/simulator/  mock-holyrics.ts simulator-controller.ts sample-songs.ts
src/server/   main.ts app.ts config.ts ws-hub.ts logger.ts
src/renderer/ index.html main.ts lyric-stage.ts fit.ts style.css
src/dashboard/ index.html main.ts style.css
src/engines/  types.ts + README em typography/ motion/ graphics/ audio/ themes/   (só contratos)
src/desktop/README.md, src/vite-env.d.ts
assets/{fonts,textures,shaders}/.gitkeep, themes/README.md
tests/  lyrics-text, state-machine, stats-and-api, poller, integration, security (.test.ts), helpers.ts
tools/  soak.ts probe-holyrics.ts
docs/   auditoria.md arquitetura.md integracao-holyrics.md desempenho.md seguranca.md testes.md relatorio-fase1.md
docs/validation/   resultados do soak (JSON)
```

## 3. Arquitetura implementada

Ver [arquitetura.md](arquitetura.md). Em resumo: `HolyricsPoller` → `PresentationController` (máquina de estados pura) → comandos numerados por WebSocket → `LyricStage` na projeção → confirmação com tempos → `MetricsRecorder`.
Os motores futuros (tipografia, movimento, gráficos, áudio, temas) têm só contratos em [src/engines/types.ts](../src/engines/types.ts).

## 4. Dependências utilizadas

| Pacote | Versão | Licença | Uso |
|---|---|---|---|
| `gsap` | 3.15.1 | Standard "No Charge" (Webflow) | Animação de entrada/saída (empacotada no front-end) |
| `ws` | 8.23.1 | MIT | Servidor WebSocket |
| `typescript` (dev) | 7.0.2 | Apache-2.0 | Verificação de tipos |
| `vite` (dev) | 8.4.0 | MIT | Build e servidor de desenvolvimento |
| `vitest` (dev) | 5.1.2 | MIT | Testes |
| `@types/node`, `@types/ws` (dev) | 26.6.11, 8.18.2 | MIT | Tipos |

Versões fixadas, sem `^`. Ficaram de fora nesta fase, por não serem necessários: Electron, Three.js e Web Audio. Também não há banco de dados, nuvem, Supabase nem serviço pago.

## 5. Método de integração

**Polling da API Server oficial**, porque é o único mecanismo documentado que entrega o texto do slide. Somado a isso, um **gatilho opcional** orientado a eventos, usado só como sinal para consultar na hora. Detalhes e alternativas avaliadas (eventos, API, Holyrics Plugin, polling) em [auditoria.md](auditoria.md).

## 6. Instruções de execução

```bash
npm install
npm run build
npm start            # http://127.0.0.1:4777/dashboard/
npm start -- --sim   # já inicia com o simulador
npm test
```

## 7. Configuração necessária no Holyrics

1. *Arquivo › Configurações › API Server*: ativar acesso local e anotar a porta.
2. *Gerenciar permissões*: criar um token com `GetCurrentPresentation` (obrigatória) e, opcionalmente, `GetF8`, `GetF9`, `GetF10` e `GetTokenInfo`.
3. Opcional: gatilho "ao exibir slide" com receptor POST para o endereço mostrado no painel.

Passo a passo e roteiro de validação: [integracao-holyrics.md](integracao-holyrics.md).

## 8. Resultados dos testes automatizados

`npm test`: **80 de 80 aprovados**, em 6 arquivos (ambiente Linux, cópia de trabalho, após a correção da seção 15). Em Windows, a última execução registrada foi de 79 de 79, sem falha intermitente. `npm run typecheck`: sem erros.
Matriz completa em [testes.md](testes.md). Todos os testes de integração são **SIMULADOS**.

## 9. Resultados dos testes de integração real

**Nenhum executado.** O Holyrics não está instalado nesta máquina (auditoria: registro, `C:\Holyrics`, Program Files, AppData, Menu Iniciar, processos e portas).
Status: **PENDENTE DE VALIDAÇÃO**. O roteiro e a ferramenta estão prontos (`npm run probe`, com `--watch` e `--bench`).

## 10. Métricas de desempenho (SIMULADAS)

Versão final (polling 50 ms), 100 trocas, Chrome a ~100 Hz:

| ms | Média | Mediana | P95 | Pior |
|---|---|---|---|---|
| Latência interna (detecção → 1º quadro) | 15,4 | 17,9 | 19,6 | 20,9 |
| Ponta a ponta simulada (troca no simulador → 1º quadro) | 40,3 | 39,6 | 69,9 | 79,9 |
| Comunicação (consulta leve, localhost) | 0,96 | 0,90 | 1,54 | 2,07 |
| Processamento interno | 0,03 | 0,02 | 0,03 | 0,69 |

FPS médio durante a animação: 101 (o limite da tela). Carga gerada: cerca de 44 requisições/s.

Execução prolongada (simulada), 15 min no servidor: 3.203 comandos, 0 fora de ordem, 29 quedas recuperadas, 0 erros, heap estável entre 15 e 22 MB. No navegador, 15 min: 3.092 comandos, heap JS de 2,35 para 2,45 MB e DOM estável.
**A meta de 100 ms não está comprovada para o uso real**: faltam o RTT real do Holyrics, o tempo do próprio Holyrics para refletir a mudança na API e o atraso do projetor.
Detalhes, metodologia e a primeira medição (P95 de 141 ms, que motivou as correções) em [desempenho.md](desempenho.md).

## 11. Limitações existentes

- **Versículos da Bíblia não aparecem**: a documentação diz que `include_slides` não funciona para versículos. O estado fica `UNKNOWN` e a tela é limpa. Alternativa a avaliar: saída do Holyrics Plugin (`/view/text.json`), que não tem documentação oficial.
- Mudanças mais rápidas que o intervalo de consulta (50 ms) não aparecem uma a uma: a projeção pula direto para o slide mais recente, o que é o comportamento desejado.
- Uma edição do texto de um slide já exibido só aparece na revalidação, em até 5 s.
- Navegador: a janela de projeção precisa ficar visível e sem nada por cima (estrangulamento de quadros). Escolher o monitor e entrar em tela cheia são ações manuais (arrastar a janela e pressionar F).
- Fonte do sistema (Segoe UI). Sem temas, fundos ou efeitos, como pede a Fase 1.
- Autenticação por *hash* da API não implementada: o token vai na URL, em HTTP local.
- Sem fallback ETag. Sem redução adaptativa de efeitos (não há efeitos ainda).
- O padrão de "seções surgem ao rolar" (`data-reveal`) das instruções globais **não foi aplicado**. Ele é para sites; no painel de diagnóstico atrasaria a leitura de dados ao vivo, e na projeção não há rolagem. O realce de toque (`-webkit-tap-highlight-color`) foi aplicado.

## 12. Riscos identificados

| Risco | Impacto | Mitigação |
|---|---|---|
| Formato real da API diferente da documentação | Integração não funciona | Validação estrita resulta em `ERROR`/`UNKNOWN` (nunca em letra errada). A sonda grava as respostas cruas |
| Carga de ~44 req/s afetar o Holyrics | Lentidão no programa do operador | Intervalo e cadência configuráveis. Medir com `probe --bench --pid` |
| RTT real alto (Holyrics em Java, outra máquina, Wi-Fi) | Meta de 100 ms não atingida | Gatilho por evento. Medir na validação |
| `slides[].text` com marcação não prevista | Símbolos estranhos na tela | Só remove tags de formatação conhecidas. Conferir na sonda |
| Estrangulamento de quadros no navegador | Animação travada | Proteção por `setTimeout` (validada) e Electron com `backgroundThrottling: false` |
| **Licença do GSAP** proíbe uso em ferramentas de animação visual sem código que concorram com o Webflow | Pode afetar o "editor visual de temas" na distribuição comercial | GSAP isolado em `lyric-stage.ts` e na interface `MotionEngine`. Consultar a GSAP/Webflow ou trocar de biblioteca antes da Fase do editor |
| Repositórios de referência sem licença | Não podem ser copiados | Nenhum código copiado. Só documentação lida |
| Token em texto puro no disco | Vazamento local | Token só de leitura. Cofre do SO na versão desktop |

## 13. Pendências de validação

1. Contrato da API com o Holyrics real (`npm run probe`).
2. Detecção de cada cenário com o Holyrics real (`npm run probe -- --watch`): avanço, retorno, refrão em arranjo, troca de música, F8/F9/F10, slide vazio, slide final, encerramento, versículo.
3. Impacto do polling na CPU do Holyrics (`--bench --pid`).
4. Latência total real, filmando o Holyrics e o telão em câmera lenta.
5. Gatilho POST do Holyrics: se dispara e com que atraso.
6. Desconexão real: fechar o Holyrics e tirar o cabo de rede durante a projeção.
7. Funcionamento com a máquina fisicamente desconectada da internet. A inspeção de rede já mostrou só `127.0.0.1`.
8. Execução prolongada com o Holyrics real, durante um culto completo.

## 14. Status dos critérios de aprovação

| Critério | Status |
|---|---|
| O Holyrics pode ser conectado ao software | **Aprovado (real)**: Holyrics 2.30.0, 29/11, com token só de leitura (30/11) |
| A letra atual é recebida corretamente | **Aprovado (real)**: letras projetadas no PC e no celular; versículos continuam fora (limitação da API) |
| As mudanças de slide são detectadas | **Aprovado (real)**: avanço, refrão repetido e troca de música (29–30/11) |
| A janela independente reproduz o conteúdo automaticamente | Aprovado (simulado, navegador real) |
| A animação inicia sem intervenção manual | Aprovado (simulado, navegador real) |
| Trocas rápidas não deixam elementos residuais | Aprovado (navegador real: máximo de 2 camadas, 1 ao final; proteção sem quadros validada) |
| Estados de encerramento e falha tratados corretamente | Aprovado (real) para fechar e reabrir o Holyrics: reconexão automática em 2,5–3,5 s. Slide vazio no começo e no fim: comportamento do motor aprovado no simulador; com o Holyrics real, **pendente** (a saída do Holyrics cobre o único monitor em casa) |
| Desempenho documentado | Aprovado. Medição instrumentada com o Holyrics real (30/11): mediana de ~55 ms da troca à projeção, dentro da meta de 100 ms; P95 de ~150 ms por picos ainda sem causa confirmada (ver seção 16). Filmagem e PC da igreja **pendentes** |
| Testes automatizados aprovados | Aprovado (160/160 em 30/11, com as Fases 1 e 2) |
| Integração real validada | **Aprovado em grande parte** (seção 16). Pendentes: slide vazio real, latência filmada, execução prolongada, PC da igreja |

**A Fase 1 está EM TESTES** (ver ROADMAP.md): a integração real funciona; faltam os itens pendentes acima, adiados pelo operador em 30/11 para seguir a ordem das fases.

## 15. Correções da revisão de 29/11 (antes da validação real)

- **F8, F9 e F10 deixaram de ser obrigatórias.** A permissão mínima passou a ser só `GetCurrentPresentation`. A documentação oficial traz `GetF8/GetF9/GetF10` como ações booleanas (v2.19.0), mas a lista de ações cita só `GetF8`, e nenhuma permissão é informada para elas. Por isso o software não exige mais as três para conectar.
- **Desativação por tecla.** Antes, a falha de uma tecla desligava as três. Agora cada uma é desativada sozinha, e `modifiersAvailable` só fica falso quando as três estão indisponíveis.
- **Erro 4xx em uma tecla não derruba a leitura.** Ação inexistente ou sem permissão (HTTP 400 a 499, erro de API ou resposta fora do formato) desativa só aquela tecla. Timeout e falha de rede continuam contando como falha, como antes.
- **Correção de texto.** A seção de F8 a F10 da documentação foi lida com erro na primeira versão deste relatório. A afirmação de que essas ações não existiam estava errada.
- **Continua pendente:** o contrato real de `include_slides` e dos campos de texto, o valor de `slide_type` para tela preta e em branco, e a existência de `GetF9` e `GetF10` no seu Holyrics. Tudo isso depende da sonda com o Holyrics aberto.

## 16. Validação com o Holyrics real (29 e 30/11/2026)

Holyrics 2.30.0 no PC do operador (Windows), API Server local na porta 8091.

| Teste | Resultado | Data |
|---|---|---|
| Conexão e leitura do slide | Aprovado | 29/11 |
| Troca de slides (vários seguidos) | Aprovado: "instantâneo" na percepção do operador | 29/11 |
| F8, F9, F10 | Aprovado: a letra some; o fundo do Holyrics fica para a Fase 4 | 29/11 |
| Fechar e reabrir o Holyrics | Aprovado: reconexão automática em 2,5–3,5 s, sem intervenção | 29/11 |
| Refrão repetido e troca de música | Aprovado | 30/11 |
| Token só de leitura (GetCurrentPresentation, GetF8–F10, GetVersion, GetAPIServerInfo) | Aprovado: conecta sem erro | 30/11 |
| Projeção no celular pela rede local | Aprovado (facilidade de teste; desligado por padrão) | 29/11 |

### Latência medida (30/11, instrumentada, após a correção de relógio)

| Métrica | Mediana | P95 | Pior |
|---|---|---|---|
| Consulta leve ao Holyrics | 1,79 ms | 2,36 ms | 52,9 ms |
| Consulta completa após mudança | 0,92 ms | 1,70 ms | 1,96 ms |
| Detecção → envio | 0,98 ms | 1,80 ms | 2,01 ms |
| Envio → recebimento | 5,54 ms | 129 ms | 296 ms |
| Total interno (detecção → primeiro quadro) | 29,3 ms | 152 ms | 333 ms |

A detecção espera em média metade do intervalo de consulta (50 ms ÷ 2 = 25 ms). Troca típica, ponta a ponta: **~55 ms** (29 + 25), dentro da meta de 100 ms. Os picos do P95 vêm todos do "Envio → recebimento"; a causa não foi confirmada (Wi-Fi do celular, se ele estava conectado, ou o navegador desacelerando a janela coberta pela saída do Holyrics). A filmagem de tela continua pendente para confirmar a percepção visual.
