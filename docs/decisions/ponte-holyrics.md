# Ponte Holyrics → motor → telão (ideia do operador, 01/12/2026)

## A ideia

O Holyrics deixa de projetar no telão e vira só a base de controle: o operador continua usando o Holyrics normalmente; o motor recebe o conteúdo, aplica animação e o fundo escolhido num seletor de temas, e é a **única** saída para o telão. Corresponde à visão do produto (seção 2 do prompt mestre).

## Decisões do operador (01/12, madrugada)

- **Escopo: o motor é só para o louvor (músicas).** Versículos, imagem de tema da ministração, vídeos do preletor e avisos continuam pelo Holyrics.
- **Troca automática**, sem a equipe marcar e desmarcar: o motor controla a opção **"Ocultar tela"** da tela Público do Holyrics (Configurações de exibição → Público), com a permissão de escrita `SetDisplaySettings` (aprovada pelo operador; mais `GetDisplaySettings` para ler).
- Consequência: **HTML e NDI deixam de ser necessários** para este escopo (os versículos e o resto saem pelo próprio Holyrics).

## Teste 1 — manual (01/12, PC do operador, um monitor) — **CONFIRMADO**

- Motor em tela cheia + Holyrics com "Ocultar tela" **marcado**: ao soltar o slide de uma música, o telão mostrou o motor com a letra animada e o fundo do motor.
- Ao **desmarcar**: a saída do Holyrics cobriu o monitor inteiro, por cima do motor.
- Conclusão: a ponte funciona no manual; falta só a troca automática pela API (teste 2).

## Teste 2 — pela API (01/12, PowerShell do operador) — **CONFIRMADO**

Token com `GetDisplaySettings` (leitura) e `SetDisplaySettings` (escrita), além das leituras de sempre.

1. `GetDisplaySettings`: tela `public` com `hide: false`; cópia de segurança salva fora do projeto.
2. `SetDisplaySettings` com `{"id":"public","hide":true}` → `status: ok`, `data: true`; a saída do Holyrics sumiu.
3. Nova leitura comparada com a cópia: **a única diferença foi `hide` (false → true)** — nenhuma outra configuração mudou (envio parcial funciona).
4. `{"id":"public","hide":false}` → a saída do Holyrics voltou na hora.

Conclusão: a troca automática é tecnicamente possível e segura no Holyrics 2.30.0.

## Ponte automática — implementada (01/12, aprovada pelo operador)

Antecipação da Fase 8 (o operador esperava que, ao lançar a letra, o motor puxasse o telão sozinho).

**Regra (função pura `decideBridge`, em `src/integrations/holyrics/screen-bridge.ts`):**

| Situação | Telão |
|---|---|
| Música (`type: "song"`) no ar, com janela de projeção do motor aberta | Motor (Holyrics oculto). F8/F9/F10 durante a música continuam no motor. |
| Versículo, imagem, vídeo, aviso, texto avulso | Holyrics, na hora |
| Nada no ar (entre músicas) | Holyrics, depois de 500 ms (`unhideDelayMs`), para não piscar a logo se outra música entrar logo |
| Nenhuma janela de projeção do motor aberta | Holyrics (o telão nunca fica vazio) |
| Ponte desligada, token sem `SetDisplaySettings` ou motor sem comunicação | Só desfaz o que a própria ponte fez; se ela não ocultou nada, não envia nada |

**Proteções:**

- Única escrita do motor: `SetDisplaySettings` com `{"id":"public","hide":...}`, num cliente separado que só aceita `GetDisplaySettings`/`SetDisplaySettings` (o adaptador de slides continua só com leituras).
- Envia só quando o estado precisa mudar; depois de uma falha, espera 3 s (`retryMs`) para tentar de novo.
- Devolve o telão ao Holyrics ao: desligar o botão, desconectar, trocar entre Holyrics real e simulador, fechar a projeção, **Ctrl+C** e **fechar a janela do terminal no X** (o Windows avisa o Node com SIGHUP).
- Não há como devolver se o processo morrer sem aviso (Gerenciador de Tarefas, queda de energia). **Plano B:** desmarcar "Ocultar tela" no Holyrics. O painel mostra esse aviso.
- Cada troca vai para o log ("Telão: motor…" / "Telão: Holyrics (motivo)").

**Botão:** "Ponte automática: ligada/desligada" no card Controles, com memória (`holyrics.screenBridge.enabled` em `config/local.json`). Começa desligada.

**Caminhos descartados:**

- Ler `GetDisplaySettings` ao conectar para adotar o estado atual: descartado porque, com a ponte desligada, poderia desfazer um "Ocultar tela" que o operador marcou à mão. A ponte só desfaz o que ela mesma fez.
- Ocultar também com versículos/avisos: fora do escopo (o motor é só para o louvor).
- Devolver na hora entre músicas: causaria piscadas da logo entre uma música e outra.

**Testes:** 16 novos (decisão, envio, espera entre músicas, falha e nova tentativa, encerramento, botão, simulador). O teste de encerramento falha se a devolução no `close()` for removida (conferido). Total: 231.

**Pendente (operador):** ligar o botão com o Holyrics real e conferir música → motor, versículo → Holyrics, entre músicas sem piscar, e Ctrl+C devolvendo o telão.

## Hipótese original

A saída do Holyrics fica sempre por cima das outras janelas (em casa, ela cobria tudo e nem o Alt+Tab funcionava). Se for assim:
- música no Holyrics → motor marca "Ocultar tela" → o telão mostra o motor;
- qualquer outro conteúdo → motor desmarca → o Holyrics aparece por cima do motor.

Testes: (1) manual — com o motor em tela cheia, alternar "Ocultar tela" e ver se o telão alterna; (2) API — ler `GetDisplaySettings`, mudar só o `hide` com `SetDisplaySettings` e conferir que nenhuma outra opção da tela mudou (a documentação não confirma se `hide` é alterável nem se um envio parcial apaga o resto).

Entre itens (nada apresentado): **o Holyrics**, que na igreja mostra o papel de parede com a logo da igreja (decisão do operador, 01/12).

F8 durante uma música: o motor continua mostrando só o fundo animado (o operador considera o F8 pouco usado na igreja, mas quer o comportamento configurado). Opção futura: F8 devolver o telão ao Holyrics para mostrar a logo.

## Encontrado na interface do Holyrics 2.30.0 (01/12)

Configurações de exibição (botão abaixo da prévia): abas Público, HTML – Imagem (image/html), HTML 1/2/3 (text/html); botões NDI® e Multiview; na aba Público, a caixa **"Ocultar tela"**.

## O que já existe

- Entrada da letra das músicas: API Server do Holyrics, consulta a cada 50 ms (Fase 1).
- Animação (Fase 2), tipografia (Fase 3) e fundo animado (Fase 4, etapa 1).
- Seletor de temas: previsto nas Fases 6 (motor de temas) e 7 (painel).

## Buracos e o que a documentação oficial diz (pesquisa de 01/12)

| Buraco | Situação |
|---|---|
| **Texto dos versículos** | **Aberto.** Nenhuma ação documentada entrega o texto. `GetCurrentPresentation` com `include_slides` é "indisponível para apresentação de versículos"; `GetCurrentQuickPresentation` (v2.24.0) entrega o ID e a **referência** dos versículos, sem o texto. Existe o evento de script `verse_presentation_changed`, mas a documentação não mostra seus campos. |
| **Imagens, vídeos, avisos** | O motor não desenha esse conteúdo. |
| **Tirar o Holyrics do telão** | Pista: `GetDisplaySettings` (v2.19.0) lista as telas com o campo `hide` (ex.: tela `public`). Não confirmado se pode ser alterado pela API (e exigiria permissão de escrita). Procurar a opção na interface do Holyrics (não está na janela de Configurações; ver prints de 01/12). |
| **Plano B** | Se o "ocultar" estiver na interface do Holyrics, desmarcá-lo devolve o telão ao Holyrics. |

## Peça-chave: saída NDI do Holyrics

- `GetNDISettingsList` / `GetNDISettings` / `SetNDISettings` (v2.29.0); campos incluem `enabled`, `width`, `height`, `fps` e `transparent_background`.
- Com fundo transparente, o motor poderia pôr os slides **já desenhados pelo Holyrics** (versículos, imagens, avisos) **por cima do fundo animado** — os versículos sairiam no tema do motor sem precisar do texto.
- O navegador não recebe NDI: exige o aplicativo desktop (Electron, Fase 8) e o kit oficial do NDI (licença própria, a avaliar).

## Arquitetura-alvo

```
Holyrics (tela pública oculta)
  ├─ API Server ── texto das músicas ──► motor: tipografia + animação + tema
  └─ NDI (fundo transparente) ── versículos, imagens, avisos ──► motor: sobre o fundo
                                                                    │
                                                               telão (só o motor)
```

## Até lá (uso no culto)

Motor em tela cheia por cima da saída do Holyrics no louvor; minimizar na leitura bíblica. Plano B: fechar a janela do motor.

## Pendências de verificação (operador)

- Onde fica a opção de ocultar a tela pública no Holyrics 2.30.0.
- Onde fica a saída NDI no Holyrics 2.30.0.

A ponte automática (seção acima) é a única mudança de código desta decisão; a ordem das fases não mudou.

## Fundo em espera (Fase 7, etapa A — 01/12)

Com Esc no Holyrics, a ponte devolvia o telão, mas o fundo do motor continuava visível no PC do operador, porque o Holyrics sem nada no ar não cobria o motor. Agora, com a ponte ligada e o telão com o Holyrics, o motor fica **em espera**: escurece e para de desenhar. Quando a música entra, volta sozinho. Detalhes em [docs/phases/phase-07.md](../phases/phase-07.md).
