# Análise do planejamento das nove fases (seção 17 do prompt mestre)

Feita em 30/11/2026, depois do início da Fase 2 (a análise deveria ter vindo antes; registrado como desvio).

## 1. Conflitos entre módulos

- **Tipografia (F3) × Movimento (F2):** no diagrama, a tipografia vem antes do movimento, mas a F2 é construída antes da F3. Mitigação: a F2 divide o texto num modelo de palavras próprio (`src/engines/motion/tokens.ts`) que a F3 deve reaproveitar, e o contrato `TypographyLayout` continua sendo a fronteira.
- **Temas (F6) × motores anteriores:** os parâmetros nascem fixos nas F2–F5. Mitigação: guardá-los desde já em configuração compatível com `ThemeDefinition`.
- **Áudio (F5) × Movimento:** precisa de ponto de entrada explícito; o áudio nunca pode ser obrigatório.
- **Gráfico (F4) × legibilidade:** ordem das camadas (seção 7.5) definida na F4.
- **Editor visual (F7) × licença do GSAP:** maior risco jurídico do plano.
- **Celular pela rede × Electron:** modo de teste doméstico; continua desligado por padrão.

## 2. Dependências entre fases

F1 é base de todas (EM TESTES). F2 depende de F1; F3 alimenta F2. F4 independe de F3 e precisa das camadas. F5 é opcional e se liga a F2/F4. F6 depende dos parâmetros de F2–F5. F7 depende de F6 e de todos os motores. F8 resolve dois bloqueios já observados (escolha de monitor e queda de quadros com janela encoberta). F9 por último.

## 3. Stack

TypeScript + Node + Vite + GSAP: adequada e comprovada. Three.js (F4): MIT, dependência pesada, só com benefício real. Web Audio (F5): captura do áudio do sistema no Windows **não verificada**. Electron (F8): MIT, gratuito.

## 4. Riscos de desempenho

PC da igreja desconhecido (sem referência para 60 FPS/4K); animação por caractere gera muitos elementos; blur caro (fora da rotação automática); WebGL + Holyrics na mesma máquina (perfis de qualidade desde a F4); janela encoberta (só o Electron resolve); impacto do polling no Holyrics não medido (`probe --bench` pendente).

## 5. Riscos de integração

Polling sem canal de eventos confirmado; versículos não chegam pela API; não se sabe se a API entrega o fundo animado do Holyrics (provável: o motor desenha o próprio fundo na F4); F8–F10 sem permissão documentada; token na URL por HTTP local; disputa do monitor de saída entre Holyrics e motor.

## 6. Melhorias sugeridas

1. Casca mínima do Electron antes das F4–F7 — **recusada pelo usuário em 30/11: seguir a ordem do prompt.**
2. Modelo de palavras compartilhado entre F2 e F3 (adotado).
3. Parâmetros em formato de tema desde a F2.
4. Perfis de qualidade a partir da F4.
5. Modo de emergência sempre disponível (existe desde a F1).
6. Medição a cada fase sobre uma configuração de referência.

## 7. Complexidade

| Fase | Complexidade |
|---|---|
| 1 Integração | Média (quase concluída) |
| 2 Animações | Média |
| 3 Tipografia | Alta |
| 4 Gráfico | Alta |
| 5 Áudio | Alta |
| 6 Temas | Média |
| 7 Painel e editor | Alta + risco de licença |
| 8 Desktop | Média a alta |
| 9 Auditoria | Média |

## Decisões em aberto

- Configuração do PC da igreja (processador, memória, vídeo, resolução do telão).
