# Parear o telão online de testes

1. No computador da apresentação, abra a versão local da branch `experimento/graficos-reativos` e conecte o Holyrics em **Conexão**.
2. Em **Telão online de testes**, clique em **Gerar código**.
3. Use **Abrir telão pareado** ou informe o código em **Conexão → Receber letras do Holyrics** na prévia web. A proteção de acesso da Vercel pode pedir login.
4. Mantenha a aba local aberta e avance a música no Holyrics. Para encerrar o compartilhamento, clique em **Encerrar pareamento**.

O servidor do Lumina consulta o Holyrics localmente. O navegador transmite as decisões de projeção pelo canal de dados WebRTC. O token do Holyrics fica no computador da apresentação. O código é descartado quando a sessão termina. Ao reconectar, o telão recebe a letra e o estado visual atuais.

A prévia usa o serviço público de sinalização do PeerJS. Redes que bloqueiam a conexão direta entre navegadores podem exigir um servidor TURN. Para validação, comece com os dois aparelhos na mesma rede. A operação local do Lumina funciona de forma independente da ponte. O áudio reativo do painel web tem fonte própria.
