# Lumina Lyrics — instalação no Windows

O Lumina Lyrics é o motor de projeção de letras animadas que trabalha junto com o Holyrics.
Este guia vale para qualquer PC com Windows 10 ou 11 (64 bits), incluindo o da igreja.

---

## 1. Gerar o instalador (no seu PC de desenvolvimento)

Na pasta do projeto, num terminal:

```
npm.cmd run dist
```

- O instalador sai em `release\Lumina-Lyrics-Instalador-<versão>.exe`.
- **Na primeira vez** é preciso internet: o gerador baixa o Electron para Windows e o NSIS (cerca de 150 MB). Depois disso, eles ficam guardados no PC.
- O instalador **não leva** seus dados: nem o token, nem os seus temas, nem o histórico. Ele leva só o programa e os temas de fábrica.
- Se aparecer o erro *"Cannot create symbolic link"*, ligue o **Modo de desenvolvedor** do Windows (Configurações › Sistema › Para desenvolvedores) ou rode o terminal como administrador uma vez e gere de novo.

Para levar ao PC da igreja, basta copiar esse único arquivo `.exe` (num pendrive, por exemplo).

## 2. Instalar

1. Dê dois cliques no `Lumina-Lyrics-Instalador-<versão>.exe`.
2. **Aviso do Windows ("O Windows protegeu o computador"):** clique em **Mais informações › Executar assim mesmo**.
   - O aviso aparece porque o instalador **não tem certificado de assinatura digital**, um serviço pago e anual, que não foi contratado.
   - Ele não indica problema no programa. Com o tempo e o uso, o aviso tende a ficar menos frequente.
3. Escolha a pasta, se quiser. A pasta padrão é a do seu usuário e **não pede senha de administrador**.
4. O instalador cria atalhos na **Área de Trabalho** e no **Menu Iniciar** e abre o Lumina Lyrics no final.

## 3. Primeira configuração

1. **Holyrics** (*Arquivo › Configurações › API Server*):
   - Ative o API Server.
   - Crie um token com `GetCurrentPresentation` para ler o slide. As permissões `GetF8`, `GetF9` e `GetF10` permitem acompanhar os atalhos de exibição. `GetTokenInfo` habilita o diagnóstico do token.
   - Se for ativar a ponte automática, conceda também `GetDisplaySettings` e `SetDisplaySettings`. A sonda de diagnóstico pode usar `GetVersion` e `GetAPIServerInfo`. [Configuração da integração](integracao-holyrics.md)
2. **No painel do Lumina Lyrics** (área *Conexão*):
   - Endereço `127.0.0.1`, a porta mostrada no Holyrics e o token.
   - Clique em **Conectar**.
   - O token fica guardado **criptografado pelo Windows**, preso ao seu usuário do Windows, e não aparece no histórico.
3. **Monitor do telão** (área *Conexão*, seção *Saída de projeção*):
   - Escolha o projetor ou a TV.
   - Com dois monitores, o telão abre sozinho em tela cheia no monitor escolhido, e volta para ele se o cabo for desligado e ligado de novo.
4. **Áudio** (*Fonte de áudio*):
   - **Cabo da mesa de som entrando no PC** (tomada azul de entrada de linha, ou placa de áudio USB): escolha essa entrada.
   - **Cabo saindo do PC para a mesa** (tomada verde): use **"Som do PC"**. Assim o motor só reage ao que o próprio PC toca.
   - Para confirmar, os medidores do painel precisam se mexer quando a banda tocar.
   - Se o cabo cair, o motor tenta reconectar sozinho a cada 5 s.
5. **Tema:** o app já vem com o **Elegante**. Dá para trocar em *Aparência* no painel.

## 4. Onde ficam os seus dados

Na pasta `%APPDATA%\Lumina Lyrics`. Para abrir, cole esse endereço na barra do Explorador de Arquivos.

| Pasta | O que tem |
|---|---|
| `config\local.json` | Escolhas do painel e o token (criptografado) |
| `config\desktop.json` | Monitor do telão e "abrir minimizado" |
| `config\temas\` | Os temas que você criou ou alterou |
| `logs\` | Histórico técnico (um arquivo por dia, guardado por 14 dias, sem o token) |

O Lumina Lyrics **funciona sem internet**: o motor, o painel e o telão rodam no próprio PC.

## 5. Atualizar

Gere o instalador da versão nova (passo 1) e instale por cima, sem desinstalar antes. Suas escolhas, o token e os seus temas continuam.

## 6. Desinstalar

Use *Configurações do Windows › Aplicativos › Lumina Lyrics › Desinstalar*.

- Por segurança, a desinstalação **mantém** a pasta `%APPDATA%\Lumina Lyrics`, para nada se perder se você reinstalar.
- Para apagar tudo, inclusive o token, apague essa pasta depois de desinstalar.

## 7. Problemas comuns

| O que aparece | O que fazer |
|---|---|
| "A porta do motor já está em uso" | Feche o servidor aberto num terminal (`npm run dev`/`start`) e abra o app de novo. |
| Telão fora da tela cheia | Clique duas vezes na janela do telão ou aperte **F**. |
| O Windows pergunta sobre o Firewall | Só acontece com a **projeção pelo celular** ligada (o servidor fica visível na rede). Sem ela, o motor só atende o próprio PC. |
| Painel mostra "Holyrics: desconectado" | Confira se o Holyrics está aberto, se o API Server está ativo, a porta e o token. |
