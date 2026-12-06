# Desempenho

> **Todos os números abaixo são SIMULADOS** (simulador local no lugar do Holyrics).
> Eles medem este software, não o Holyrics. **A meta de 100 ms NÃO está comprovada para o uso real**:
> falta medir com o Holyrics (RTT real, carga, comportamento da API) e no telão (ver [integracao-holyrics.md](integracao-holyrics.md), passo 4).

## O que é medido

Todos os instantes usam `performance.timeOrigin + performance.now()` (ms desde a época, alta resolução), no Node e no navegador. Como ambos rodam na mesma máquina, as diferenças entre processos têm erro esperado da ordem de 1 ms.

| Métrica | De → até | Tipo |
|---|---|---|
| `poll_rtt` | envio → resposta da consulta leve | comunicação |
| `full_fetch` | envio → resposta da consulta com `include_slides` | comunicação |
| `processing` | normalização + máquina de estados + montagem do comando | processamento interno |
| `detect_to_send` | resposta leve com mudança → envio pelo WebSocket | interno (inclui `full_fetch`) |
| `transport` | envio WebSocket → recebido na projeção | interno |
| `layout` | ajuste automático da fonte (medições de layout) | renderização |
| `receive_to_render` | recebido → animação criada | renderização |
| `render_to_frame` | animação criada → 2º `requestAnimationFrame` (aprox. quadro apresentado) | renderização |
| **`internal_total`** | **detecção → primeiro quadro** | **latência interna do software** |
| `hook_to_frame` | gatilho do Holyrics recebido → primeiro quadro | interno, caminho por evento |
| `sim_e2e` | mudança no simulador → primeiro quadro | **simulado**, inclui a espera do polling |
| `fps_avg`, `frame_worst` | quadros durante a animação de entrada | fluidez |

**Latência interna** (`internal_total`) ≠ **latência total**. A total real é:
`tempo até o Holyrics refletir a mudança na API` + `espera até a próxima consulta (0 a 50 ms)` + `RTT real` + `latência interna` + `atraso do monitor/projetor`.
Só o primeiro e o último termos não podem ser medidos por software; o roteiro de validação usa filmagem em câmera lenta.

## Resultados

Máquina: i5-10400F, RTX 3060 Ti, Windows 11, Chrome com tela a ~100 Hz, Node 26.4. Projeção 1280×720 (debug ligado).

### Execução 1 — polling 100 ms, cliente `fetch` (versão inicial)

40 trocas, 1 a cada 600 ms, janela visível.

| Métrica (ms) | Média | Mediana | P95 | Pior |
|---|---|---|---|---|
| `poll_rtt` | 10,9 | 11,2 | 16,7 | 18,2 |
| `internal_total` | 27,2 | 29,8 | 30,4 | 54,1 |
| `sim_e2e` | 82,8 | 78,4 | **140,8** | **150,6** |

P95 acima da meta. Causas: espera do polling (0–100 ms) e RTT local alto do `fetch` (undici).
Medição isolada nesta máquina (200 POSTs locais): `fetch` mediana 3,3 ms / P95 12,1 ms; `node:http` com keep-alive 0,5 ms / 0,7 ms.

### Execução 2 — polling 50 ms, `node:http` keep-alive, F8/F9/F10 a cada 2 ciclos (versão final)

100 trocas, 1 a cada 600 ms, janela visível.

| Métrica (ms) | n | Média | Mediana | P95 | Pior |
|---|---|---|---|---|---|
| `poll_rtt` | 1000 | 0,96 | 0,90 | 1,54 | 2,07 |
| `full_fetch` | 100 | 0,36 | 0,36 | 0,50 | 0,65 |
| `processing` | 100 | 0,03 | 0,02 | 0,03 | 0,69 |
| `detect_to_send` | 100 | 0,44 | 0,42 | 0,62 | 1,06 |
| `transport` | 100 | 0,57 | 0,57 | 0,65 | 0,73 |
| `layout` | 100 | 0,96 | 0,60 | 3,30 | 10,9 |
| `receive_to_render` | 100 | 1,33 | 1,00 | 3,70 | 11,1 |
| `render_to_frame` | 100 | 13,1 | 15,6 | 17,7 | 19,0 |
| **`internal_total`** | 100 | **15,4** | **17,9** | **19,6** | **20,9** |
| **`sim_e2e`** | 100 | **40,3** | **39,6** | **69,9** | **79,9** |
| `fps_avg` (FPS) | 84 | 101,1 | 100,7 | — | — |
| `frame_worst` | 84 | 10,1 | 10,1 | 10,1 | 10,2 |

Carga gerada: **~44 requisições/s** ao "Holyrics" (consulta leve a 20 Hz + 3 modificadores a 10 Hz + consulta completa por troca).

Leitura:
- O software em si gasta ~18 ms (mediana) da detecção ao primeiro quadro; a maior parte é esperar o quadro do monitor (`render_to_frame`, ≤ 2 quadros). Num monitor de 60 Hz, espere até ~33 ms nessa parcela.
- Na simulação, a meta de 100 ms ficou atendida com folga (pior caso 80 ms), **mas o RTT real do Holyrics é desconhecido**.
- Gatilho do Holyrics (`hook_to_frame`) elimina a espera do polling quando funcionar — a validar.

### Achado: estrangulamento de quadros com janela encoberta

Na primeira tentativa, com a janela do Chrome encoberta por outra, o navegador reduziu o `requestAnimationFrame` a ~1 quadro/s, mesmo com `document.visibilityState = "visible"`:
`render_to_frame` mediana 1.566 ms. Com a janela à frente: 15,6 ms.
**Implicação operacional**: a janela de projeção precisa estar em tela cheia no monitor do telão, sem nada por cima. No aplicativo Electron, a janela de projeção usa `backgroundThrottling: false`. [Implementação desktop](../src/desktop/main.ts)
O texto novo entra no DOM na hora, mas fica invisível até a animação de entrada avançar, e a animação depende de quadros.
Mitigação implementada: se a entrada não terminar em `duração + 250 ms`, um `setTimeout` (que não depende de quadros) força o estado final (texto visível).

### Execução prolongada (15 min, SIMULADA)

**Servidor** (`npm run soak -- --minutes=15`, arquivo `docs/validation/soak-2026-11-29T20-24-12-761Z.json`): troca a cada 250 ms e queda de 2 s do "Holyrics" a cada 30 s.

| Item | Resultado |
|---|---|
| Comandos de exibição | 3.203 |
| Comandos fora de ordem | 0 |
| Quedas injetadas / recuperadas automaticamente | 29 / 29 |
| Estado final | `PRESENTING`, texto igual ao slide atual |
| Erros inesperados | 0 |
| Heap do Node | dente de serra de 15,0 a 21,6 MB; o GC volta a ~17 MB (aos 330 s e aos 641 s): sem vazamento observado |
| Carga | 38.408 requisições (42,6/s) |

**Navegador** (janela de projeção real, troca a cada 300 ms, 15,2 min, 3.092 comandos): heap JS 2,35 → 2,45 MB; nós do DOM 19 → 19; 1 camada de texto ao final.

### Navegador sem quadros

Com `requestAnimationFrame` desativado de propósito (simula janela encoberta), uma troca isolada: imediatamente as duas camadas estão com opacidade 0; após 1 s, só a camada nova existe, com opacidade 1. A proteção por `setTimeout` funcionou.


## Relógios de aparelhos diferentes (correção de 30/11/2026)

Com a projeção no celular, as métricas "Envio → recebimento", "TOTAL INTERNO" e "SIMULADO" apareceram **negativas** (cerca de −220 ms): o motor comparava o relógio do PC com o do celular, que estava adiantado. Não era velocidade, era erro de medição.

Correção: a projeção sincroniza o relógio com o servidor ao conectar (5 medições) e a cada 30 s ([src/shared/clock-sync.ts](../src/shared/clock-sync.ts)), usando a medição de menor ida e volta, e envia os horários já no relógio do PC. Se a confirmação chegar antes da primeira sincronização, as métricas entre aparelhos daquela troca são **descartadas** (as locais continuam). O servidor responde no máximo 1 pedido de relógio a cada 100 ms por projeção.

Medições feitas antes desta correção com a projeção no celular devem ser descartadas: use **Zerar métricas** e repita.

## Julgamento automático no painel

Cada métrica recebe **OK** (verde), **Atenção** (amarelo) ou **Crítico** (vermelho), pelo **P95**, com a meta na coluna "Meta" e o motivo ao passar o mouse ([src/shared/metric-judgement.ts](../src/shared/metric-judgement.ts)). Acima da tabela aparece a situação geral (a pior entre as métricas medidas).

| Métrica | OK | Atenção | Crítico |
|---|---|---|---|
| Consulta leve | ≤ 20 ms | ≤ 50 ms | > 50 ms |
| Consulta completa | ≤ 30 ms | ≤ 80 ms | > 80 ms |
| Processamento interno | ≤ 5 ms | ≤ 15 ms | > 15 ms |
| Detecção → envio | ≤ 5 ms | ≤ 15 ms | > 15 ms |
| Envio → recebimento | ≤ 20 ms | ≤ 50 ms | > 50 ms |
| Ajuste da fonte | ≤ 16 ms | ≤ 33 ms | > 33 ms |
| Recebimento → renderização | ≤ 25 ms | ≤ 50 ms | > 50 ms |
| Renderização → primeiro quadro | ≤ 34 ms | ≤ 50 ms | > 50 ms |
| Total interno | ≤ 50 ms | ≤ 100 ms | > 100 ms |
| Gatilho → quadro / Simulado | ≤ 100 ms | ≤ 150 ms | > 150 ms |
| FPS médio | ≥ 58 | ≥ 45 | < 45 |
| Pior intervalo entre quadros | ≤ 34 ms | ≤ 50 ms | > 50 ms |

As metas de 100 ms e 60 FPS vêm da seção 3.1 do prompt mestre; as demais são limites técnicos por etapa (1 quadro = 16,7 ms a 60 FPS). Valor negativo vira **Atenção** ("medição inválida"), nunca OK. Com menos de 5 medições, o motivo avisa "poucas medições". FPS e quadros valem para o aparelho onde a projeção roda; a meta de 60 FPS só é comprovada no PC da igreja.

## Medição em casa com o celular (30/11/2026, após a sincronização de relógio)

Simulação, projeção no celular Android por Wi-Fi. Os negativos sumiram (sincronização funcionando).

| Métrica | Mediana | P95 | Pior | Situação | Leitura |
|---|---|---|---|---|---|
| Comunicação, processamento, detecção → envio | < 1 ms | < 2 ms | < 5 ms | OK | Motor no PC rápido |
| Envio → recebimento (Wi-Fi) | 4,35 ms | 130 ms | 402 ms | Crítico | Mediana ótima; picos típicos do Wi-Fi do celular (economia de energia do Android). Não é o caso da igreja, onde a projeção roda no PC |
| Ajuste da fonte | 6,9 ms | 16,2 ms | 126 ms | Atenção | Processador do celular; no limite de 1 quadro |
| Recebimento → renderização | 14,7 ms | 34,7 ms | 132 ms | Atenção | Idem |
| Total interno | 29,5 ms | 171 ms | 429 ms | Crítico | Puxado pelos picos do Wi-Fi |
| SIMULADO | 68,8 ms | 323 ms | 134.332 ms | Crítico | **Defeito de medição, corrigido**: ver abaixo |
| FPS médio | 89,7 | 91,6 | — | OK | Tela de 90 Hz do celular |

**Defeito corrigido (SIMULADO de 134 s):** a métrica procurava a última troca daquele slide no simulador. Quando o mesmo slide era reexibido sem troca nova (por exemplo, depois de uma falha simulada do Holyrics), ela media a partir de uma troca de minutos antes. Agora só conta a troca que aconteceu depois da exibição anterior. O "Total interno" daquele teste (pior caso de 429 ms) confirma que não houve atraso real. Teste: `tests/integration.test.ts`, "volta do Holyrics no mesmo slide não gera ponta a ponta falsa".

**Conclusão:** o motor no PC está dentro das metas; os vermelhos vêm do Wi-Fi e do processador do celular, que é só o telão de teste em casa. Para medir o motor sem o Wi-Fi, usar **Abrir janela de projeção** no próprio PC. A meta de 60 FPS e 100 ms continua a ser comprovada no PC da igreja.

## Medição de 01/12/2026 (Holyrics real, PC do operador, monitor de 100 Hz) — depois da etapa 3 da Fase 4

Operador: "testei os slides com Holyrics e o resultado foi excelente". Painel de desempenho: **12 OK · 0 atenção · 0 crítico**.

| Métrica (P95) | Valor | Meta |
|---|---|---|
| Consulta leve (ida e volta), n=1000 | 2,45 ms | ≤ 20 ms |
| Consulta completa após mudança | 1,53 ms | ≤ 30 ms |
| Detecção → envio à projeção | 3,32 ms | ≤ 5 ms |
| Recebimento → início da renderização | 11,5 ms | ≤ 25 ms |
| Início da renderização → primeiro quadro | 16,6 ms | ≤ 34 ms |
| **Total interno: detecção → primeiro quadro** (n=17) | **23,3 ms** (mediana 17,4) | ≤ 50 ms |
| FPS médio na animação de entrada | 101 (mediana 100,5) | ≥ 60 |
| Pior intervalo entre quadros na animação | 10,2 ms | ≤ 34 ms |

- Somando a detecção (consulta a cada 50 ms, ~25 ms em média), a troca de slide chega ao telão em ~50 ms típicos — metade da meta de 100 ms.
- O FPS acompanha o monitor de 100 Hz. A meta de 60 FPS só fica comprovada no PC da igreja.
- "Gatilho do Holyrics" sem dados: o gatilho opcional não está configurado (esperado).
- Não registrado qual fundo estava no telão durante a medição; o bloom (fundo "Palco") ainda precisa ser medido no PC da igreja.
