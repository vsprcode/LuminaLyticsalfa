# Auditoria do ambiente e das referências (Fase 1 — Etapa A)

Data: 29/11/2026. Tudo abaixo foi verificado nesta data; nada foi presumido.

## Ambiente

| Item | Resultado |
|---|---|
| Sistema operacional | Windows 11 Pro 10.0.26200 |
| CPU / RAM / GPU | Intel i5-10400F · 15,9 GB · NVIDIA GeForce RTX 3060 Ti |
| Node.js / npm | v26.4.0 / 11.21.3 |
| Git | 2.55.0 |
| Taxa de atualização observada no navegador | ~100 Hz (intervalo de 10 ms entre quadros) |
| **Holyrics** | **Não instalado.** Sem entrada no registro de desinstalação, sem pasta em `C:\Holyrics` (local padrão segundo o FAQ), `Program Files`, `AppData`, sem atalho no Menu Iniciar, sem processo em execução. |
| Portas locais ocupadas relevantes | 3000 (node), 3306 (mysqld), 8090 (php). Nenhuma porta do Holyrics em escuta. Escolhida a porta **4777** para este software e **18091** para o simulador. |

Consequência: **nenhum endereço, porta, formato de resposta ou comportamento do Holyrics pôde ser observado diretamente.** Toda a integração foi construída sobre a documentação oficial e validada contra um simulador. A integração real está **PENDENTE DE VALIDAÇÃO**.

## Referências investigadas

| Referência | Licença | Uso neste projeto |
|---|---|---|
| [holyrics/API-Server](https://github.com/holyrics/API-Server) (README PT, ~11 mil linhas) | Nenhuma declarada | Fonte do contrato da API (só leitura da documentação). |
| [holyrics/jslib](https://github.com/holyrics/jslib) | Nenhuma declarada | Consultada (scripts internos do Holyrics; não usada). |
| [holyrics/HolyricsPlugin](https://github.com/holyrics/HolyricsPlugin) | Nenhuma declarada | Só contém modelos de CSS; nenhuma especificação de protocolo. |
| [0victor73/Golyrics](https://github.com/0victor73/Golyrics) | Nenhuma declarada (README diz "uso livre e pessoal") | Lido para entender a saída HTTP do Holyrics Plugin. **Nenhum código copiado.** |
| [Recursos do Holyrics](https://holyrics.com.br/tips/features.html) | — | Confirma: API Server, gatilhos, JavaScript, Plugin Holyrics (servidor HTTP do conteúdo projetado). |
| [FAQ do Holyrics](https://holyrics.com.br/faq) | — | Plugin: *Ferramentas › Plugin Holyrics › Iniciar servidor*; instalação padrão em `C:\Holyrics`. |

Sem licença declarada, o código desses repositórios é "todos os direitos reservados": usado apenas como documentação.

## Mecanismos de integração encontrados

### 1. API Server (oficial, documentado) — **escolhido**

- `POST http://[IP]:[PORT]/api/{action}?token=...`, `Content-Type: application/json`.
- Resposta `{"status":"ok","data":...}` ou `{"status":"error","error":...}`.
- Token criado em *Arquivo › Configurações › API Server › gerenciar permissões*, com **permissões por ação** (permite um token só de leitura).
- Alternativa sem token na URL: autenticação por *hash* (`Auth` → `nonce`/`sid`, `dtoken = sha256(nonce:rid:token:data)`). **Não implementada na Fase 1** (ver riscos).
- Porta: o exemplo de `GetAPIServerInfo` mostra `8091`. A documentação **não afirma que é o padrão** — usado só como sugestão no painel.
- ETag suportado desde a v2.25.0 (não usado até ser validado com POST).
- Também existe acesso pela internet (`api.holyrics.com.br`) — **descartado** (requisito offline e de segurança).

Ações usadas (todas de leitura):

| Ação | Desde | Uso |
|---|---|---|
| `GetCurrentPresentation` | 2.19.0 | `id`, `type`, `name`, `slide_number`*, `total_slides`*, `slide_type`* (*2.20.0); `include_slides=true` (2.21.0) traz `slides[]` com `number` e `text` |
| `GetF8` / `GetF9` / `GetF10` | 2.19.0 | Papel de parede / tela vazia / tela preta (booleano) |
| `GetTokenInfo` | 2.25.0 | Versão e permissões do token (diagnóstico) |
| `GetVersion`, `GetAPIServerInfo` | 2.22 / 2.26 | Só na sonda de validação |

Valores documentados de `slide_type`: `default`, `wallpaper`, `blank`, `black`, `final_slide`.
Valores de `type`: `song`, `verse`, `text`, `audio`, `image`, `announcement`, `automatic_presentation`, `quick_presentation`.

**Limitações documentadas**: `include_slides` é "indisponível para apresentação de versículos" → o texto de versículos **não** vem por este caminho.

### 2. Gatilhos (oficial, documentado) — **usado como sinal opcional**

`GetTriggers` documenta gatilhos com `when=displaying` e itens como `any_song_slide`, `any_text_slide`, `f8`, `f9`, `f10`, e receptores dos tipos `get`, `post`, `ws`, `tcp`, `udp`, `javascript`, entre outros.
Ou seja: o Holyrics pode **avisar** outro programa quando um slide é exibido — é o único mecanismo orientado a eventos encontrado.

**Não documentado**: o conteúdo exato que o receptor `post` envia. Por isso o gatilho é usado **só como "acorde e consulte agora"**: o corpo é ignorado e a letra continua vindo da API. Isso não depende de formato algum.

### 3. Saída HTTP do Holyrics Plugin — **não usada**

Servidor HTTP do próprio Holyrics para *stage view* em navegadores (*Ferramentas › Plugin Holyrics › Iniciar servidor*).
O GoLyrics consome `http://IP:80/view/text.json` com parâmetros `html_type`, `img_id`, `css_hash` e lê `map.text`, `text` ou `content`, removendo HTML.
**Não há documentação oficial** desse endpoint nem do formato; a porta 80 aparece só num exemplo do GoLyrics. Fica como alternativa a avaliar para versículos, depois de validação real.

### 4. Polling HTTP controlado — **mecanismo principal**

Não existe *push* documentado da API. O caminho confiável e documentado é consultar `GetCurrentPresentation` periodicamente.

## Estratégia selecionada

1. **Polling da API Server**: consulta leve (sem slides) a cada 50 ms; F8/F9/F10 a cada 2 ciclos; consulta completa (`include_slides=true`) só quando a assinatura muda, mais uma revalidação a cada 5 s.
2. **Gatilho opcional** do Holyrics chamando `/hooks/holyrics` para antecipar a consulta (conteúdo ignorado).
3. **Simulador** que implementa o subconjunto documentado, para desenvolver e testar sem o Holyrics.

## Riscos identificados na auditoria

- Formato real das respostas pode divergir da documentação (ex.: `id` numérico, campos ausentes em versões antigas). Mitigação: validação estrita + `UNKNOWN`/`ERROR` em vez de palpite; sonda `npm run probe` grava as respostas cruas.
- Semântica de `slide_number` com arranjos (refrão repetido) não está descrita. Mitigação: o slide atual é localizado pelo campo `number` da própria lista `slides`, nunca por posição.
- `slides[].text` pode conter marcação de formatação (não documentado). Mitigação: remoção só de tags de formatação conhecidas; o resto fica literal; nada é interpretado.
- Impacto do polling no Holyrics desconhecido. Mitigação: intervalo configurável, consulta leve, modificadores a cada 2 ciclos, medição com `npm run probe -- --bench --pid=N`.
