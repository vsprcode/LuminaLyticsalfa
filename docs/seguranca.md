# Segurança

| Requisito | Como foi atendido | Verificado por |
|---|---|---|
| Não expor o servidor à internet | Escuta em `127.0.0.1` por padrão; aviso no registro se configurado de outra forma | `tests/security.test.ts` |
| DNS rebinding | Cabeçalho `Host` precisa ser `127.0.0.1:PORTA`, `localhost:PORTA` ou `[::1]:PORTA` (senão 421) | teste |
| CSRF (sites de terceiros no navegador) | `/control/*` exige `POST`, `Origin` igual à própria origem e `Content-Type: application/json` | teste |
| WebSocket de outra origem | Recusado com 403 no upgrade | teste |
| Token fora do front-end e dos logs | Token só em `config/local.json` (fora do git); painel recebe apenas `tokenConfigured`; logger mascara o token e `token=` em URLs | teste |
| Escrita no Holyrics além do necessário | Só a ponte do telão escreve, num cliente separado que aceita apenas `GetDisplaySettings`/`SetDisplaySettings` e envia só `{"id":"public","hide":...}`; o adaptador de slides continua só com leituras | teste |
| Token enviado a endereço errado | Trocar endereço/porta sem informar o token de novo **apaga** o token salvo | teste |
| Letra como dado não confiável | Texto inserido sempre com `textContent`; CSP `script-src 'self'` nas páginas; tags desconhecidas ficam como texto literal | testes de normalização e integração |
| Integridade da letra | Normalização só mexe em quebras de linha, espaços nas pontas, controles invisíveis e tags de formatação conhecidas; sem IA | `tests/lyrics-text.test.ts` |
| Proteção do Holyrics | O adaptador de letras usa ações de leitura. A ponte opcional controla a visibilidade da tela pública pela API | revisão de código |
| Path traversal nos arquivos estáticos | Caminho resolvido e conferido dentro de `dist/` | teste |
| Corpos grandes | Limite de 64 KB nas rotas e 8 MB nas respostas do Holyrics | teste |
| Firewall/antivírus/admin | Nada alterado; não requer privilégios administrativos | — |

## Pendências

- **Autenticação por hash** (`dtoken`) da API do Holyrics não foi implementada: o token vai na URL, em HTTP sem criptografia. Irrelevante com Holyrics no mesmo computador; em rede compartilhada, um observador da rede poderia capturá-lo. Mitigação atual: token só com permissões de leitura, mais a única escrita aprovada em 01/12 (`SetDisplaySettings`, para a ponte do telão). Na pior hipótese, quem capturar o token pode ocultar ou mostrar a tela Público; nada além. Implementar após validar o fluxo `Auth` com o Holyrics real.
- Na execução por terminal o token pode ficar em texto puro em `config/local.json`. No desktop Windows a aplicação usa Electron `safeStorage` para proteger o token com o perfil do usuário.
- `/local/status` e `/local/metrics` (GET) não exigem `Origin`; páginas de terceiros não conseguem lê-los (sem CORS) e o `Host` é validado.
