# Motor tipográfico (Fase 3)

Composição automática da letra: análise ([analysis.ts](analysis.ts)), destaque ([emphasis.ts](emphasis.ts), [stopwords-pt.ts](stopwords-pt.ts)), distribuição em linhas e layouts ([layouts.ts](layouts.ts)), tudo reunido em [compose.ts](compose.ts).

Funções puras, sem DOM, testadas em `tests/typography.test.ts`. Nunca alteram as palavras: a projeção confere com `sameWords` e usa o texto original se algo não bater.

Estado, decisões e pendências: [docs/phases/phase-03.md](../../../docs/phases/phase-03.md).
