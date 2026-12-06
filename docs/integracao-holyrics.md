# Integração com o Holyrics

## Configuração necessária no Holyrics

Baseada na documentação oficial do [API-Server](https://github.com/holyrics/API-Server). Os nomes dos menus podem variar por versão. O roadmap registra a campanha com Holyrics 2.30.0. [Resultados e pendências](../ROADMAP.md)

1. Abra **Arquivo › Configurações › API Server**.
2. Habilite o acesso pela **rede local** (`GetAPIServerInfo` documenta os campos `enabled_local` e `enabled_web`). **Não** é preciso habilitar o acesso pela internet.
3. Anote a **porta** mostrada (o exemplo da documentação mostra 8091; use a que aparecer).
4. Em **gerenciar permissões**, crie um token exclusivo para este software, liberando **apenas**:
   - `GetCurrentPresentation` (obrigatória)
   - `GetF8`, `GetF9`, `GetF10` (opcionais: a documentação não informa a permissão exigida por cada uma; o software segue sem elas)
   - `GetTokenInfo` (opcional: mostra versão e permissões no painel)
   - `GetVersion`, `GetAPIServerInfo` (opcional: só para a sonda de validação)
   - Para a ponte automática opcional, inclua `GetDisplaySettings` e `SetDisplaySettings`.
5. No painel do motor de projeção: endereço (`127.0.0.1` se for o mesmo computador), porta e token → **Conectar**.

Sem `GetF8/F9/F10` o software continua funcionando, mas tela preta/vazia só será percebida pelo `slide_type` (o painel avisa).

O adaptador de letras utiliza as ações de leitura de `READ_ONLY_ACTIONS`. Com a ponte ativada, um segundo cliente pode alterar a visibilidade da tela pública. [Cliente da API](../src/integrations/holyrics/api-client.ts) · [Ponte do telão](decisions/ponte-holyrics.md)

### Holyrics em outro computador

Funciona pela rede local: informe o IP do computador do Holyrics. O servidor deste software continua só em `127.0.0.1`. Pode ser necessário liberar a porta da API no firewall **do computador do Holyrics** — ação do operador; este software não mexe em firewall.

Como a API local usa HTTP sem criptografia, o token trafega na URL. Em redes compartilhadas, prefira rodar os dois programas no mesmo computador (ver [seguranca.md](seguranca.md)).

### Gatilho opcional (aceleração por evento — NÃO VALIDADO)

A documentação lista gatilhos `when=displaying` com itens `any_song_slide` / `any_text_slide` e receptor `post`. Para reduzir a latência de detecção:

1. No painel, copie o endereço do campo **Gatilho do Holyrics** (`http://127.0.0.1:4777/hooks/holyrics?key=...`).
2. No Holyrics, crie um gatilho "ao exibir" slide de música (e de texto) com receptor **POST** para esse endereço.

O conteúdo enviado é ignorado; o gatilho só faz o software consultar a API imediatamente. Se o gatilho não funcionar, nada quebra: o polling continua.
A chave na URL impede que outras páginas da máquina acionem a rota (o efeito máximo seria uma consulta extra).

## Roteiro de validação com o Holyrics real

Executar **no computador com o Holyrics** e registrar os resultados em `docs/validation/`.

### 1. Contrato da API (5 min)

```bash
npm run probe -- --host=127.0.0.1 --port=PORTA --token=TOKEN
```

Com uma música aberta e um slide projetado. Conferir:

- [ ] `GetCurrentPresentation` responde e a estrutura tem `id`, `type`, `slide_number`, `total_slides`, `slide_type`.
- [ ] Com `include_slides`, `slides[]` tem `number` e `text`, e "Interpretação pelo adaptador" mostra o texto do slide projetado.
- [ ] `slides[].text` vem **sem** marcação HTML (ou anotar qual marcação aparece).
- [ ] `GetF8/F9/F10`: anotar quais respondem booleano e quais retornam erro (a lista de ações da documentação traz só `GetF8`; as seções de F9 e F10 existem, mas não as lista de ações).
- [ ] Respostas cruas salvas em `docs/validation/raw/`.

### 2. Detecção de mudanças (10 min)

```bash
npm run probe -- --watch
```

Executar e conferir no registro:

- [ ] Avançar e voltar slides.
- [ ] Música com refrão repetido (arranjo): o texto exibido é o do slide projetado.
- [ ] Trocar de música.
- [ ] F8, F9, F10 (ligar e desligar). Anotar se `slide_type` também muda.
- [ ] Slide vazio, slide final, encerrar apresentação (`data: null`?).
- [ ] Versículo da Bíblia: confirmar que `slides` não vem (limitação documentada).
- [ ] Texto avulso e apresentação rápida.

### 3. Impacto no Holyrics (5 min)

```bash
npm run probe -- --bench --pid=PID_DO_HOLYRICS
```

(PID no Gerenciador de Tarefas.) Mede RTT e CPU do Holyrics com intervalos de 200, 100 e 50 ms.

- [ ] CPU do Holyrics com 50 ms aceitável (critério sugerido: < 5 % e sem travamentos na interface).
- [ ] Se não for, ajustar `holyrics.pollIntervalMs` e/ou `modifiersEveryNTicks` em `config/local.json`.

### 4. Ponta a ponta no telão (15 min)

1. `npm start`, conectar ao Holyrics real, abrir a projeção no monitor do telão em tela cheia.
2. Repetir os itens do passo 2 observando o telão.
3. **Latência total real**: filmar com o celular em câmera lenta (240 fps) a tela do Holyrics e o telão no mesmo quadro, apertar "próximo" 30 vezes e contar quadros entre a mudança no Holyrics e no telão (1 quadro ≈ 4,2 ms). Registrar média, mediana, P95 e pior.
4. Exportar as métricas internas (botão **Exportar JSON**) e salvar junto.
5. Desconectar o cabo de rede / fechar o Holyrics durante a projeção: conferir `ERROR`, letra retirada após 6 s, reconexão automática ao reabrir.

Só depois desses passos a integração real pode ser marcada como **VALIDADA**.
