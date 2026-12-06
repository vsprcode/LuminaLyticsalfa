# Temas

## `fundos.json` — fundos do telão (seletor de fundos)

Cada fundo aparece como uma miniatura no card **Controles** do painel. Clique = entra no telão com transição suave.

Campos ausentes = desligados. As camadas seguem a ordem da seção 7.5: Fundo → Iluminação → Partículas → Decorativos → Tipografia → Destaque → Transições.

| Campo | O que faz |
|---|---|
| `id`, `name` | identificador (minúsculas, números e hífen) e nome mostrado no painel |
| `aurora` | 0 a 1: quanto do fundo animado (gradiente, luzes difusas) aparece; 0 = só a cor de base |
| `palette` | `background`, `primary`, `secondary` em `#rrggbb` (escurecidas se claras demais) |
| `surface` | camada 1: `texture` (`none`, `grain` = granulado, `nevoa`), `textureAmount` 0–1, `camera` 0–1 (deriva e zoom lentos), `blur` 0–1 (desfoque) |
| `lighting` | camada 2: `ambient`/`ambientColor` (até 0,2), `radial`/`radialColor`/`radialX`/`radialY`/`radialRadius` (até 0,35), `rays`/`raysColor`/`raysAngle` (feixes de cima; ângulo −60 a 60), `pulse` (0–0,5) e `pulsePeriod` (s), `reactive` 0–1 (reage a verso novo / letra saindo), `bloom` 0–1,5 e `bloomThreshold` (só em qualidade alta/média) |
| `particles` | camada 3: `enabled`, `color`, `density` (0–3), `size` (0,5–2), `speed`, `opacity` 0–1, `direction` (graus; 90 = para cima), `depthBlur` 0–1, `maxHeight`, `floorGlow` (brilho da linha/chão), `lineY` (0 = chão), `spread` (1 = tela toda), `downShare` |
| `decor` | camada 4: `color`; linha fina: `line` (opacidade), `lineY`, `lineWidth`, `lineThickness`; cantoneiras: `frame` (opacidade), `frameInset`, `frameLength` |
| `highlight` | camada 6: `color` e `glow` 0–1 (brilho nas palavras de destaque; precisa do botão Destaque ligado) |
| `layers` | liga/desliga camadas: `iluminacao`, `particulas`, `decorativos`, `destaque` (padrão: todas ligadas) |
| `transition` | camada 7, como o fundo entra: `mascara` (padrão: revela do centro) ou `esmaecer` |

Arquivo inválido ou ausente: o motor usa os fundos de fábrica (os mesmos deste arquivo). Depois de editar, reinicie o servidor.

## `temas/*.json` — temas (Fase 6)

Um arquivo por tema. Formato e regras em `src/engines/themes/schema.ts`; detalhes em `docs/phases/phase-06.md`.

| Campo | O que faz |
|---|---|
| `schemaVersion` | versão do formato (hoje **1**; obrigatório) |
| `id`, `name`, `version`, `description` | identificador, nome no painel, revisão do tema (sobe a cada edição), descrição curta |
| `colors` | `background`, `primary`, `secondary` (paleta do fundo), `text` (cor da letra), `accent` (destaque/bass) |
| `typography` | `fontFamily` (`sistema`, `condensada`, `geometrica`, `humanista`, `serifa`, `elegante`), `fontWeight` 300–900, `fontScale` 0,8–1,3, `letterSpacing` −0,02–0,15, `lineBreaks` (`auto`/`keep`), `layouts` (`asymmetric`, `blocks`) |
| `motion` | `entry` (`auto` ou um preset), `granularity` (`line`/`word`/`char`), `exit` (`match` ou um preset), `transition` (`overlap`/`sequential`), `intensity` 0–2, `speed` 0,5–2 |
| `graphics` | `background` (id de um fundo de `fundos.json`), `intensity` 0–1,5, `look` (ajustes por cima do fundo, mesmos campos de `fundos.json`) |
| `audio` | `focus` (`bateria`/`baixo`/`guitarra`), `intensity` 0–2, `bass` (`style`: `linha`/`ondas`/`equalizador`/`gravitacional`/`cardiaco`, `color`, `y`) |

Tema com erro não entra: o motivo aparece no log e no painel. Depois de editar, reinicie o servidor (na etapa C, a edição será pelo painel).

## Editor visual (Fase 7)

No painel, **Gerenciar temas** tem um editor em abas (Cores, Letra, Fundo, Luz, Partículas, Animação, Áudio) que escreve neste mesmo formato. Os limites de cada controle estão em `src/engines/themes/fields.ts` e são os mesmos da validação.
