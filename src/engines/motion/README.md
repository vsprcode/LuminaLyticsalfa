# Motor de movimento (Fase 2)

Presets de entrada e saída em [presets.ts](presets.ts). São funções puras, sem DOM, testadas em `tests/motion-presets.test.ts`.

- `entryPreset(name, rise)` e `exitPreset(name, rise)` devolvem as propriedades do GSAP.
- `DEFAULT_ENTRY_PRESET` é `slide-up`, a mesma entrada da Fase 1.
- `chooseEntryPreset(previous, shape)` faz a rotação automática sem repetir o anterior. Ligada com `display.animation.preset = "auto"`.
- [tokens.ts](tokens.ts) divide a linha em palavras sem alterar o texto (modo `granularity = "word"`).
- Presets com `blur` são `heavy` e ficam fora da rotação automática.

O contrato `MotionEngine` está em [../types.ts](../types.ts). Estado e pendências: [docs/phases/phase-02.md](../../../docs/phases/phase-02.md).

A licença do GSAP deve ser avaliada antes de qualquer editor visual de animações (ver ROADMAP.md).
